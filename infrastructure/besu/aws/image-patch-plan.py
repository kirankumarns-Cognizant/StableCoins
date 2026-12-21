"""Validate a source-bound OS patch plan. Never builds or starts an image."""
from datetime import datetime, timezone
import hashlib
import json
import re
import subprocess

class PatchRefusal(RuntimeError):
    pass

def require(value, reason):
    if not value:
        raise PatchRefusal(reason)

def patch_plan(base_bytes, policy_bytes, recipe_bytes, now=None):
    base = json.loads(base_bytes)
    policy = json.loads(policy_bytes)
    keys = {"schemaVersion", "classification", "basePolicySha256",
            "dockerfileSha256", "ubuntuRelease", "snapshot",
            "minimumPerlBaseVersion", "runtimeUser",
            "chainStartupAllowed", "mintEnabled"}
    require(isinstance(policy, dict) and set(policy) == keys,
            "PATCH_POLICY_SCHEMA_INVALID")
    require(type(policy["schemaVersion"]) is int and policy["schemaVersion"] == 1
            and policy["classification"] == "PRIVATE_DEMO"
            and policy["chainStartupAllowed"] is False
            and policy["mintEnabled"] is False, "PATCH_DISABLED_POLICY_REQUIRED")
    require(policy["basePolicySha256"] == hashlib.sha256(base_bytes).hexdigest(),
            "PATCH_BASE_POLICY_HASH_MISMATCH")
    require(policy["dockerfileSha256"] == hashlib.sha256(recipe_bytes).hexdigest(),
            "PATCH_RECIPE_HASH_MISMATCH")
    require(isinstance(base, dict) and type(base.get("schemaVersion")) is int
            and base["schemaVersion"] == 1
            and base.get("classification") == "PRIVATE_DEMO"
            and base.get("chainStartupAllowed") is False
            and base.get("mintEnabled") is False, "PATCH_BASE_POLICY_INVALID")
    image = base.get("candidateImage")
    require(isinstance(image, dict) and image.get("version") == "26.11.2"
            and image.get("stage") == "REVIEWED_CANDIDATE_NOT_NODE_START_APPROVAL",
            "PATCH_BASE_CANDIDATE_INVALID")
    require(isinstance(image.get("reference"), str)
            and re.fullmatch(r"hyperledger/besu@sha256:[a-f0-9]{64}", image["reference"])
            and isinstance(image.get("configDigest"), str)
            and re.fullmatch(r"sha256:[a-f0-9]{64}", image["configDigest"]),
            "PATCH_BASE_IDENTITY_INVALID")
    require(policy["ubuntuRelease"] == "24.04"
            and policy["runtimeUser"] == "1000:1000", "PATCH_PLATFORM_OR_USER_INVALID")
    snapshot = policy["snapshot"]
    require(isinstance(snapshot, str) and re.fullmatch(r"\d{8}T\d{6}Z", snapshot),
            "PATCH_SNAPSHOT_INVALID")
    try:
        timestamp = datetime.strptime(snapshot, "%Y%m%dT%H%M%SZ").replace(tzinfo=timezone.utc)
    except ValueError:
        raise PatchRefusal("PATCH_SNAPSHOT_INVALID")
    require(timestamp <= (now or datetime.now(timezone.utc)), "PATCH_SNAPSHOT_FUTURE")
    minimum = policy["minimumPerlBaseVersion"]
    match = re.fullmatch(r"5\.38\.2-3\.2ubuntu0\.(\d+)", minimum) if isinstance(minimum, str) else None
    require(match and int(match.group(1)) >= 9, "PATCH_PERL_MINIMUM_INVALID")
    recipe = recipe_bytes.decode("utf-8")
    lines = recipe.splitlines()
    require(lines[0] == "FROM " + image["reference"]
            and len([s for s in lines if s.startswith("FROM ")]) == 1
            and lines[-1] == "USER 1000:1000", "PATCH_RECIPE_BOUNDARY_INVALID")
    shells = [s[6:] for s in lines if s.startswith("SHELL ")]
    require(len(shells) == 1 and json.loads(shells[0]) ==
            ["/bin/bash", "-euo", "pipefail", "-c"], "PATCH_RECIPE_SHELL_INVALID")
    required = [
        'apt-get() { /usr/bin/apt-get -o Dir::Etc::sourcelist=/tmp/stablecoins-snapshot.list -o Dir::Etc::sourceparts=- "$@"; };',
        "signed-by=/usr/share/keyrings/ubuntu-archive-keyring.gpg snapshot=no",
        "rm -rf /var/lib/apt/lists/*;",
        "COPY build-ca-certificates.crt /etc/ssl/certs/ca-certificates.crt",
        "apt-get install --snapshot " + snapshot
        + " --no-install-recommends --no-remove -y ca-certificates",
        "test \"$VERSION_ID\" = 24.04",
        "apt-get update --snapshot " + snapshot,
        "apt-get indextargets --snapshot " + snapshot,
        "https://snapshot.ubuntu.com/ubuntu/" + snapshot + "/*",
        "--snapshot " + snapshot + " --with-new-pkgs",
        "ge " + minimum,
        "cmp /tmp/stablecoins-before.sha256 /tmp/stablecoins-after.sha256",
        'find /opt/besu "$JAVA_ROOT" -type f -exec sha256sum {} +',
    ]
    require(all(value in recipe for value in required), "PATCH_RECIPE_CONTRACT_INVALID")
    forbidden = ("--allow-unauthenticated", "trusted=yes", "verify-peer=false",
                 "allowinsecurerepositories", "check-valid-until=false")
    require(not any(value in recipe.lower() for value in forbidden),
            "PATCH_REPOSITORY_SECURITY_OVERRIDE")
    starts = [i for i, line in enumerate(lines) if line.startswith("RUN ")]
    require(len(starts) == 1, "PATCH_RECIPE_RUN_BLOCK_INVALID")
    fragments = []
    for i in range(starts[0], len(lines)):
        line = lines[i][4:] if i == starts[0] else lines[i]
        continued = line.rstrip().endswith("\\")
        fragments.append(line.rstrip()[:-1] if continued else line)
        if not continued:
            break
    syntax = subprocess.run(["/bin/bash", "-n"], input=" ".join(fragments),
                            capture_output=True, text=True, timeout=5)
    require(syntax.returncode == 0, "PATCH_RECIPE_BASH_SYNTAX_INVALID")
    identity = json.dumps({"baseImage": image["reference"],
                           "baseConfigDigest": image["configDigest"],
                           "policy": policy}, sort_keys=True, separators=(",", ":"))
    digest = hashlib.sha256(identity.encode()).hexdigest()
    return {"status": "OS_PATCH_PLAN_VALIDATED",
            "tag": "patched-" + digest, "inputDigest": digest,
            "baseImage": image["reference"], "baseConfigDigest": image["configDigest"],
            "dockerfileSha256": policy["dockerfileSha256"],
            "snapshot": snapshot, "runtimeUser": "1000:1000",
            "chainStartupAllowed": False, "mintEnabled": False}
