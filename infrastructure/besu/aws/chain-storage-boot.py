#!/usr/bin/env python3
"""Install only the accepted storage mount unit; never mount, format or reboot."""
import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import posixpath
import re
import stat
import sys
import uuid

MOUNT_SHA256 = "79bf2acd39ccbf3465fe82c6e12505dd833eaca940268542ca5e37a5925a55cf"
UNIT = "srv-stablecoins-besu.mount"
UNIT_PATH = "/etc/systemd/system/" + UNIT
DEVICE_LINK = "/dev/disk/by-id/nvme-Amazon_Elastic_Block_Store_vol008eb90fe37e59666"
UNIT_TEXT = ("[Unit]\nDescription=StableCoins private Besu chain storage\nJobTimeoutSec=90s\n\n"
             "[Mount]\nWhat=" + DEVICE_LINK + "\nWhere=/srv/stablecoins/besu\nType=xfs\n"
             "Options=nodev,nosuid,noexec\nDirectoryMode=0700\nTimeoutSec=60s\n\n"
             "[Install]\nWantedBy=local-fs.target\n")
UNIT_SHA256 = hashlib.sha256(UNIT_TEXT.encode()).hexdigest()


def require(value, reason):
    if not value:
        raise RuntimeError(reason)


def load_mount(path):
    data = Path(path).read_bytes()
    require(hashlib.sha256(data).hexdigest() == MOUNT_SHA256, "MOUNT_SOURCE_DIGEST_MISMATCH")
    spec = importlib.util.spec_from_file_location("verified_mount", path)
    module = importlib.util.module_from_spec(spec)
    exec(compile(data, str(path), "exec"), module.__dict__)
    return module


def parse_properties(output):
    properties = {}
    for line in output.splitlines():
        key, separator, value = line.partition("=")
        require(separator and key not in properties, "INVALID_SYSTEMD_PROPERTIES")
        properties[key] = value
    return properties


def boot_id():
    value = Path("/proc/sys/kernel/random/boot_id").read_text().strip()
    require(str(uuid.UUID(value)) == value, "INVALID_BOOT_ID")
    return value


def trusted(path, directory=False):
    info = path.lstat()
    require((stat.S_ISDIR(info.st_mode) if directory else stat.S_ISREG(info.st_mode)) and
            info.st_uid == 0 and info.st_gid == 0 and info.st_mode & 0o022 == 0,
            "UNTRUSTED_BOOT_CONFIGURATION_PATH: " + str(path))
    return info


class UnitFiles:
    def __init__(self, target=UNIT_PATH, fstab="/etc/fstab"):
        self.target, self.fstab = Path(target), Path(fstab)
        self.pending = self.target.with_name("." + self.target.name + ".pending")

    def inspect(self):
        for parent in reversed(self.target.parents):
            trusted(parent, directory=True)
        require(not self.pending.exists() and not self.pending.is_symlink(),
                "PENDING_UNIT_WRITE_PRESERVE_AND_REPORT")
        if self.target.exists() or self.target.is_symlink():
            info = trusted(self.target)
            require(stat.S_IMODE(info.st_mode) == 0o644, "UNEXPECTED_MOUNT_UNIT_MODE")
            return self.target.read_bytes()
        return None

    def check_fstab(self):
        trusted(self.fstab)
        for line in self.fstab.read_text().splitlines():
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            fields = line.split()
            require(len(fields) >= 4, "UNRECOGNIZED_FSTAB_ENTRY")
            target = re.sub(r"\\([0-7]{3})", lambda match: chr(int(match[1], 8)), fields[1])
            require("\\" not in target, "UNRECOGNIZED_FSTAB_TARGET_ESCAPE")
            target = posixpath.normpath(target)
            if target.startswith("/"):target = "/" + target.lstrip("/")
            require(target != "/srv/stablecoins/besu" and
                    not target.startswith("/srv/stablecoins/besu/"), "CONFLICTING_FSTAB_STORAGE_ENTRY")

    def write(self):
        require(self.inspect() is None, "EXISTING_UNIT_REFUSED")
        fd = os.open(str(self.pending), os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o644)
        with os.fdopen(fd, "wb") as stream:
            stream.write(UNIT_TEXT.encode())
            stream.flush()
            os.fchmod(stream.fileno(), 0o644)
            os.fsync(stream.fileno())
        # Hard-link publication refuses an existing destination atomically.
        os.link(str(self.pending), str(self.target), follow_symlinks=False)
        self.sync_parent()
        self.pending.unlink()
        self.sync_parent()

    def verify_enablement(self):
        wants = self.target.parent / "local-fs.target.wants"
        trusted(wants, directory=True)
        link = wants / UNIT
        info = link.lstat()
        require(stat.S_ISLNK(info.st_mode) and info.st_uid == 0 and info.st_gid == 0 and
                link.resolve(strict=True) == self.target.resolve(strict=True),
                "BOOT_MOUNT_WANTS_LINK_MISMATCH")

    def sync_parent(self):
        fd = os.open(str(self.target.parent), os.O_RDONLY | os.O_DIRECTORY)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)


def check_device_link(observed):
    link = Path(DEVICE_LINK)
    for parent in reversed(link.parents):
        trusted(parent, directory=True)
    info = link.lstat()
    require(stat.S_ISLNK(info.st_mode) and info.st_uid == 0 and info.st_gid == 0,
            "UNTRUSTED_EBS_DEVICE_LINK")
    require(str(link.resolve(strict=True)) == observed["path"], "EBS_DEVICE_LINK_MISMATCH")
    actual = link.resolve(strict=True).lstat()
    require(stat.S_ISBLK(actual.st_mode) and actual.st_uid == 0 and
            (os.major(actual.st_rdev), os.minor(actual.st_rdev)) ==
            (observed["deviceIdentity"]["major"], observed["deviceIdentity"]["minor"]),
            "EBS_DEVICE_LINK_BLOCK_IDENTITY_MISMATCH")


def mounted_identity(operation, instance, volume, confirmation):
    record = operation.format_record(instance, volume, confirmation)
    identity = operation.identity(record)
    require(operation.read_mount(identity)["status"] == "MOUNT_COMPLETE", "COMPLETE_MOUNT_REQUIRED")
    observed = operation.observe(record, mounted=True)
    operation.paths.marker(identity, observed["deviceIdentity"])
    check_device_link(observed)
    return identity


class BootMount:
    def __init__(self, guard, state, files, run, now, get_boot_id=boot_id):
        self.guard, self.state, self.files, self.run = guard, state, files, run
        self.now, self.get_boot_id = now, get_boot_id

    def identity(self):
        return {"storage": self.guard(), "unit": UNIT, "unitPath": UNIT_PATH,
                "unitSha256": UNIT_SHA256, "deviceLink": DEVICE_LINK}

    def properties(self):
        _, output = self.run(["/usr/bin/systemctl", "show", UNIT, "-p", "LoadState", "-p", "ActiveState",
                              "-p", "FragmentPath", "-p", "UnitFileState", "-p", "DropInPaths"])
        value = parse_properties(output)
        require(value.get("LoadState") == "loaded" and value.get("ActiveState") == "active" and
                value.get("DropInPaths") == "", "ACTIVE_UNMODIFIED_MOUNT_REQUIRED")
        return value

    def preflight(self):
        identity = self.identity()
        require(not self.state.present(), "EXISTING_BOOT_INTENT_USE_VERIFY")
        self.files.check_fstab()
        require(self.files.inspect() is None, "EXISTING_UNIT_REFUSED")
        properties = self.properties()
        require(properties.get("FragmentPath") == "" and properties.get("UnitFileState") == "",
                "EXISTING_BOOT_CONFIGURATION_REFUSED")
        return identity

    def configured(self):
        self.files.check_fstab()
        require(self.files.inspect() == UNIT_TEXT.encode(), "BOOT_UNIT_CONTENT_MISMATCH")
        properties = self.properties()
        require(properties.get("FragmentPath") == UNIT_PATH and properties.get("UnitFileState") == "enabled",
                "BOOT_UNIT_NOT_LOADED_AND_ENABLED")
        _, state = self.run(["/usr/bin/systemctl", "is-enabled", UNIT])
        require(state == "enabled", "BOOT_UNIT_ENABLEMENT_UNCONFIRMED")
        self.files.verify_enablement()

    def result(self, identity, status, reboot_observed=False):
        return {"status": status, "filesystemUUID": identity["storage"]["filesystemUUID"],
                "unit": UNIT, "deviceLink": DEVICE_LINK, "automaticRemountConfigured": status != "CHAIN_BOOT_MOUNT_PLAN",
                "rebootObserved": reboot_observed, "formatExecuted": False,
                "mountExecuted": False, "rebootExecuted": False, "dockerStarted": False, "mintEnabled": False}

    def plan(self):
        return self.result(self.preflight(), "CHAIN_BOOT_MOUNT_PLAN")

    def install(self):
        identity = self.preflight()
        record = {"status": "BOOT_MOUNT_INTENT", "identity": identity,
                  "installedBootId": self.get_boot_id(), "intentAtUTC": self.now()}
        self.state.begin()
        self.state.save(record)
        require(self.state.read() == record, "BOOT_INTENT_READBACK_MISMATCH")
        self.files.write()
        self.run(["/usr/bin/systemd-analyze", "--man=no", "verify", UNIT_PATH])
        self.run(["/usr/bin/systemctl", "daemon-reload"])
        self.run(["/usr/bin/systemctl", "enable", UNIT])
        require(self.identity() == identity, "MOUNT_IDENTITY_CHANGED_DURING_INSTALL")
        self.configured()
        self.state.save({**record, "status": "BOOT_MOUNT_COMPLETE", "completedAtUTC": self.now()})
        return self.result(identity, "CHAIN_BOOT_MOUNT_CONFIGURED")

    def verify(self, complete=False):
        identity = self.identity()
        record = self.state.read()
        require(record.get("identity") == identity and record.get("status") in
                ("BOOT_MOUNT_INTENT", "BOOT_MOUNT_COMPLETE"), "BOOT_JOURNAL_IDENTITY_MISMATCH")
        require(str(uuid.UUID(record["installedBootId"])) == record["installedBootId"], "INVALID_SAVED_BOOT_ID")
        self.configured()
        if record["status"] == "BOOT_MOUNT_INTENT":
            require(complete, "BOOT_INTENT_REQUIRES_EXPLICIT_COMPLETE")
            self.state.save({**record, "status": "BOOT_MOUNT_COMPLETE", "completedAtUTC": self.now(),
                             "completionMethod": "OBSERVE_EXISTING_UNIT_ONLY"})
        return self.result(identity, "CHAIN_BOOT_MOUNT_VERIFIED",
                           self.get_boot_id() != record["installedBootId"])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("plan", "install", "verify", "complete"))
    parser.add_argument("--instance", required=True)
    parser.add_argument("--volume", required=True)
    parser.add_argument("--confirm", required=True)
    args = parser.parse_args()
    require(sys.platform == "linux" and os.geteuid() == 0, "LINUX_ROOT_REQUIRED")
    mount = load_mount(Path(__file__).with_name("chain-storage-mount.py"))
    initialization = mount.load_initialization(Path(__file__).with_name("chain-storage-initialize.py"))
    plan = initialization.load_plan(Path(__file__).with_name("chain-storage-plan.py"))
    core = plan.load_toolchain(Path(__file__).with_name("host-toolchain.py"))
    with core.install_lock(core.STATE_DIR):
        operation = mount.Mount(initialization, plan, core,
                                initialization.State(core, plan.STATE_DIR),
                                initialization.State(core, Path(plan.STATE_DIR) / "mount"),
                                mount.Paths(plan, core, initialization))
        boot = BootMount(lambda: mounted_identity(operation, args.instance, args.volume, args.confirm),
                         initialization.State(core, Path(plan.STATE_DIR) / "boot"), UnitFiles(),
                         core.command, initialization.utc)
        result = (boot.plan() if args.mode == "plan" else boot.install() if args.mode == "install"
                  else boot.verify(args.mode == "complete"))
        print(json.dumps(result, indent=2))


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(json.dumps({"status": "CHAIN_BOOT_MOUNT_STOPPED", "reason": str(error),
                          "instruction": "Preserve configuration and journals; report output without retrying."}),
              file=sys.stderr)
        sys.exit(1)
