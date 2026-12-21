#!/usr/bin/env python3
"""Read-only session prerequisites. Never installs, initializes or starts services."""
import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import shutil
import subprocess

HERE = Path(__file__).resolve().parent
PROVENANCE = Path("/etc/stablecoins/besu-host.json")
INSTANCE = "i-0edc4eea9a8efa5ee"
VOLUME = "vol-008eb90fe37e59666"
COMPOSE_SHA = "cf2713394ca63900da5d00e0be12045634cea93a504e1ab2f2ae24eed7f2d359"

def require(value, reason):
    if not value:
        raise RuntimeError(reason)

def run(args):
    result = subprocess.run(args, capture_output=True, text=True, timeout=15)
    require(result.returncode == 0, result.stderr.strip()[:400] or "COMMAND_FAILED")
    return result.stdout.strip()

def acceptance(value):
    require(value.get("status") == "IMAGE_READINESS_ACCEPTED",
            "ACCEPTED_IMAGE_RECORD_REQUIRED")
    require(value.get("chainStartupAllowed") is False
            and value.get("mintEnabled") is False
            and value.get("version1MustRetain") is True,
            "IMAGE_BOUNDARY_FLAGS_INVALID")
    require(re.fullmatch(
        r"640237069320\.dkr\.ecr\.us-west-2\.amazonaws\.com/stablecoins-test/besu-runtime@sha256:[a-f0-9]{64}",
        value.get("imageReference", "")), "PINNED_PRIVATE_IMAGE_REQUIRED")
    require(value.get("scan", {}).get("status") == "ECR_BASIC_SCAN_GATE_PASSED",
            "ACCEPTED_SCAN_RECORD_REQUIRED")
    return value["imageReference"]

def cloud_tools(runner=run, which=shutil.which):
    missing = [name for name in ("aws", "git", "node", "npm") if not which(name)]
    require(not missing, "MISSING_CLOUDSHELL_TOOLS: " + ",".join(missing))
    account = runner(["aws", "sts", "get-caller-identity",
                      "--query", "Account", "--output", "text", "--no-cli-pager"])
    require(account == "640237069320", "AWS_ACCOUNT_MISMATCH")
    node = runner(["node", "--version"])
    require(re.fullmatch(r"v(?:22|24)\.\d+\.\d+", node), "CLOUDSHELL_SUPPORTED_NODE_REQUIRED")
    return {"account": account, "node": node}

def inspect(context):
    report = {"context": context, "checks": [], "actionsStarted": False,
              "chainStartupAllowed": False, "mintEnabled": False}
    def check(name, action):
        try:
            detail = action()
            report["checks"].append({"name": name, "status": "PASSED",
                                     "detail": detail})
            return detail
        except Exception as error:
            report["checks"].append({"name": name, "status": "BLOCKED",
                                     "reason": str(error)[:600]})
            return None
    if context == "cloudshell":
        if PROVENANCE.exists():
            report.update(status="WRONG_CONTEXT",
                          nextAction="Exit SSM and run this command in ordinary CloudShell.")
            return report
        check("cloudToolsAndAccount", cloud_tools)
        record = check("acceptedImage", lambda: json.loads(
            (HERE / "besu-v2-image-acceptance.json").read_text()))
        if record is not None:
            reference = check("acceptedImageBoundary", lambda: acceptance(record))
            report["acceptedImage"] = reference
        checkpoint = Path.home() / ".stablecoins-operations-status.json"
        if checkpoint.exists():
            def saved_progress():
                saved = json.loads(checkpoint.read_text())
                return {"nextAction": saved.get("nextAction"),
                        "recordedAtUTC": saved.get("recordedAtUTC")}
            saved = check("savedProgress", saved_progress)
            if saved:
                report["savedNextAction"] = saved.get("nextAction")
        report["hostSessionCommand"] = (
            "aws ssm start-session --region us-west-2 --target " + INSTANCE)
        report["nextAction"] = "Use the recorded next action; enter SSM only for host operations."
    else:
        if not PROVENANCE.exists() or os.geteuid() != 0:
            report.update(status="WRONG_CONTEXT",
                          nextAction="Run with sudo inside SSM on " + INSTANCE)
            return report
        def storage():
            spec = importlib.util.spec_from_file_location(
                "preflight_runtime_guard", HERE / "runtime-storage-guard.py")
            guard = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(guard)
            boot, mount, initialization, plan, core = guard.dependencies(HERE)
            guard.StorageGuard(boot, mount, initialization, plan, core).check(
                INSTANCE, VOLUME)
            return "Existing protected host/storage guard passed."
        check("protectedHostAndStorage", storage)
        docker = ["/usr/bin/docker", "--host", "unix:///run/docker.sock",
                  "--config", "/var/lib/stablecoins/besu-runtime/docker-cli"]
        def engine():
            info = json.loads(run(docker + ["info", "--format",
                '{"memory":{{.MemTotal}},"cpus":{{.NCPU}},"version":"{{.ServerVersion}}"}']))
            require(info["memory"] >= 12 * 1024**3 and info["cpus"] >= 4,
                    "INSUFFICIENT_CHAIN_HOST_CAPACITY")
            require(info["version"] == "25.0.18", "DOCKER_VERSION_MISMATCH")
            return info
        check("dockerAndCapacity", engine)
        def compose():
            plugin = Path("/usr/local/lib/docker/cli-plugins/docker-compose")
            require(plugin.is_file() and not plugin.is_symlink(),
                    "COMPOSE_PLUGIN_MISSING")
            metadata = plugin.stat()
            require(metadata.st_uid == 0 and metadata.st_mode & 0o022 == 0,
                    "COMPOSE_PLUGIN_PERMISSIONS_INVALID")
            require(hashlib.sha256(plugin.read_bytes()).hexdigest() == COMPOSE_SHA,
                    "COMPOSE_PLUGIN_DIGEST_MISMATCH")
            version = run(docker + ["compose", "version", "--short"])
            require(version.lstrip("v") == "5.8.1", "COMPOSE_VERSION_MISMATCH")
            return version
        check("pinnedCompose", compose)
        check("node", lambda: run(["/usr/bin/node-22", "--version"]))
        record = check("acceptedImageRecord", lambda: json.loads(
            (HERE / "besu-v2-image-acceptance.json").read_text()))
        if record is not None:
            reference = check("acceptedImageBoundary", lambda: acceptance(record))
            if reference:
                def image():
                    values = json.loads(run(docker + ["image", "inspect", reference]))
                    require(len(values) == 1, "ACCEPTED_IMAGE_NOT_DELIVERED")
                    require(values[0]["Id"] == record["configDigest"],
                            "HOST_IMAGE_CONFIG_MISMATCH")
                    require(values[0]["Config"]["User"] == "1000:1000",
                            "HOST_IMAGE_USER_MISMATCH")
                    return reference
                check("acceptedImageDelivered", image)
        report["nativeLibraryRequirement"] = (
            "Use accepted-image native libraries and separate executable temporary scratch; "
            "keep persistent chain storage noexec.")
        report["nextAction"] = (
            "Resolve reported prerequisites before explicit AWS chain initialization. "
            "This check does not approve chain startup.")
    report["status"] = ("PREREQUISITE_CHECKS_PASSED" if all(
        item["status"] == "PASSED" for item in report["checks"])
        else "PREREQUISITES_PENDING")
    return report

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--context", choices=("cloudshell", "host"), required=True)
    args = parser.parse_args()
    report = inspect(args.context)
    print(json.dumps(report, indent=2))
    return 0 if report["status"] == "PREREQUISITE_CHECKS_PASSED" else 1

if __name__ == "__main__":
    raise SystemExit(main())
