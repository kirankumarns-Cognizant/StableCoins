#!/usr/bin/env python3
"""Managed, digest-pinned ECR mirror and Basic scan; no container execution."""
import argparse
import importlib.util
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile

ACCOUNT = "640237069320"
REGION = "us-west-2"
REPOSITORY = "stablecoins-test/besu-runtime"
PROJECT = "stablecoins-test-besu-image-scan"
REGISTRY = ACCOUNT + ".dkr.ecr." + REGION + ".amazonaws.com"

def require(value, reason):
    if not value:
        raise RuntimeError(reason)

def command(args, input_text=None, timeout=180):
    result = subprocess.run(args, input=input_text, capture_output=True,
                            text=True, timeout=timeout)
    if result.returncode:
        if args and args[0] == "docker" and "build" in args:
            print("DOCKER_BUILD_FAILURE_OUTPUT_BEGIN", flush=True)
            print(result.stdout, flush=True)
            print(result.stderr, flush=True)
            print("DOCKER_BUILD_FAILURE_OUTPUT_END", flush=True)
        raise RuntimeError("COMMAND_FAILED: " + " ".join(args)
                           + " " + result.stderr[-4000:])
    return result.stdout.strip()

def emit(status, **values):
    print(json.dumps({"status": status, **values}), flush=True)

def mirror_and_scan(policy, revision, assess, run=command, build_id=None):
    build_id = build_id if build_id is not None else os.environ.get("CODEBUILD_BUILD_ID", "")
    require(build_id.startswith(PROJECT + ":"), "DEDICATED_MANAGED_BUILD_REQUIRED")
    require(isinstance(revision, str) and re.fullmatch("[a-f0-9]{40}", revision),
            "EXACT_SOURCE_REVISION_REQUIRED")
    require(isinstance(policy, dict) and type(policy.get("schemaVersion")) is int
            and policy.get("schemaVersion") == 1 and policy.get("classification") == "PRIVATE_DEMO"
            and policy.get("chainStartupAllowed") is False
            and policy.get("mintEnabled") is False, "PRIVATE_DISABLED_POLICY_REQUIRED")
    image = policy["candidateImage"]
    reference, config = image["reference"], image["configDigest"]
    require(re.fullmatch(r"hyperledger/besu@sha256:[a-f0-9]{64}", reference),
            "PINNED_BESU_REFERENCE_REQUIRED")
    require(re.fullmatch(r"sha256:[a-f0-9]{64}", config), "CONFIG_DIGEST_REQUIRED")
    require(image["platform"] == "linux/amd64"
            and image["stage"] == "REVIEWED_CANDIDATE_NOT_NODE_START_APPROVAL",
            "CANDIDATE_POLICY_MISMATCH")
    tag = "candidate-" + reference.split("sha256:")[1]
    private = REGISTRY + "/" + REPOSITORY + ":" + tag
    def aws(*args, timeout=180):
        output = run(["aws", *args, "--region", REGION, "--output", "json",
                      "--no-cli-pager"], timeout=timeout)
        return json.loads(output) if output else {}
    require(aws("sts", "get-caller-identity").get("Account") == ACCOUNT,
            "SCAN_CALLER_ACCOUNT_MISMATCH")
    registry = aws("ecr", "get-registry-scanning-configuration")
    require(registry.get("registryId") == ACCOUNT
            and registry.get("scanningConfiguration", {}).get("scanType") == "BASIC",
            "ECR_BASIC_CONFIGURATION_REQUIRED")
    repositories = aws("ecr", "describe-repositories", "--repository-names", REPOSITORY).get("repositories", [])
    require(len(repositories) == 1, "SCAN_REPOSITORY_REQUIRED")
    repository = repositories[0]
    require(repository.get("registryId") == ACCOUNT
            and repository.get("repositoryName") == REPOSITORY
            and repository.get("repositoryUri") == REGISTRY + "/" + REPOSITORY
            and repository.get("imageTagMutability") == "IMMUTABLE"
            and repository.get("imageScanningConfiguration", {}).get("scanOnPush") is True,
            "SCAN_REPOSITORY_CONFIGURATION_MISMATCH")
    def locate():
        response = aws("ecr", "batch-get-image", "--repository-name", REPOSITORY,
                       "--image-ids", "imageTag=" + tag)
        images, failures = response.get("images", []), response.get("failures", [])
        if not images:
            require(len(failures) == 1 and failures[0].get("failureCode") == "ImageNotFound",
                    "IMAGE_LOOKUP_UNCONFIRMED")
            return None
        require(len(images) == 1 and not failures, "IMAGE_LOOKUP_AMBIGUOUS")
        found = images[0]
        require(found.get("registryId") == ACCOUNT
                and found.get("repositoryName") == REPOSITORY,
                "MIRROR_REPOSITORY_MISMATCH")
        manifest = json.loads(found["imageManifest"])
        require(manifest.get("config", {}).get("digest") == config,
                "EXISTING_MIRROR_CONFIG_MISMATCH")
        digest = found.get("imageId", {}).get("imageDigest")
        require(isinstance(digest, str) and re.fullmatch(r"sha256:[a-f0-9]{64}", digest),
                "MIRROR_DIGEST_REQUIRED")
        return digest
    digest = locate()
    reused = digest is not None
    if not reused:
        with tempfile.TemporaryDirectory(prefix="besu-scan-docker-") as directory:
            docker = ["docker", "--config", directory]
            emit("PULLING_PINNED_IMAGE", reference=reference)
            run([*docker, "pull", "--platform", "linux/amd64", reference])
            inspected = json.loads(run([*docker, "image", "inspect", reference]))
            require(len(inspected) == 1, "SOURCE_IMAGE_AMBIGUOUS")
            actual = inspected[0]
            require(actual.get("Id") == config and actual.get("Architecture") == "amd64"
                    and actual.get("Os") == "linux"
                    and actual.get("Config", {}).get("User") == image["defaultUser"]
                    and reference in actual.get("RepoDigests", []),
                    "SOURCE_IMAGE_IDENTITY_MISMATCH")
            password = run(["aws", "ecr", "get-login-password", "--region", REGION,
                            "--no-cli-pager"])
            run([*docker, "login", "--username", "AWS", "--password-stdin", REGISTRY],
                input_text=password + "\n")
            run([*docker, "tag", reference, private])
            emit("PUSHING_PINNED_IMAGE", repository=REPOSITORY, tag=tag)
            run([*docker, "push", private])
        digest = locate()
        require(digest is not None, "PUSH_OUTCOME_UNCONFIRMED")
    emit("WAITING_FOR_ECR_BASIC_SCAN", imageDigest=digest, reused=reused)
    readiness_path = Path(__file__).with_name("image-scan-readiness.py")
    readiness_spec = importlib.util.spec_from_file_location("scan_readiness", readiness_path)
    readiness = importlib.util.module_from_spec(readiness_spec)
    readiness_spec.loader.exec_module(readiness)
    report = readiness.wait_for_scan(
        lambda request_timeout: aws(
            "ecr", "describe-image-scan-findings",
            "--repository-name", REPOSITORY,
            "--image-id", "imageDigest=" + digest,
            timeout=request_timeout))
    emit("ECR_SCAN_COUNTS", imageDigest=digest,
         counts=report.get("imageScanFindings", {}).get("findingSeverityCounts"))
    result = assess(report, digest)
    return {**result, "sourceRevision": revision, "buildId": build_id,
            "publicImage": reference, "configDigest": config, "reused": reused}

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--policy", required=True)
    parser.add_argument("--source-revision", required=True)
    parser.add_argument("--patch-policy")
    parser.add_argument("--dockerfile")
    args = parser.parse_args()
    try:
        require((args.patch_policy is None) == (args.dockerfile is None),
                "PATCH_ARGUMENT_PAIR_REQUIRED")
        path = Path(__file__).with_name("image-scan-gate.py")
        spec = importlib.util.spec_from_file_location("scan_gate", path)
        gate = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(gate)
        if args.patch_policy is not None:
            patch_path = Path(__file__).with_name("image-patch-job.py")
            patch_spec = importlib.util.spec_from_file_location("patch_job", patch_path)
            patch_job = importlib.util.module_from_spec(patch_spec)
            patch_spec.loader.exec_module(patch_job)
            result = patch_job.build_and_scan(
                Path(args.policy).read_bytes(),
                Path(args.patch_policy).read_bytes(),
                Path(args.dockerfile).read_bytes(),
                args.source_revision, gate.assess_scan,
                run=command, emit=emit)
        else:
            result = mirror_and_scan(json.loads(Path(args.policy).read_text()),
                                     args.source_revision, gate.assess_scan)
        emit("BESU_IMAGE_SCAN_COMPLETED", result=result)
        return 0
    except Exception as error:
        emit("BESU_IMAGE_SCAN_STOPPED", reason=str(error),
             instruction="Preserve build output; do not treat this as image approval.")
        return 1

if __name__ == "__main__":
    raise SystemExit(main())
