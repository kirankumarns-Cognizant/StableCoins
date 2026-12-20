#!/usr/bin/env python3
"""Read-only storage/tool identity for image operations, including active Docker.
This is not the future initialized-chain startup guard.
"""
import hashlib
import importlib.util
import json
from pathlib import Path
import re
import stat
from types import SimpleNamespace

BOOT_SHA256 = "c75e12daf3f6ffee098dcd8fabc2b8837dacb99fc9fb929781f353ada5029ecb"


def require(value, reason):
    if not value:
        raise RuntimeError(reason)


def load_verified(path, digest, name):
    data = Path(path).read_bytes()
    require(hashlib.sha256(data).hexdigest() == digest, "RUNTIME_SOURCE_DIGEST_MISMATCH: " + name)
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    exec(compile(data, str(path), "exec"), module.__dict__)
    return module


def dependencies(directory):
    root = Path(directory)
    boot = load_verified(root / "chain-storage-boot.py", BOOT_SHA256, "verified_boot")
    mount = boot.load_mount(root / "chain-storage-mount.py")
    initialization = mount.load_initialization(root / "chain-storage-initialize.py")
    plan = initialization.load_plan(root / "chain-storage-plan.py")
    core = plan.load_toolchain(root / "host-toolchain.py")
    return boot, mount, initialization, plan, core


class HostEvidence:
    def __init__(self, core, initialization, base=None, get_identity=None,
                 read_provenance=None, read_journal=None, verify_tools=None):
        self.core, self.initialization = core, initialization
        self.base = base or core.Bootstrap()
        self.get_identity = get_identity or core.identity
        self.read_provenance = read_provenance or self.provenance
        self.read_journal = read_journal or (lambda: initialization.State(core, core.STATE_DIR).read())
        self.verify_tools = verify_tools or self.installed_tools

    def provenance(self):
        self.core.protected(self.core.PROVENANCE)
        return json.loads(self.core.PROVENANCE.read_text())

    def runtime_package_integrity(self, package):
        if package != "docker":
            return self.base.package_integrity(package)
        code, report = self.base.run(["/usr/bin/rpm", "-V", package], (0, 1))
        if code == 0:
            if report:
                raise self.core.Refusal("RPM_VERIFICATION_INCONSISTENT: docker " + report)
            return {"status": "PASSED"}
        findings = [tuple(line.split()) for line in report.splitlines()]
        allowed = {
            (".M.......", "g", "/run/docker"),
            (".M.......", "/var/lib/docker"),
        }
        if not findings or len(findings) != len(set(findings)) or not set(findings).issubset(allowed):
            raise self.core.Refusal("RPM_INTEGRITY_FAILED: docker\n" + report)
        evidence = {}
        for name, mode in {"/run/docker": 0o755, "/var/lib/docker": 0o710}.items():
            actual = Path(name).lstat()
            if not (stat.S_ISDIR(actual.st_mode) and actual.st_uid == 0
                    and actual.st_gid == 0 and stat.S_IMODE(actual.st_mode) == mode):
                raise self.core.Refusal("RUNTIME_DOCKER_DIRECTORY_MISMATCH: " + name)
            evidence[name] = {"mode": oct(mode), "uid": actual.st_uid, "gid": actual.st_gid}
        return {"status": "VERIFIED_RUNTIME_DIRECTORIES", "rpmFinding": report,
                "directoryEvidence": evidence}

    def installed_tools(self):
        base, core = self.base, self.core
        base.no_package_transaction()
        _, release = base.run(["/usr/bin/rpm", "-q", "--qf", "%{VERSION}-%{RELEASE}.%{ARCH}", "system-release"])
        require(release == core.POLICY["systemRelease"], "RUNTIME_SYSTEM_RELEASE_MISMATCH")
        require(base.inventory() == core.POLICY["packages"], "RUNTIME_INSTALLED_VERSION_MISMATCH")
        for package in core.POLICY["packages"]:
            self.runtime_package_integrity(package)
        for executable, expected in core.EXECUTABLES.items():
            _, owner = base.run(["/usr/bin/rpm", "-qf", "--qf", "%{NAME}", executable])
            require(owner == expected["package"], "RUNTIME_EXECUTABLE_OWNER_MISMATCH")
            if "sha256" in expected:
                require(base.hash_file(executable) == expected["sha256"], "RUNTIME_EXECUTABLE_DIGEST_MISMATCH")
            _, version = base.run([executable, "--version"])
            require(version == expected["version"], "RUNTIME_EXECUTABLE_VERSION_MISMATCH")
        base.no_package_transaction()
        # Deliberately no inactive/masked assertion: engine state is checked by
        # the separate explicit lifecycle operation, not by a storage observer.
        return {"packagesAndExecutablesVerified": True, "dockerStateAssessedHere": False}

    def accepted_host(self, instance, volume):
        require(re.fullmatch(r"i-[0-9a-f]{17}", instance) and
                re.fullmatch(r"vol-[0-9a-f]{17}", volume), "INVALID_RUNTIME_HOST_OR_VOLUME")
        core = self.core
        expected = {"schemaVersion": 1, "classification": "PRIVATE_DEMO", "stage": "HOST_FOUNDATION_ONLY",
                    "mintEnabled": False, "sourceRevision": core.POLICY["hostSourceRevision"], "dataVolumeId": volume}
        source = self.read_provenance()
        require(source == expected and type(source.get("schemaVersion")) is int and
                type(source.get("mintEnabled")) is bool, "RUNTIME_HOST_PROVENANCE_MISMATCH")
        actual = self.get_identity()
        for key, value in {"accountId": core.POLICY["account"], "region": core.POLICY["region"],
                           "imageId": core.POLICY["imageId"], "instanceId": instance,
                           "architecture": "x86_64"}.items():
            require(actual.get(key) == value, "RUNTIME_IMDS_IDENTITY_MISMATCH: " + key)
        context = {"policy": core.POLICY, "instanceId": instance, "dataVolumeId": volume}
        fingerprint = hashlib.sha256(core.canonical(context).encode()).hexdigest()
        journal = self.read_journal()
        require(journal.get("status") == "COMPLETE" and journal.get("context") == context and
                journal.get("fingerprint") == fingerprint, "RUNTIME_TOOL_JOURNAL_MISMATCH")
        verification = self.verify_tools()
        return {"context": context, "fingerprint": fingerprint, "journal": journal,
                "currentVerification": verification}


class StorageGuard:
    def __init__(self, boot, mount, initialization, plan, core, host=None, run=None):
        self.boot, self.mount, self.initialization, self.plan, self.core = boot, mount, initialization, plan, core
        self.run = run or core.command
        self.host = host or HostEvidence(core, initialization, base=core.Bootstrap(run=self.run))

    def check(self, instance, volume):
        boot, mount, initialization, plan, core = self.boot, self.mount, self.initialization, self.plan, self.core
        planner = SimpleNamespace(accepted_host=self.host.accepted_host, block_metadata=plan.device_metadata)
        operation = mount.Mount(initialization, plan, core,
                                initialization.State(core, plan.STATE_DIR),
                                initialization.State(core, Path(plan.STATE_DIR) / "mount"),
                                mount.Paths(plan, core, initialization), planner=planner, run=self.run)
        identity = boot.mounted_identity(operation, instance, volume, initialization.CONFIRMATION)
        booter = boot.BootMount(lambda: identity, initialization.State(core, Path(plan.STATE_DIR) / "boot"),
                                boot.UnitFiles(), self.run, initialization.utc)
        evidence = booter.verify()
        require(evidence["rebootObserved"], "STORAGE_REBOOT_ACCEPTANCE_REQUIRED")
        return identity
