#!/usr/bin/env python3
"""Explicit one-time XFS creation; never mount, reset, force or start a daemon."""
import argparse
import copy
from datetime import datetime, timezone
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import sys
import stat
import uuid

PLAN_SHA256 = "b3c788df8a0f8b95b74f2cc52cc8e677e96d138ecebcf20063e08f3f95f3155f"
CONFIRMATION = "f03cc186ac49fe28cb4253f7062753e0541a7a91835dce82803c948e10151da3"
LABEL = "sc-besu-data"


def require(value, reason):
    if not value:
        raise RuntimeError(reason)


def load_plan(path):
    data = Path(path).read_bytes()
    require(hashlib.sha256(data).hexdigest() == PLAN_SHA256, "PREFLIGHT_SOURCE_DIGEST_MISMATCH")
    spec = importlib.util.spec_from_file_location("verified_storage_plan", path)
    module = importlib.util.module_from_spec(spec)
    exec(compile(data, str(path), "exec"), module.__dict__)
    return module


def utc():
    return datetime.now(timezone.utc).isoformat()


class State:
    def __init__(self, core, directory):
        self.core, self.directory = core, Path(directory)

    def present(self):
        return self.directory.exists() or self.directory.is_symlink()

    def begin(self):
        require(not self.present(), "EXISTING_STORAGE_INTENT_USE_VERIFY")
        for parent in reversed(self.directory.parents):
            info = parent.lstat()
            require(stat.S_ISDIR(info.st_mode) and info.st_uid == 0 and info.st_gid == 0 and
                    info.st_mode & 0o022 == 0, "UNTRUSTED_STORAGE_STATE_PARENT")
        self.directory.mkdir(mode=0o700)
        self.core.protected(self.directory, directory=True)
        fd = os.open(str(self.directory.parent), os.O_RDONLY | os.O_DIRECTORY)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)

    def read(self):
        self.core.protected(self.directory, directory=True)
        require(not (self.directory / "operation.pending").exists() and
                not (self.directory / "operation.pending").is_symlink(),
                "PENDING_STORAGE_JOURNAL_PRESERVE_AND_REPORT")
        path = self.directory / "operation.json"
        self.core.protected(path)
        return json.loads(path.read_text())

    def save(self, value):
        self.core.protected(self.directory, directory=True)
        # Reuse the accepted O_EXCL pending-file/fsync/atomic-replace journal writer.
        self.core.Bootstrap(state_dir=self.directory).save(value)


class Initialization:
    def __init__(self, plan, core, state, planner=None, run=None, new_uuid=None):
        self.plan, self.core, self.state = plan, core, state
        self.planner = planner or plan.StoragePlan(core)
        self.run = run or core.command
        self.new_uuid = new_uuid or (lambda: str(uuid.uuid4()))

    def confirm(self, confirmation):
        require(confirmation == CONFIRMATION, "EXACT_LIVE_PREFLIGHT_CONFIRMATION_REQUIRED")

    def record(self, instance, volume):
        record = self.state.read()
        require(record.get("schemaVersion") == 1 and record.get("status") in
                ("FORMAT_INTENT", "FORMAT_COMPLETE"), "INVALID_STORAGE_JOURNAL")
        context = record.get("context", {})
        require(context.get("instanceId") == instance and context.get("dataVolumeId") == volume,
                "STORAGE_HOST_OR_VOLUME_MISMATCH")
        fingerprint = hashlib.sha256(self.core.canonical(context).encode()).hexdigest()
        require(record.get("fingerprint") == fingerprint == CONFIRMATION,
                "STORAGE_CONTEXT_MISMATCH")
        require(record.get("label") == LABEL and
                str(uuid.UUID(record["filesystemUUID"])) == record["filesystemUUID"],
                "STORAGE_FILESYSTEM_IDENTITY_MISMATCH")
        return record

    def observe(self, record, blank=False):
        context = record["context"]
        host = self.planner.accepted_host(context["instanceId"], context["dataVolumeId"])
        require(host["fingerprint"] == context["toolchainFingerprint"], "TOOLCHAIN_IDENTITY_CHANGED")
        _, output = self.run(["/usr/bin/lsblk", "--json", "--bytes", "--output", self.plan.COLUMNS])
        snapshot = json.loads(output)
        rows = list(self.plan.flatten(snapshot.get("blockdevices")))
        candidates = [r for r in rows if r.get("serial") == self.plan.serial(context["dataVolumeId"])]
        require(len(candidates) == 1, "DATA_VOLUME_NOT_UNIQUE")
        disk = candidates[0]
        if not blank:
            require(disk.get("fstype") in (None, "xfs") and
                    disk.get("uuid") in (None, record["filesystemUUID"]),
                    "FILESYSTEM_OUTCOME_UNCONFIRMED_DO_NOT_FORMAT_AGAIN")
        # Keep all topology/root/mount/size checks; only the expected existing FS
        # fields are cleared in a copied inventory for the fresh-disk selector.
        checked = copy.deepcopy(snapshot)
        if not blank:
            for row in self.plan.flatten(checked["blockdevices"]):
                if row.get("serial") == self.plan.serial(context["dataVolumeId"]):
                    row["fstype"], row["uuid"] = None, None
        selected, root = self.plan.select_fresh_disk(checked, context["dataVolumeId"])
        data_info = self.planner.block_metadata(selected["path"])
        root_info = self.planner.block_metadata(root["path"])
        require(all(info["block"] is True and info["uid"] == 0 for info in (data_info, root_info)) and
                (data_info["major"], data_info["minor"]) != (root_info["major"], root_info["minor"]),
                "UNTRUSTED_OR_ROOT_BLOCK_DEVICE")
        code, output = self.run(["/usr/sbin/blkid", "-p", "-o", "export", selected["path"]], (0, 2))
        if blank:
            require(code == 2 and not output, "EXISTING_BLKID_SIGNATURE_REFUSED")
            _, signatures = self.run(["/usr/sbin/wipefs", "--no-act", selected["path"]])
            require(not signatures, "EXISTING_DISK_SIGNATURES_REFUSED")
        else:
            values = {}
            for line in output.splitlines():
                key, separator, value = line.partition("=")
                require(separator and key not in values, "INVALID_BLKID_OUTPUT")
                values[key] = value
            require(code == 0 and values.get("TYPE") == "xfs" and
                    values.get("UUID") == record["filesystemUUID"] and
                    values.get("LABEL") == LABEL and values.get("USAGE") == "filesystem" and
                    not any(k.startswith(("PT", "PART_")) for k in values), "FILESYSTEM_PROBE_MISMATCH")
        return {"path": selected["path"], "deviceIdentity": data_info}

    def result(self, record, observed, formatted=False):
        return {"status": "CHAIN_FILESYSTEM_INITIALIZED" if formatted else "CHAIN_FILESYSTEM_VERIFIED",
                "journalStatus": record["status"], "fingerprint": record["fingerprint"],
                "filesystemUUID": record["filesystemUUID"], "filesystem": "xfs",
                "dataVolumeId": record["context"]["dataVolumeId"], "device": observed,
                "formatExecuted": formatted, "mounted": False, "dockerStarted": False,
                "mintEnabled": False}

    def verify_formatter(self):
        _, version = self.run(["/usr/bin/rpm", "-q", "--qf", "%{VERSION}-%{RELEASE}.%{ARCH}", "xfsprogs"])
        require(version == "6.12.0-3.amzn2023.0.3.x86_64", "XFS_PACKAGE_VERSION_MISMATCH")
        _, owner = self.run(["/usr/bin/rpm", "-qf", "--qf", "%{NAME}", "/usr/sbin/mkfs.xfs"])
        require(owner == "xfsprogs", "XFS_FORMATTER_OWNER_MISMATCH")
        _, findings = self.run(["/usr/bin/rpm", "-V", "xfsprogs"])
        require(not findings, "XFS_PACKAGE_INTEGRITY_FINDINGS: " + findings)

    def initialize(self, instance, volume, confirmation):
        self.confirm(confirmation)
        require(not self.state.present(), "EXISTING_STORAGE_INTENT_USE_VERIFY")
        fresh = self.planner.inspect(instance, volume)
        require(fresh["fingerprint"] == CONFIRMATION and
                hashlib.sha256(self.core.canonical(fresh["context"]).encode()).hexdigest() == CONFIRMATION,
                "LIVE_PREFLIGHT_CONTEXT_CHANGED")
        self.verify_formatter()
        record = {"schemaVersion": 1, "status": "FORMAT_INTENT", "context": fresh["context"],
                  "fingerprint": CONFIRMATION, "filesystemUUID": self.new_uuid(), "label": LABEL,
                  "intentAtUTC": utc()}
        require(str(uuid.UUID(record["filesystemUUID"])) == record["filesystemUUID"], "INVALID_NEW_UUID")
        self.state.begin()
        self.state.save(record)
        # Only a durable, readable matching intent may precede the single mkfs.
        require(self.record(instance, volume) == record, "DURABLE_INTENT_READBACK_MISMATCH")
        observed = self.observe(record, blank=True)
        self.run(["/usr/sbin/mkfs.xfs", "-m", "uuid=" + record["filesystemUUID"],
                  "-L", LABEL, observed["path"]])
        observed = self.observe(record)
        record = {**record, "status": "FORMAT_COMPLETE", "completedAtUTC": utc(),
                  "completionMethod": "INITIALIZE_AND_OBSERVE"}
        self.state.save(record)
        return self.result(record, observed, formatted=True)

    def verify(self, instance, volume, confirmation, complete=False):
        self.confirm(confirmation)
        record = self.record(instance, volume)
        observed = self.observe(record)
        if complete and record["status"] == "FORMAT_INTENT":
            record = {**record, "status": "FORMAT_COMPLETE", "completedAtUTC": utc(),
                      "completionMethod": "OBSERVE_EXISTING_UUID_ONLY"}
            self.state.save(record)
        return self.result(record, observed)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("initialize", "verify", "complete"))
    parser.add_argument("--instance", required=True)
    parser.add_argument("--volume", required=True)
    parser.add_argument("--confirm", required=True)
    args = parser.parse_args()
    require(sys.platform == "linux" and os.geteuid() == 0, "LINUX_ROOT_REQUIRED")
    plan = load_plan(Path(__file__).with_name("chain-storage-plan.py"))
    core = plan.load_toolchain(Path(__file__).with_name("host-toolchain.py"))
    # Share the accepted exclusive host-tool lock; no concurrent installer/init.
    with core.install_lock(core.STATE_DIR):
        operation = Initialization(plan, core, State(core, plan.STATE_DIR))
        result = (operation.initialize(args.instance, args.volume, args.confirm) if args.mode == "initialize"
                  else operation.verify(args.instance, args.volume, args.confirm, args.mode == "complete"))
        print(json.dumps(result, indent=2))


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(json.dumps({"status": "CHAIN_FILESYSTEM_STOPPED", "reason": str(error),
                          "instruction": "Preserve state and report output; never retry an uncertain format."}),
              file=sys.stderr)
        sys.exit(1)
