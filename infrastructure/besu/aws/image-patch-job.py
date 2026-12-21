"""Build and scan a candidate; never starts Besu or changes the host."""
import hashlib
import importlib.util
import json
import os
import ssl
from pathlib import Path
import re
import tempfile

ACCOUNT = "640237069320"
REGION = "us-west-2"
REPOSITORY = "stablecoins-test/besu-runtime"
PROJECT = "stablecoins-test-besu-image-scan"
REGISTRY = ACCOUNT + ".dkr.ecr." + REGION + ".amazonaws.com"

def require(value, reason):
    if not value:
        raise RuntimeError(reason)

def load(filename, name):
    path = Path(__file__).with_name(filename)
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

def validate_candidate(candidate, base, plan):
    require(isinstance(candidate.get("Id"), str)
            and re.fullmatch(r"sha256:[a-f0-9]{64}", candidate["Id"]),
            "PATCH_CANDIDATE_CONFIG_INVALID")
    require(candidate.get("Os") == "linux"
            and candidate.get("Architecture") == "amd64",
            "PATCH_CANDIDATE_PLATFORM_MISMATCH")
    config = candidate.get("Config", {})
    original = base.get("Config", {})
    require(config.get("User") == plan["runtimeUser"], "PATCH_CANDIDATE_USER_MISMATCH")
    for key in ("Entrypoint", "Cmd", "WorkingDir", "Env"):
        require(config.get(key) == original.get(key),
                "PATCH_APPLICATION_CONFIGURATION_CHANGED: " + key)
    layers = candidate.get("RootFS", {}).get("Layers", [])
    baseline = base.get("RootFS", {}).get("Layers", [])
    require(bool(baseline) and len(layers) > len(baseline)
            and layers[:len(baseline)] == baseline,
            "PATCH_BASE_LAYERS_MISMATCH")
    expected = {
        "org.stablecoins.image.stage": "CANDIDATE_NOT_STARTUP_APPROVAL",
        "org.stablecoins.ubuntu.snapshot": plan["snapshot"],
        "org.stablecoins.patch.inputs": plan["inputDigest"],
        "org.stablecoins.base.config": plan["baseConfigDigest"],
        "org.stablecoins.base.reference": plan["baseImage"],
        "org.stablecoins.patch.recipe": plan["dockerfileSha256"]}
    labels = config.get("Labels") or {}
    require(all(labels.get(key) == value for key, value in expected.items()),
            "PATCH_PROVENANCE_LABEL_MISMATCH")
    revision = labels.get("org.stablecoins.build.source.revision")
    require(isinstance(revision, str) and re.fullmatch("[a-f0-9]{40}", revision),
            "PATCH_ARTIFACT_SOURCE_REVISION_REQUIRED")
    return revision

def read_receipts(docker, reference, directory, run, policy):
    cid = run([*docker, "create", "--pull", "never", "--network", "none",
               "--user", "1000:1000", "--read-only", "--cap-drop", "ALL",
               "--security-opt", "no-new-privileges",
               "--entrypoint", "/bin/true", reference])
    require(re.fullmatch("[a-f0-9]{64}", cid), "PATCH_RECEIPT_CONTAINER_UNCONFIRMED")
    data = {}
    try:
        inspected = json.loads(run([*docker, "inspect", cid]))[0]
        current = inspected["State"]
        require(current.get("Status") == "created" and current.get("Running") is False
                and current.get("StartedAt", "").startswith("0001-"),
                "PATCH_RECEIPT_CONTAINER_NOT_CREATED")
        paths = {
            "packages": "/usr/share/stablecoins/package-inventory.tsv",
            "applicationManifest": "/usr/share/stablecoins/besu-jre-files.sha256",
            "os": "/etc/os-release"}
        for name, source in paths.items():
            target = Path(directory) / (name + ".txt")
            run([*docker, "cp", "-L", cid + ":" + source, str(target)])
            require(target.is_file() and not target.is_symlink()
                    and 0 < target.stat().st_size <= 4194304,
                    "PATCH_RECEIPT_INVALID: " + name)
            data[name] = target.read_bytes()
    finally:
        run([*docker, "rm", "--volumes", cid])
    os_info = {}
    for line in data["os"].decode().splitlines():
        if "=" in line and not line.startswith("#"):
            key, value = line.split("=", 1)
            os_info[key] = value.strip('"')
    require(os_info.get("ID") == "ubuntu"
            and os_info.get("VERSION_ID") == policy["ubuntuRelease"],
            "PATCH_OS_RELEASE_MISMATCH")
    packages = {}
    for line in data["packages"].decode().splitlines():
        fields = line.split("\t")
        require(len(fields) == 4 and fields[0], "PATCH_PACKAGE_INVENTORY_INVALID")
        packages[fields[0].split(":")[0]] = fields[1]
    installed = packages.get("perl-base", "")
    minimum = policy["minimumPerlBaseVersion"]
    actual = re.fullmatch(r"5\.38\.2-3\.2ubuntu0\.(\d+)", installed)
    required = re.fullmatch(r"5\.38\.2-3\.2ubuntu0\.(\d+)", minimum)
    require(actual and required and int(actual.group(1)) >= int(required.group(1)),
            "PATCH_PERL_VERSION_TOO_OLD")
    manifest = data["applicationManifest"].decode().splitlines()
    require(manifest and all(re.match(r"^[a-f0-9]{64}  /", line) for line in manifest),
            "PATCH_APPLICATION_MANIFEST_INVALID")
    return {
        "perlBaseVersion": installed, "packageCount": len(packages),
        "receiptSha256": {name: hashlib.sha256(value).hexdigest()
                          for name, value in data.items()},
        "receiptContainerStarted": False, "receiptContainerRemoved": True}

def find_build_ca():
    defaults = ssl.get_default_verify_paths()
    candidates = [
        defaults.cafile,
        getattr(defaults, "openssl_cafile", None),
        "/etc/ssl/certs/ca-certificates.crt",
        "/etc/pki/tls/certs/ca-bundle.crt",
        "/etc/pki/ca-trust/extracted/pem/tls-ca-bundle.pem",
    ]
    for candidate in candidates:
        if candidate and Path(candidate).is_file():
            return candidate
    return None

def write_build_ca(context):
    configured = find_build_ca()
    require(bool(configured), "PATCH_BUILD_CA_BUNDLE_MISSING")
    source = Path(configured).resolve(strict=True)
    metadata = source.stat()
    require(source.is_file() and metadata.st_uid == 0
            and metadata.st_mode & 0o022 == 0,
            "PATCH_BUILD_CA_BUNDLE_UNTRUSTED")
    data = source.read_bytes()
    require(0 < len(data) <= 4194304
            and b"-----BEGIN CERTIFICATE-----" in data
            and b"PRIVATE KEY" not in data,
            "PATCH_BUILD_CA_BUNDLE_INVALID")
    verifier = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    certificates = re.findall(
        b"-----BEGIN CERTIFICATE-----.*?-----END CERTIFICATE-----",
        data, re.DOTALL)
    require(bool(certificates), "PATCH_BUILD_CA_CERTIFICATES_MISSING")
    verifier.load_verify_locations(cadata=b"\n".join(certificates).decode("ascii"))
    require(verifier.cert_store_stats()["x509_ca"] > 0,
            "PATCH_BUILD_CA_BUNDLE_EMPTY")
    target = Path(context) / "build-ca-certificates.crt"
    with target.open("xb") as stream:
        stream.write(data)
    target.chmod(0o644)
    return hashlib.sha256(data).hexdigest()

def build_and_scan(base_bytes, policy_bytes, recipe_bytes, revision,
                   assess, run, emit, build_id=None):
    build_id = build_id if build_id is not None else os.environ.get("CODEBUILD_BUILD_ID", "")
    require(build_id.startswith(PROJECT + ":"), "DEDICATED_MANAGED_BUILD_REQUIRED")
    require(isinstance(revision, str) and re.fullmatch("[a-f0-9]{40}", revision),
            "EXACT_SOURCE_REVISION_REQUIRED")
    planner = load("image-patch-plan.py", "patched_image_plan")
    readiness = load("image-scan-readiness.py", "patched_scan_readiness")
    plan = planner.patch_plan(base_bytes, policy_bytes, recipe_bytes)
    policy = json.loads(policy_bytes)
    def aws(*args, timeout=180):
        output = run(["aws", *args, "--region", REGION, "--output", "json",
                      "--no-cli-pager"], timeout=timeout)
        return json.loads(output) if output else {}
    require(aws("sts", "get-caller-identity").get("Account") == ACCOUNT,
            "PATCH_CALLER_ACCOUNT_MISMATCH")
    registry = aws("ecr", "get-registry-scanning-configuration")
    require(registry.get("registryId") == ACCOUNT
            and registry.get("scanningConfiguration", {}).get("scanType") == "BASIC",
            "ECR_BASIC_CONFIGURATION_REQUIRED")
    repositories = aws("ecr", "describe-repositories",
                       "--repository-names", REPOSITORY).get("repositories", [])
    require(len(repositories) == 1, "PATCH_REPOSITORY_REQUIRED")
    repository = repositories[0]
    uri = REGISTRY + "/" + REPOSITORY
    require(repository.get("registryId") == ACCOUNT
            and repository.get("repositoryName") == REPOSITORY
            and repository.get("repositoryUri") == uri
            and repository.get("imageTagMutability") == "IMMUTABLE"
            and repository.get("imageScanningConfiguration", {}).get("scanOnPush") is True,
            "PATCH_REPOSITORY_CONFIGURATION_MISMATCH")
    def locate():
        response = aws("ecr", "batch-get-image", "--repository-name", REPOSITORY,
                       "--image-ids", "imageTag=" + plan["tag"])
        images, failures = response.get("images", []), response.get("failures", [])
        if not images:
            require(len(failures) == 1 and failures[0].get("failureCode") == "ImageNotFound",
                    "PATCH_LOOKUP_UNCONFIRMED")
            return None
        require(len(images) == 1 and not failures, "PATCH_LOOKUP_AMBIGUOUS")
        image = images[0]
        require(image.get("registryId") == ACCOUNT
                and image.get("repositoryName") == REPOSITORY,
                "PATCH_MIRROR_REPOSITORY_MISMATCH")
        digest = image.get("imageId", {}).get("imageDigest")
        config = json.loads(image["imageManifest"]).get("config", {}).get("digest")
        require(isinstance(digest, str) and re.fullmatch(r"sha256:[a-f0-9]{64}", digest)
                and isinstance(config, str) and re.fullmatch(r"sha256:[a-f0-9]{64}", config),
                "PATCH_MIRROR_IDENTITY_INVALID")
        return {"digest": digest, "configDigest": config}
    existing = locate()
    reused = existing is not None
    with tempfile.TemporaryDirectory(prefix="besu-patched-candidate-") as directory:
        root = Path(directory)
        profile, context, receipts = (root / name for name in ("docker", "context", "receipts"))
        for path in (profile, context, receipts):
            path.mkdir(mode=0o700)
        docker = ["docker", "--config", str(profile)]
        password = run(["aws", "ecr", "get-login-password",
                        "--region", REGION, "--no-cli-pager"])
        run([*docker, "login", "--username", "AWS", "--password-stdin", REGISTRY],
            input_text=password + "\n")
        local = uri + ":" + plan["tag"]
        if reused:
            local = uri + "@" + existing["digest"]
            emit("REUSING_PATCHED_CANDIDATE", imageDigest=existing["digest"])
            run([*docker, "pull", "--platform", "linux/amd64", local])
        run([*docker, "pull", "--platform", "linux/amd64", plan["baseImage"]])
        base_images = json.loads(run([*docker, "image", "inspect", plan["baseImage"]]))
        require(len(base_images) == 1, "PATCH_BASE_IMAGE_AMBIGUOUS")
        base = base_images[0]
        require(base.get("Id") == plan["baseConfigDigest"]
                and base.get("Os") == "linux" and base.get("Architecture") == "amd64",
                "PATCH_BASE_IMAGE_IDENTITY_MISMATCH")
        if not reused:
            (context / "Dockerfile").write_bytes(recipe_bytes)
            ca_digest = write_build_ca(context)
            emit("BUILD_CA_BUNDLE_PREPARED", sha256=ca_digest,
                 source="MANAGED_WORKER_SYSTEM_TRUST")
            labels = {
                "org.stablecoins.patch.inputs": plan["inputDigest"],
                "org.stablecoins.base.config": plan["baseConfigDigest"],
                "org.stablecoins.base.reference": plan["baseImage"],
                "org.stablecoins.patch.recipe": plan["dockerfileSha256"],
                "org.stablecoins.build.source.revision": revision}
            args = [*docker, "build", "--platform", "linux/amd64", "--pull=false"]
            for name, value in labels.items():
                args += ["--label", name + "=" + value]
            args += ["--tag", local, str(context)]
            emit("BUILDING_OS_PATCH_CANDIDATE", tag=plan["tag"], snapshot=plan["snapshot"])
            run(args, timeout=600)
        candidates = json.loads(run([*docker, "image", "inspect", local]))
        require(len(candidates) == 1, "PATCH_CANDIDATE_AMBIGUOUS")
        candidate = candidates[0]
        artifact_revision = validate_candidate(candidate, base, plan)
        if reused:
            require(candidate["Id"] == existing["configDigest"],
                    "PATCH_CACHED_CONFIG_MISMATCH")
        inventory = read_receipts(docker, local, receipts, run, policy)
        if not reused:
            emit("PUSHING_PATCHED_CANDIDATE", tag=plan["tag"], configDigest=candidate["Id"])
            run([*docker, "push", local])
            existing = locate()
            require(existing is not None and existing["configDigest"] == candidate["Id"],
                    "PATCH_PUSH_OUTCOME_UNCONFIRMED")
    digest = existing["digest"]
    emit("WAITING_FOR_ECR_BASIC_SCAN", imageDigest=digest, reused=reused)
    report = readiness.wait_for_scan(
        lambda timeout: aws("ecr", "describe-image-scan-findings",
                            "--repository-name", REPOSITORY,
                            "--image-id", "imageDigest=" + digest, timeout=timeout))
    emit("ECR_SCAN_COUNTS", imageDigest=digest,
         counts=report.get("imageScanFindings", {}).get("findingSeverityCounts"))
    result = assess(report, digest)
    return {**result, "sourceRevision": revision, "buildId": build_id,
            "artifactBuildRevision": artifact_revision,
            "baseImage": plan["baseImage"], "baseConfigDigest": plan["baseConfigDigest"],
            "configDigest": candidate["Id"], "snapshot": plan["snapshot"],
            "inputDigest": plan["inputDigest"], "reused": reused,
            "inventory": inventory}
