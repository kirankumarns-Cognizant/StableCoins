#!/usr/bin/env python3
"""Guarded explicit mount and volume marker; no format, fstab or daemon startup."""
import argparse
import copy
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import sys

INITIALIZATION_SHA256 = "87cff7ef28c281a2b79b86103f51c081bae4312c7ed40f3c075a8e4aea05b822"
FILESYSTEM_UUID = "99be4cee-b185-4471-a76c-fc5533b5c97d"
OPTIONS = ("nodev", "nosuid", "noexec")


def require(value, reason):
    if not value:
        raise RuntimeError(reason)


def load_initialization(path):
    data = Path(path).read_bytes()
    require(hashlib.sha256(data).hexdigest() == INITIALIZATION_SHA256,
            "INITIALIZATION_SOURCE_DIGEST_MISMATCH")
    spec = importlib.util.spec_from_file_location("verified_initialization", path)
    module = importlib.util.module_from_spec(spec)
    exec(compile(data, str(path), "exec"), module.__dict__)
    return module


class Paths:
    def __init__(self, plan, core, initialization):
        self.plan, self.core, self.initialization = plan, core, initialization
        self.target = Path(plan.MOUNTPOINT)

    def check(self, mounted=False):
        for path in (Path("/"), Path("/srv"), self.target.parent, self.target):
            info = self.plan.path_metadata(path.as_posix())
            if info is not None:
                require(info["directory"] and info["uid"] == 0 and info["gid"] == 0 and
                        info["mode"] & 0o022 == 0, "UNTRUSTED_MOUNT_PATH: " + str(path))
                if path == self.target.parent:
                    require(info["mode"] == 0o700, "PRIVATE_MOUNT_PARENT_REQUIRED")
                if path == self.target and not mounted:
                    require(info["empty"] and info["mode"] == 0o700,
                            "NONEMPTY_OR_NONPRIVATE_MOUNTPOINT")
            elif mounted:
                raise RuntimeError("MOUNT_PATH_MISSING: " + str(path))

    def prepare(self):
        self.check()
        for path in (self.target.parent, self.target):
            if not path.exists():
                path.mkdir(mode=0o700)
                fd = os.open(str(path.parent), os.O_RDONLY | os.O_DIRECTORY)
                try:
                    os.fsync(fd)
                finally:
                    os.close(fd)
        self.check()

    def marker(self, expected, device, create=False):
        self.check(mounted=True)
        info = self.target.stat()
        require(os.major(info.st_dev) == device["major"] and
                os.minor(info.st_dev) == device["minor"], "MOUNT_TARGET_DEVICE_CHANGED")
        state = self.initialization.State(self.core, self.target / ".stablecoins-storage")
        if not state.present():
            require(create and not any(self.target.iterdir()), "VOLUME_MARKER_MISSING_OR_DATA_PRESENT")
            state.begin()
            state.save(expected)
        require(state.read() == expected, "VOLUME_MARKER_MISMATCH")


class Mount:
    def __init__(self, initialization, plan, core, format_state, mount_state, paths,
                 planner=None, run=None):
        self.initialization, self.plan, self.core = initialization, plan, core
        self.format_state, self.mount_state, self.paths = format_state, mount_state, paths
        self.planner = planner or plan.StoragePlan(core)
        self.run = run or core.command

    def format_record(self, instance, volume, confirmation):
        require(confirmation == self.initialization.CONFIRMATION, "EXACT_CONFIRMATION_REQUIRED")
        operation = self.initialization.Initialization(self.plan, self.core, self.format_state,
                                                       planner=self.planner, run=self.run)
        record = operation.record(instance, volume)
        require(record["status"] == "FORMAT_COMPLETE" and record["filesystemUUID"] == FILESYSTEM_UUID,
                "ACCEPTED_COMPLETE_FILESYSTEM_REQUIRED")
        return record

    def identity(self, record):
        return {"schemaVersion": 1, "classification": "PRIVATE_DEMO",
                "context": record["context"], "fingerprint": record["fingerprint"],
                "filesystemUUID": record["filesystemUUID"], "label": record["label"],
                "mountpoint": self.plan.MOUNTPOINT, "mountOptions": list(OPTIONS)}

    def observe(self, record, mounted):
        _, output = self.run(["/usr/bin/lsblk", "--json", "--bytes", "--output", self.plan.COLUMNS])
        snapshot = json.loads(output)
        rows = list(self.plan.flatten(snapshot.get("blockdevices")))
        disks = [r for r in rows if r.get("serial") == self.plan.serial(record["context"]["dataVolumeId"])]
        require(len(disks) == 1, "DATA_VOLUME_NOT_UNIQUE")
        disk = disks[0]
        require(not any(r is not disk and r.get("uuid") == FILESYSTEM_UUID for r in rows),
                "DUPLICATE_FILESYSTEM_UUID")
        device = self.planner.block_metadata(disk["path"])
        _, output = self.run(["/usr/bin/findmnt", "--json", "--list", "--kernel", "--output",
                              "TARGET,SOURCE,FSTYPE,OPTIONS,MAJ:MIN"])
        mounts = json.loads(output).get("filesystems")
        require(isinstance(mounts, list) and mounts, "INVALID_KERNEL_MOUNT_INVENTORY")
        major_minor = str(device["major"]) + ":" + str(device["minor"])
        relevant = []
        for item in mounts:
            target = item.get("target")
            require(isinstance(target, str), "INVALID_KERNEL_MOUNT_TARGET")
            if (target == self.plan.MOUNTPOINT or target.startswith(self.plan.MOUNTPOINT + "/")
                    or item.get("maj:min") == major_minor):
                relevant.append(item)
        if mounted:
            require(len(relevant) == 1, "UNEXPECTED_OR_DUPLICATE_MOUNTS")
            item = relevant[0]
            require(item["target"] == self.plan.MOUNTPOINT and item.get("fstype") == "xfs" and
                    item.get("maj:min") == major_minor, "MOUNTED_DEVICE_OR_TARGET_MISMATCH")
            flags = item.get("options", "").split(",")
            require(all(flag in flags for flag in ("rw",) + OPTIONS) and "ro" not in flags,
                    "REQUIRED_MOUNT_OPTIONS_MISSING")
            require(self.plan.mounts(disk) == [self.plan.MOUNTPOINT], "MOUNT_TOPOLOGY_MISMATCH")
            # The original observer retains all root/topology/FS/blkid checks.
            # Hide only this already-validated mount in its copied input.
            snapshot = copy.deepcopy(snapshot)
            for row in self.plan.flatten(snapshot["blockdevices"]):
                if row.get("serial") == self.plan.serial(record["context"]["dataVolumeId"]):
                    row["mountpoints"] = [None]
        else:
            require(not relevant, "FILESYSTEM_ALREADY_MOUNTED_OR_TARGET_OCCUPIED")
        def observed_command(args, allowed=(0,)):
            if args[0] == "/usr/bin/lsblk":
                return 0, json.dumps(snapshot)
            return self.run(args, allowed)
        operation = self.initialization.Initialization(self.plan, self.core, self.format_state,
                                                       planner=self.planner, run=observed_command)
        result = operation.observe(record)
        self.paths.check(mounted)
        return result

    def read_mount(self, identity):
        record = self.mount_state.read()
        require(record.get("identity") == identity and record.get("status") in
                ("MOUNT_INTENT", "MOUNT_COMPLETE"), "MOUNT_JOURNAL_IDENTITY_MISMATCH")
        return record

    def result(self, identity, status, executed=False):
        return {"status": status, "filesystemUUID": identity["filesystemUUID"],
                "dataVolumeId": identity["context"]["dataVolumeId"],
                "mountpoint": identity["mountpoint"], "mountOptions": identity["mountOptions"],
                "mountExecuted": executed, "formatExecuted": False,
                "automaticRemountConfigured": False, "dockerStarted": False, "mintEnabled": False}

    def plan_mount(self, instance, volume, confirmation):
        record = self.format_record(instance, volume, confirmation)
        require(not self.mount_state.present(), "EXISTING_MOUNT_INTENT_USE_VERIFY")
        self.observe(record, mounted=False)
        return self.result(self.identity(record), "CHAIN_MOUNT_PLAN")

    def mount(self, instance, volume, confirmation):
        record = self.format_record(instance, volume, confirmation)
        require(not self.mount_state.present(), "EXISTING_MOUNT_INTENT_USE_VERIFY")
        self.observe(record, mounted=False)
        identity = self.identity(record)
        intent = {"status": "MOUNT_INTENT", "identity": identity,
                  "intentAtUTC": self.initialization.utc()}
        self.mount_state.begin()
        self.mount_state.save(intent)
        require(self.read_mount(identity) == intent, "MOUNT_INTENT_READBACK_MISMATCH")
        self.paths.prepare()
        observed = self.observe(record, mounted=False)
        # Explicit device and target avoid fstab lookup; the device is reselected
        # by EBS serial and probed against the saved UUID immediately above.
        self.run(["/usr/bin/mount", "-t", "xfs", "-o", ",".join(OPTIONS),
                  observed["path"], self.plan.MOUNTPOINT])
        observed = self.observe(record, mounted=True)
        self.paths.marker(identity, observed["deviceIdentity"], create=True)
        self.mount_state.save({**intent, "status": "MOUNT_COMPLETE",
                               "completedAtUTC": self.initialization.utc()})
        return self.result(identity, "CHAIN_STORAGE_MOUNTED", executed=True)

    def verify(self, instance, volume, confirmation, complete=False):
        record = self.format_record(instance, volume, confirmation)
        identity = self.identity(record)
        saved = self.read_mount(identity)
        observed = self.observe(record, mounted=True)
        self.paths.marker(identity, observed["deviceIdentity"],
                          create=complete and saved["status"] == "MOUNT_INTENT")
        if complete and saved["status"] == "MOUNT_INTENT":
            self.mount_state.save({**saved, "status": "MOUNT_COMPLETE",
                                   "completedAtUTC": self.initialization.utc(),
                                   "completionMethod": "OBSERVE_EXISTING_MOUNT_ONLY"})
        else:
            require(saved["status"] == "MOUNT_COMPLETE", "MOUNT_INTENT_REQUIRES_EXPLICIT_COMPLETE")
        return self.result(identity, "CHAIN_STORAGE_MOUNT_VERIFIED")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("plan", "mount", "verify", "complete"))
    parser.add_argument("--instance", required=True)
    parser.add_argument("--volume", required=True)
    parser.add_argument("--confirm", required=True)
    args = parser.parse_args()
    require(sys.platform == "linux" and os.geteuid() == 0, "LINUX_ROOT_REQUIRED")
    initialization = load_initialization(Path(__file__).with_name("chain-storage-initialize.py"))
    plan = initialization.load_plan(Path(__file__).with_name("chain-storage-plan.py"))
    core = plan.load_toolchain(Path(__file__).with_name("host-toolchain.py"))
    with core.install_lock(core.STATE_DIR):
        operation = Mount(initialization, plan, core,
                          initialization.State(core, plan.STATE_DIR),
                          initialization.State(core, Path(plan.STATE_DIR) / "mount"),
                          Paths(plan, core, initialization))
        if args.mode == "plan":
            result = operation.plan_mount(args.instance, args.volume, args.confirm)
        elif args.mode == "mount":
            result = operation.mount(args.instance, args.volume, args.confirm)
        else:
            result = operation.verify(args.instance, args.volume, args.confirm, args.mode == "complete")
        print(json.dumps(result, indent=2))


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(json.dumps({"status": "CHAIN_STORAGE_MOUNT_STOPPED", "reason": str(error),
                          "instruction": "Preserve journals and report output; do not retry or format."}),
              file=sys.stderr)
        sys.exit(1)
