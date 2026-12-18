#!/usr/bin/env python3
"""Explicit, journaled package bootstrap for the accepted empty AWS Besu host.
Plan performs reads only. No filesystem initialization or blockchain operations.
Python 3.9 standard library; execute a hash-verified published copy as root.
"""
import argparse
import contextlib
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
import urllib.request

POLICY = {
    "schemaVersion": 1,
    "repositoryRelease": "2023.12.20261217",
    "systemRelease": "2023.12.20261217-0.amzn2023.noarch",
    "account": "640237069320", "region": "us-west-2",
    "imageId": "ami-0ce32a2be76e12a33",
    "hostSourceRevision": "800352796fc005af2e1e21a201b1c27fc53ebe0d",
    "packages": {
        "docker": "0:25.0.18-1.amzn2023.0.4.x86_64",
        "nodejs22": "1:22.24.0-1.amzn2023.0.1.x86_64",
    },
}
PROVENANCE = Path("/etc/stablecoins/besu-host.json")
STATE_DIR = Path("/var/lib/stablecoins/toolchain")
UNITS = ("docker.service", "docker.socket")
# Observed against the exact Amazon Linux RPM: rpm -V passed, both binaries
# belong to docker, and actual SHA256s match its recorded file digests.
# RPM/engine and bundled CLI versions are distinct identities, not interchangeable.
VERIFIER_ID = "al2023-component-and-node-alternatives-v3"
EXECUTABLES = {
    "/usr/bin/docker": {
        "package": "docker", "version": "Docker version 25.0.14, build 0bab007",
        "sha256": "24f88d17d7a33c113660d7ce35f6bde5b347da9052e29d1e4f71fd4333e538a8",
    },
    "/usr/bin/dockerd": {
        "package": "docker", "version": "Docker version 25.0.18, build eaa0057",
        "sha256": "e13042777a340019a2f07985b1f49f30744688f496ec0ccb421dddeb72fc0829",
    },
    "/usr/bin/node-22": {"package": "nodejs22", "version": "v22.24.0"},
}

# Generic Node module paths are alternatives-managed ghost metadata in AL2023.
# Only the observed exact report and this root-owned path chain are acceptable.
NODE_MODULE_LINKS = {
    "/usr/lib/node_modules": "/etc/alternatives/node_modules",
    "/etc/alternatives/node_modules": "/usr/lib/nodejs22/lib/node_modules",
}
NODE_MODULE_DIRECTORIES = (
    "/", "/usr", "/usr/lib", "/etc", "/etc/alternatives", "/usr/lib/nodejs22",
    "/usr/lib/nodejs22/lib", "/usr/lib/nodejs22/lib/node_modules",
)


def path_metadata(path):
    info = Path(path).lstat()
    kind = ("symlink" if stat.S_ISLNK(info.st_mode) else
            "directory" if stat.S_ISDIR(info.st_mode) else "other")
    result = {"type": kind, "uid": info.st_uid, "gid": info.st_gid,
              "mode": stat.S_IMODE(info.st_mode)}
    if kind == "symlink":
        result["target"] = os.readlink(path)
    return result


def binary_sha256(path):
    digest = hashlib.sha256()
    with Path(path).open("rb") as binary:
        for chunk in iter(lambda: binary.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


class Refusal(RuntimeError):
    pass


def require(condition, reason):
    if not condition:
        raise Refusal(reason)


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"))


def command(args, allowed=(0,)):
    result = subprocess.run(args, text=True, stdout=subprocess.PIPE,
                            stderr=subprocess.PIPE, check=False, timeout=1800)
    require(result.returncode in allowed,
            "COMMAND_FAILED: " + " ".join(args) + " exit=" + str(result.returncode) +
            "\nstdout:\n" + result.stdout[-4000:] + "\nstderr:\n" + result.stderr[-4000:])
    return result.returncode, result.stdout.strip()


def protected(path, directory=False):
    info = path.lstat()
    require(not stat.S_ISLNK(info.st_mode), "SYMLINK_REFUSED: " + str(path))
    require(info.st_uid == 0 and info.st_mode & 0o077 == 0,
            "ROOT_ONLY_PATH_REQUIRED: " + str(path))
    require(stat.S_ISDIR(info.st_mode) if directory else stat.S_ISREG(info.st_mode),
            "UNEXPECTED_PATH_TYPE: " + str(path))


def identity():
    # IMDS only; never inherit HTTP proxy settings or print the IMDS token.
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    token_request = urllib.request.Request(
        "http://169.254.169.254/latest/api/token", method="PUT",
        headers={"X-aws-ec2-metadata-token-ttl-seconds": "60"})
    with opener.open(token_request, timeout=5) as response:
        token = response.read().decode("ascii")
    request = urllib.request.Request(
        "http://169.254.169.254/latest/dynamic/instance-identity/document",
        headers={"X-aws-ec2-metadata-token": token})
    with opener.open(request, timeout=5) as response:
        return json.load(response)


def dnf_command():
    return ["/usr/bin/dnf", "--releasever=" + POLICY["repositoryRelease"],
            "--disablerepo=*", "--enablerepo=amazonlinux", "--setopt=gpgcheck=1",
            "--setopt=install_weak_deps=False", "install", "-y"] + [
                name + "-" + version for name, version in POLICY["packages"].items()]


class Bootstrap:
    def __init__(self, run=command, get_identity=identity,
                 provenance=PROVENANCE, state_dir=STATE_DIR, secure=protected,
                 hash_file=binary_sha256, read_metadata=path_metadata):
        self.run, self.get_identity = run, get_identity
        self.provenance, self.state_dir, self.secure = provenance, state_dir, secure
        self.hash_file = hash_file
        self.read_metadata = read_metadata

    def inventory(self):
        versions = {}
        for name in POLICY["packages"]:
            code, output = self.run(["/usr/bin/rpm", "-q", "--qf",
                                     "%{EPOCHNUM}:%{VERSION}-%{RELEASE}.%{ARCH}", name], (0, 1))
            versions[name] = output if code == 0 else None
        return versions

    def inactive(self):
        for unit in UNITS:
            code, state = self.run(["/usr/bin/systemctl", "is-active", unit], (0, 3, 4))
            require(code != 0 and state in ("inactive", "unknown", "failed"),
                    "DOCKER_MUST_BE_STOPPED: " + unit + " " + state)

    def inspect(self, instance, volume):
        require(re.fullmatch(r"i-[0-9a-f]{17}", instance) is not None, "INVALID_INSTANCE")
        require(re.fullmatch(r"vol-[0-9a-f]{17}", volume) is not None, "INVALID_VOLUME")
        self.secure(self.provenance)
        source = json.loads(self.provenance.read_text())
        expected = {"schemaVersion": 1, "classification": "PRIVATE_DEMO",
                    "stage": "HOST_FOUNDATION_ONLY", "mintEnabled": False,
                    "sourceRevision": POLICY["hostSourceRevision"], "dataVolumeId": volume}
        require(source == expected and type(source.get("mintEnabled")) is bool and
                type(source.get("schemaVersion")) is int, "HOST_PROVENANCE_MISMATCH")
        actual = self.get_identity()
        for key, value in {"accountId": POLICY["account"], "region": POLICY["region"],
                           "imageId": POLICY["imageId"], "instanceId": instance,
                           "architecture": "x86_64"}.items():
            require(actual.get(key) == value, "IMDS_IDENTITY_MISMATCH: " + key)
        _, release = self.run(["/usr/bin/rpm", "-q", "--qf",
                               "%{VERSION}-%{RELEASE}.%{ARCH}", "system-release"])
        require(release == POLICY["systemRelease"], "SYSTEM_RELEASE_MISMATCH")
        self.inactive()
        context = {"policy": POLICY, "instanceId": instance, "dataVolumeId": volume}
        fingerprint = hashlib.sha256(canonical(context).encode()).hexdigest()
        journal = None
        if self.state_dir.exists():
            self.secure(self.state_dir, directory=True)
            path = self.state_dir / "operation.json"
            if path.exists() or path.is_symlink():
                self.secure(path)
                journal = json.loads(path.read_text())
                require(journal.get("fingerprint") == fingerprint, "JOURNAL_IDENTITY_MISMATCH")
        versions = self.inventory()
        if journal is None:
            require(all(v is None for v in versions.values()), "UNOWNED_PACKAGES_REFUSED")
        elif journal.get("status") == "COMPLETE":
            require(versions == POLICY["packages"], "INSTALLED_VERSION_DRIFT")
        return {"status": "TOOLCHAIN_PLAN", "fingerprint": fingerprint,
                "context": context, "installed": versions, "journal": journal,
                "installCommand": dnf_command(), "dockerMustRemainMasked": True,
                "dataVolumeModified": False, "mintEnabled": False}

    def save(self, value):
        target = self.state_dir / "operation.json"
        temporary = self.state_dir / "operation.pending"
        fd = os.open(str(temporary), os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w") as output:
            output.write(canonical(value) + "\n")
            output.flush()
            os.fsync(output.fileno())
        os.replace(str(temporary), str(target))
        directory = os.open(str(self.state_dir), os.O_RDONLY | os.O_DIRECTORY)
        try:
            os.fsync(directory)
        finally:
            os.close(directory)

    def no_package_transaction(self):
        code, pids = self.run(["/usr/bin/pgrep", "-x",
                               "dnf|dnf-3|dnf5|yum|rpm|rpmkeys|microdnf"], (0, 1))
        require(code == 1 and not pids, "PACKAGE_TRANSACTION_ACTIVE: " + pids)

    def node_module_alternative(self):
        evidence = {}
        for directory in NODE_MODULE_DIRECTORIES:
            actual = self.read_metadata(directory)
            require(actual["type"] == "directory" and actual["uid"] == 0 and
                    actual["gid"] == 0 and actual["mode"] & 0o022 == 0,
                    "UNTRUSTED_NODE_MODULE_DIRECTORY: " + directory)
            evidence[directory] = actual
        for link, target in NODE_MODULE_LINKS.items():
            actual = self.read_metadata(link)
            require(actual["type"] == "symlink" and actual["uid"] == 0 and
                    actual["gid"] == 0 and actual.get("target") == target,
                    "NODE_MODULE_ALTERNATIVE_MISMATCH: " + link)
            evidence[link] = actual
        return evidence

    def package_integrity(self, package):
        code, report = self.run(["/usr/bin/rpm", "-V", package], (0, 1))
        if code == 0:
            require(not report, "RPM_VERIFICATION_INCONSISTENT: " + package + " " + report)
            result = {"status": "PASSED"}
        else:
            findings = [line.split() for line in report.splitlines()]
            require(package == "nodejs22" and
                    findings == [[".M.......", "g", "/usr/lib/node_modules"]],
                    "RPM_INTEGRITY_FAILED: " + package + "\n" + report)
            result = {"status": "VERIFIED_MANAGED_ALTERNATIVE", "rpmFinding": report}
        if package == "nodejs22":
            result["managedPathEvidence"] = self.node_module_alternative()
        return result

    def verify(self):
        require(self.inventory() == POLICY["packages"], "INSTALLED_VERSION_MISMATCH")
        self.no_package_transaction()
        self.inactive()
        for unit in UNITS:
            _, state = self.run(["/usr/bin/systemctl", "is-enabled", unit], (0, 1))
            require(state == "masked", "PERSISTENT_DOCKER_MASK_REQUIRED: " + unit)
        integrity = {package: self.package_integrity(package) for package in POLICY["packages"]}
        evidence = {}
        for executable, expected in EXECUTABLES.items():
            _, owner = self.run(["/usr/bin/rpm", "-qf", "--qf", "%{NAME}", executable])
            require(owner == expected["package"], "EXECUTABLE_OWNER_MISMATCH: " + executable)
            actual = {"package": owner}
            if "sha256" in expected:
                actual["sha256"] = self.hash_file(executable)
                require(actual["sha256"] == expected["sha256"],
                        "EXECUTABLE_DIGEST_MISMATCH: " + executable)
            _, output = self.run([executable, "--version"])
            require(output == expected["version"],
                    "EXECUTABLE_VERSION_MISMATCH: " + executable + " actual=" + output +
                    " expected=" + expected["version"])
            actual["version"] = output
            evidence[executable] = actual
        self.no_package_transaction()
        return {"verifier": VERIFIER_ID, "verifierSourceSha256": binary_sha256(__file__),
                "rpmIntegrity": "VERIFIED", "packageIntegrity": integrity, "executables": evidence}

    def complete(self, instance, volume, confirmation):
        # A separate operator action verifies existing state; it cannot install,
        # mask/unmask/start units or erase the original interrupted intent.
        plan = self.inspect(instance, volume)
        require(confirmation == plan["fingerprint"], "PLAN_CONFIRMATION_REQUIRED")
        previous = plan["journal"]
        require(previous is not None and previous.get("status") in ("STARTED", "COMPLETE"),
                "EXISTING_INITIALIZATION_JOURNAL_REQUIRED")
        require(previous.get("context") == plan["context"], "JOURNAL_CONTEXT_MISMATCH")
        evidence = self.verify()
        if previous["status"] == "COMPLETE":
            return {"status": "TOOLCHAIN_ALREADY_VERIFIED", "fingerprint": confirmation,
                    "verification": evidence, "packageTransactionRepeated": False}
        record = dict(previous)
        record["status"] = "COMPLETE"
        record["completion"] = {"previousStatus": "STARTED",
                                "completedAt": datetime.now(timezone.utc).isoformat(),
                                "method": "VERIFY_EXISTING_PACKAGES_ONLY",
                                "packageTransactionRepeated": False, "verification": evidence}
        self.save(record)
        return {"status": "TOOLCHAIN_EXISTING_INSTALLATION_VERIFIED",
                "fingerprint": confirmation, "verification": evidence,
                "packageTransactionRepeated": False, "docker": "masked/inactive",
                "dataVolumeModified": False, "mintEnabled": False}

    def install(self, instance, volume, confirmation):
        plan = self.inspect(instance, volume)
        require(confirmation == plan["fingerprint"], "PLAN_CONFIRMATION_REQUIRED")
        if plan["journal"] is not None:
            require(plan["journal"].get("status") == "COMPLETE",
                    "PRIOR_ATTEMPT_REQUIRES_INSPECTION_NO_AUTOMATIC_RETRY")
            self.verify()
            return {"status": "TOOLCHAIN_ALREADY_VERIFIED", "fingerprint": confirmation}
        record = {"fingerprint": confirmation, "context": plan["context"], "status": "STARTED"}
        self.save(record)  # Durable intent before any package/unit mutation.
        # Persistent masks block RPM scripts and subsequent reboot startup. A later
        # reviewed node bootstrap must explicitly unmask; never start Docker here.
        self.run(["/usr/bin/systemctl", "mask", *UNITS])
        self.inactive()
        self.run(dnf_command())
        evidence = self.verify()
        record["status"] = "COMPLETE"
        record["verification"] = evidence
        self.save(record)
        return {"status": "TOOLCHAIN_INSTALLED_VERIFIED", "fingerprint": confirmation,
                "packages": POLICY["packages"], "docker": "masked/inactive",
                "dataVolumeModified": False, "mintEnabled": False}


@contextlib.contextmanager
def install_lock(directory):
    import fcntl
    # Reject links before mkdir/open. Existing common parent must be trusted.
    for parent in reversed(directory.parents):
        if parent.exists():
            info = parent.lstat()
            require(not parent.is_symlink() and info.st_uid == 0 and
                    info.st_mode & 0o022 == 0, "UNTRUSTED_STATE_PARENT")
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    # mkdir(parents=True) uses umask for intermediate directories; never trust
    # an existing user-owned parent or chmod it to hide that history.
    protected(directory, directory=True)
    fd = os.open(str(directory / "lock"), os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW, 0o600)
    try:
        require(os.fstat(fd).st_uid == 0 and os.fstat(fd).st_mode & 0o077 == 0,
                "UNTRUSTED_LOCK")
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield
    finally:
        os.close(fd)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("plan", "install", "complete"))
    parser.add_argument("--instance", required=True)
    parser.add_argument("--volume", required=True)
    parser.add_argument("--confirm")
    args = parser.parse_args()
    require(sys.platform == "linux" and os.geteuid() == 0, "LINUX_ROOT_REQUIRED")
    bootstrap = Bootstrap()
    if args.mode == "plan":
        print(json.dumps(bootstrap.inspect(args.instance, args.volume), indent=2))
    else:
        # Validate identity and confirmation before creating even the lock dir.
        plan = bootstrap.inspect(args.instance, args.volume)
        require(args.confirm == plan["fingerprint"], "PLAN_CONFIRMATION_REQUIRED")
        if args.mode == "complete":
            require(plan["journal"] is not None, "EXISTING_INITIALIZATION_JOURNAL_REQUIRED")
        with install_lock(STATE_DIR):
            action = bootstrap.complete if args.mode == "complete" else bootstrap.install
            print(json.dumps(action(args.instance, args.volume, args.confirm), indent=2))


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(json.dumps({"status": "TOOLCHAIN_STOPPED", "reason": str(error),
                          "instruction": "Preserve journal and report output; do not retry an uncertain install."}),
              file=sys.stderr)
        sys.exit(1)
