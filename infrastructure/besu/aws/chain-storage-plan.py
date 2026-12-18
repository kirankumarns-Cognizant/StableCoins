#!/usr/bin/env python3
"""Read-only fresh-volume plan for ADR-020. No formatting/mounting capability."""
import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import stat
import sys

TOOLCHAIN_SHA256 = "20dfbdbd7f64823396d3da78ae774c7ff24b9bf8dc510860f8fe3051526961dc"
ROOT_VOLUME = "vol-0729bdc484e474c9e"
DATA_BYTES = 107374182400
MOUNTPOINT = "/srv/stablecoins/besu"
STATE_DIR = "/var/lib/stablecoins/chain-storage"
COLUMNS = "PATH,NAME,PKNAME,SERIAL,SIZE,TYPE,RO,FSTYPE,UUID,MOUNTPOINTS"


class Refusal(RuntimeError):
    pass


def require(value, reason):
    if not value:
        raise Refusal(reason)


def load_toolchain(path):
    data = Path(path).read_bytes()
    require(hashlib.sha256(data).hexdigest() == TOOLCHAIN_SHA256, "TOOLCHAIN_HELPER_DIGEST_MISMATCH")
    spec = importlib.util.spec_from_file_location("verified_toolchain", path)
    module = importlib.util.module_from_spec(spec)
    # Execute the verified bytes directly; never read/write a cached bytecode file.
    exec(compile(data, str(path), "exec"), module.__dict__)
    return module


def flatten(rows):
    require(isinstance(rows, list), "INVALID_BLOCK_DEVICE_LIST")
    for row in rows:
        require(isinstance(row, dict), "INVALID_BLOCK_DEVICE_ROW")
        yield row
        yield from flatten(row.get("children", []))


def serial(volume):
    require(re.fullmatch(r"vol-[0-9a-f]{17}", volume) is not None, "INVALID_VOLUME_ID")
    return volume.replace("-", "")


def mounts(row):
    values = row.get("mountpoints")
    require(isinstance(values, list) and
            all(v is None or isinstance(v, str) for v in values), "INVALID_MOUNTPOINT_METADATA")
    return [v for v in values if v]


def select_fresh_disk(snapshot, volume):
    require(isinstance(snapshot, dict), "INVALID_BLOCK_DEVICE_SNAPSHOT")
    roots = snapshot.get("blockdevices")
    rows = list(flatten(roots))
    paths = [row.get("path") for row in rows]
    require(all(isinstance(p, str) for p in paths) and len(paths) == len(set(paths)),
            "DUPLICATE_OR_INVALID_DEVICE_PATHS")
    root_disks = [row for row in roots if any("/" in mounts(child) for child in flatten([row]))]
    require(len(root_disks) == 1 and root_disks[0].get("serial") == serial(ROOT_VOLUME)
            and root_disks[0].get("type") == "disk", "PROTECTED_ROOT_IDENTITY_MISMATCH")
    candidates = [row for row in rows if row.get("serial") == serial(volume)]
    require(len(candidates) == 1, "DATA_VOLUME_NOT_UNIQUE")
    disk = candidates[0]
    require(any(row is disk for row in roots) and disk is not root_disks[0], "ROOT_OR_CHILD_DEVICE_REFUSED")
    require(disk.get("type") == "disk" and disk.get("pkname") is None,
            "WHOLE_DISK_REQUIRED")
    require(re.fullmatch(r"/dev/nvme[0-9]+n[0-9]+", disk["path"]) is not None,
            "UNEXPECTED_DEVICE_PATH")
    require(type(disk.get("size")) is int and disk["size"] == DATA_BYTES, "DATA_VOLUME_SIZE_MISMATCH")
    require(disk.get("ro") is False, "READ_ONLY_OR_UNKNOWN_DEVICE")
    require(not disk.get("children"), "EXISTING_PARTITIONS_REFUSED")
    require(disk.get("fstype") is None and disk.get("uuid") is None,
            "EXISTING_FILESYSTEM_REFUSED")
    require(not mounts(disk), "MOUNTED_DATA_DEVICE_REFUSED")
    for row in rows:
        for mounted in mounts(row):
            require(mounted != MOUNTPOINT and not mounted.startswith(MOUNTPOINT + "/"),
                    "STORAGE_MOUNTPOINT_OCCUPIED")
    return disk, root_disks[0]


def device_metadata(path):
    info = Path(path).lstat()
    return {"block": stat.S_ISBLK(info.st_mode), "uid": info.st_uid,
            "major": os.major(info.st_rdev), "minor": os.minor(info.st_rdev)}


def path_metadata(path):
    try:
        info = Path(path).lstat()
    except FileNotFoundError:
        return None
    directory = stat.S_ISDIR(info.st_mode)
    return {"directory": directory, "uid": info.st_uid, "gid": info.st_gid,
            "mode": stat.S_IMODE(info.st_mode),
            "empty": not any(Path(path).iterdir()) if directory else False}


class StoragePlan:
    def __init__(self, core, run=None, host_guard=None, block_metadata=device_metadata,
                 file_metadata=path_metadata):
        self.core = core
        self.run = run or core.command
        self.host_guard = host_guard or self.accepted_host
        self.block_metadata = block_metadata
        self.file_metadata = file_metadata

    def accepted_host(self, instance, volume):
        bootstrap = self.core.Bootstrap()
        plan = bootstrap.inspect(instance, volume)
        require(plan["journal"] is not None and plan["journal"].get("status") == "COMPLETE",
                "ACCEPTED_TOOLCHAIN_REQUIRED")
        require(plan["journal"].get("context") == plan["context"], "TOOLCHAIN_CONTEXT_MISMATCH")
        plan["currentVerification"] = bootstrap.verify()
        return plan

    def inspect(self, instance, volume):
        host = self.host_guard(instance, volume)
        require((host.get("journal") or {}).get("status") == "COMPLETE", "ACCEPTED_TOOLCHAIN_REQUIRED")
        require(host["context"].get("instanceId") == instance and
                host["context"].get("dataVolumeId") == volume, "HOST_CONTEXT_MISMATCH")
        _, output = self.run(["/usr/bin/lsblk", "--json", "--bytes", "--output", COLUMNS])
        disk, root = select_fresh_disk(json.loads(output), volume)
        data_device = self.block_metadata(disk["path"])
        root_device = self.block_metadata(root["path"])
        for info in (data_device, root_device):
            require(info["block"] is True and info["uid"] == 0, "UNTRUSTED_BLOCK_DEVICE")
        require((data_device["major"], data_device["minor"]) !=
                (root_device["major"], root_device["minor"]), "ROOT_DEVICE_ALIAS_REFUSED")
        require(self.file_metadata(STATE_DIR) is None, "EXISTING_STORAGE_SETUP_REFUSED")
        for path in ("/", "/srv", "/srv/stablecoins", MOUNTPOINT):
            info = self.file_metadata(path)
            if info is not None:
                require(info["directory"] and info["uid"] == 0 and info["gid"] == 0 and
                        info["mode"] & 0o022 == 0, "UNTRUSTED_STORAGE_PATH: " + path)
                if path == MOUNTPOINT:
                    require(info["empty"], "NONEMPTY_STORAGE_PATH_REFUSED")
        _, signatures = self.run(["/usr/sbin/wipefs", "--no-act", disk["path"]])
        require(not signatures, "EXISTING_DISK_SIGNATURES_REFUSED: " + signatures)
        _, tools = self.run(["/usr/bin/rpm", "-q", "--qf", "%{NAME} %{VERSION}-%{RELEASE}.%{ARCH}\n",
                              "util-linux", "xfsprogs"])
        context = {"schemaVersion": 1, "classification": "PRIVATE_DEMO",
                   "instanceId": instance, "dataVolumeId": volume,
                   "protectedRootVolumeId": ROOT_VOLUME, "dataBytes": DATA_BYTES,
                   "plannedFilesystem": "xfs", "plannedMountpoint": MOUNTPOINT,
                   "plannedMountOptions": ["nodev", "nosuid", "noexec"],
                   "toolchainFingerprint": host["fingerprint"]}
        fingerprint = hashlib.sha256(self.core.canonical(context).encode()).hexdigest()
        return {"status": "CHAIN_STORAGE_PREFLIGHT_PASSED", "readOnly": True,
                "context": context, "fingerprint": fingerprint,
                "currentDevice": disk, "protectedRootDevice": root["path"],
                "deviceIdentity": data_device, "diskToolPackages": tools,
                "recognizedSignatures": [], "initializationImplemented": False,
                "dataVolumeModified": False, "dockerStarted": False, "mintEnabled": False}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--instance", required=True)
    parser.add_argument("--volume", required=True)
    args = parser.parse_args()
    require(sys.platform == "linux" and os.geteuid() == 0, "LINUX_ROOT_REQUIRED")
    core = load_toolchain(Path(__file__).with_name("host-toolchain.py"))
    print(json.dumps(StoragePlan(core).inspect(args.instance, args.volume), indent=2))


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(json.dumps({"status": "CHAIN_STORAGE_PREFLIGHT_STOPPED", "reason": str(error),
                          "dataVolumeModified": False}), file=sys.stderr)
        sys.exit(1)
