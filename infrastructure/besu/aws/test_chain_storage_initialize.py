"""Format-state machine tests use fake block devices and never call real mkfs."""
import ast
import copy
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from test_chain_storage_plan import FIXTURE, INSTANCE, VOLUME, m as plan

SCRIPT = Path(__file__).with_name("chain-storage-initialize.py")
spec = importlib.util.spec_from_file_location("storage_initialization", SCRIPT)
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
FS_UUID = "17a711c6-9af5-41bf-b99b-2a5bc43feec0"
CONTEXT = {"schemaVersion": 1, "classification": "PRIVATE_DEMO", "instanceId": INSTANCE,
           "dataVolumeId": VOLUME, "protectedRootVolumeId": plan.ROOT_VOLUME,
           "dataBytes": plan.DATA_BYTES, "plannedFilesystem": "xfs",
           "plannedMountpoint": plan.MOUNTPOINT,
           "plannedMountOptions": ["nodev", "nosuid", "noexec"],
           "toolchainFingerprint": "523eb5dbf1f2701515361c6a10adad280fe6b52a6e2d11b74a121a277e520fb0"}


class MemoryState:
    def __init__(self):
        self.value = None
        self.started = False
        self.saves = []
        self.fail_save = None

    def present(self):
        return self.started

    def begin(self):
        self.started = True

    def read(self):
        return copy.deepcopy(self.value)

    def save(self, value):
        if value["status"] == self.fail_save:
            raise RuntimeError("journal write failed")
        self.value = copy.deepcopy(value)
        self.saves.append(copy.deepcopy(value))


class InitializationTests(unittest.TestCase):
    def setUp(self):
        self.state = MemoryState()
        self.snapshot = copy.deepcopy(FIXTURE)
        self.commands = []
        self.formatter_version = "6.12.0-3.amzn2023.0.3.x86_64"
        self.formatter_owner = "xfsprogs"
        self.formatter_findings = ""
        self.probe = None
        self.signatures = ""
        self.fail_format = False
        self.format_observed_then_error = False
        self.core = SimpleNamespace(canonical=lambda v: json.dumps(v, sort_keys=True, separators=(",", ":")))
        self.fresh = {"context": copy.deepcopy(CONTEXT), "fingerprint": m.CONFIRMATION}
        self.host = {"fingerprint": CONTEXT["toolchainFingerprint"]}
        self.planner = SimpleNamespace(inspect=lambda *a: copy.deepcopy(self.fresh),
                                       accepted_host=lambda *a: self.host,
                                       block_metadata=self.metadata)
        self.operation = m.Initialization(plan, self.core, self.state, self.planner,
                                          self.run_command, lambda: FS_UUID)

    def metadata(self, path):
        return {"block": True, "uid": 0, "major": 259,
                "minor": 0 if path == "/dev/nvme0n1" else 4}

    def run_command(self, args, allowed=(0,)):
        self.commands.append(args)
        name = Path(args[0]).name
        if name == "rpm":
            if "-qf" in args:
                return 0, self.formatter_owner
            if "-V" in args:
                return 0, self.formatter_findings
            return 0, self.formatter_version
        if name == "lsblk":
            return 0, json.dumps(self.snapshot)
        if name == "wipefs":
            self.assertIn("--no-act", args)
            return 0, self.signatures
        if name == "blkid":
            return (2, "") if self.probe is None else (0, self.probe)
        if name == "mkfs.xfs":
            self.assertEqual(self.state.value["status"], "FORMAT_INTENT")
            self.assertEqual(self.state.value["filesystemUUID"], FS_UUID)
            self.assertNotIn("-f", args)
            if self.fail_format:
                raise RuntimeError("mkfs outcome unknown")
            self.formatted()
            if self.format_observed_then_error:
                raise RuntimeError("mkfs result lost")
            return 0, "fake formatter success"
        raise AssertionError("Unexpected command: " + repr(args))

    def formatted(self):
        self.snapshot["blockdevices"][1].update(fstype="xfs", uuid=FS_UUID)
        self.probe = "DEVNAME=/dev/nvme1n1\nUUID=" + FS_UUID + "\nTYPE=xfs\nLABEL=" + m.LABEL + "\nUSAGE=filesystem"

    def initialize(self, confirmation=m.CONFIRMATION):
        return self.operation.initialize(INSTANCE, VOLUME, confirmation)

    def verify(self, complete=False):
        return self.operation.verify(INSTANCE, VOLUME, m.CONFIRMATION, complete)

    def formats(self):
        return [c for c in self.commands if Path(c[0]).name == "mkfs.xfs"]

    def test_durable_uuid_intent_precedes_single_nonforcing_format(self):
        result = self.initialize()
        self.assertEqual(result["status"], "CHAIN_FILESYSTEM_INITIALIZED")
        self.assertEqual([r["status"] for r in self.state.saves], ["FORMAT_INTENT", "FORMAT_COMPLETE"])
        self.assertEqual(self.formats(), [["/usr/sbin/mkfs.xfs", "-m", "uuid=" + FS_UUID,
                                          "-L", "sc-besu-data", "/dev/nvme1n1"]])
        self.assertFalse(result["mounted"])
        self.assertFalse(result["dockerStarted"])
        self.assertFalse(result["mintEnabled"])
        self.assertLessEqual(len(m.LABEL), 12)

    def test_wrong_confirmation_has_no_writes_or_commands(self):
        with self.assertRaisesRegex(RuntimeError, "CONFIRMATION"):
            self.initialize("wrong")
        self.assertFalse(self.state.started)
        self.assertEqual(self.commands, [])

    def test_wrong_fresh_context_refused_before_intent(self):
        self.fresh["context"]["dataVolumeId"] = plan.ROOT_VOLUME
        with self.assertRaisesRegex(RuntimeError, "CONTEXT_CHANGED"):
            self.initialize()
        self.assertFalse(self.state.started)

    def test_formatter_package_version_owner_and_integrity_refused(self):
        for attribute in ("formatter_version", "formatter_owner", "formatter_findings"):
            with self.subTest(attribute=attribute):
                self.setUp()
                setattr(self, attribute, "unexpected")
                with self.assertRaisesRegex(RuntimeError, "XFS_"):
                    self.initialize()
                self.assertFalse(self.state.started)
                self.assertEqual(self.formats(), [])

    def test_intent_write_failure_never_formats(self):
        self.state.fail_save = "FORMAT_INTENT"
        with self.assertRaisesRegex(RuntimeError, "journal write"):
            self.initialize()
        self.assertEqual(self.formats(), [])

    def test_intent_readback_mismatch_never_formats(self):
        original = self.state.read
        self.state.read = lambda: {**original(), "label": "other"}
        with self.assertRaisesRegex(RuntimeError, "IDENTITY_MISMATCH"):
            self.initialize()
        self.assertEqual(self.formats(), [])

    def test_unknown_format_is_never_retried(self):
        self.fail_format = True
        with self.assertRaisesRegex(RuntimeError, "unknown"):
            self.initialize()
        self.assertEqual(self.state.value["status"], "FORMAT_INTENT")
        with self.assertRaisesRegex(RuntimeError, "USE_VERIFY"):
            self.initialize()
        with self.assertRaisesRegex(RuntimeError, "PROBE_MISMATCH"):
            self.verify(complete=True)
        self.assertEqual(len(self.formats()), 1)

    def test_lost_result_can_be_observed_and_completed_without_format(self):
        self.format_observed_then_error = True
        with self.assertRaisesRegex(RuntimeError, "result lost"):
            self.initialize()
        self.assertEqual(self.verify()["journalStatus"], "FORMAT_INTENT")
        self.assertEqual(len(self.state.saves), 1)
        result = self.verify(complete=True)
        self.assertEqual(result["journalStatus"], "FORMAT_COMPLETE")
        self.assertEqual(self.state.value["completionMethod"], "OBSERVE_EXISTING_UUID_ONLY")
        self.assertFalse(result["formatExecuted"])
        self.assertEqual(len(self.formats()), 1)

    def test_completion_write_failure_does_not_allow_second_format(self):
        self.state.fail_save = "FORMAT_COMPLETE"
        with self.assertRaisesRegex(RuntimeError, "journal write"):
            self.initialize()
        self.state.fail_save = None
        self.verify(complete=True)
        self.assertEqual(len(self.formats()), 1)

    def test_completed_replays_never_write_or_format(self):
        self.initialize()
        saved = copy.deepcopy(self.state.saves)
        self.verify()
        self.verify(complete=True)
        with self.assertRaisesRegex(RuntimeError, "USE_VERIFY"):
            self.initialize()
        self.assertEqual(self.state.saves, saved)
        self.assertEqual(len(self.formats()), 1)

    def test_disk_change_before_format_is_refused(self):
        for key, value in [("serial", "vol11111111111111111"), ("size", 1),
                           ("ro", True), ("fstype", "ext4"), ("mountpoints", ["/somewhere"]),
                           ("children", [{"path": "/dev/nvme1n1p1", "mountpoints": [None]}])]:
            with self.subTest(key=key):
                self.setUp()
                self.snapshot["blockdevices"][1][key] = value
                with self.assertRaises(RuntimeError):
                    self.initialize()
                self.assertEqual(self.formats(), [])

    def test_signatures_refused_before_format(self):
        self.signatures = "old RAID signature"
        with self.assertRaisesRegex(RuntimeError, "SIGNATURE"):
            self.initialize()
        self.assertEqual(self.formats(), [])

    def test_blkid_existing_metadata_refused_before_format(self):
        self.probe = "PTTYPE=gpt"
        with self.assertRaisesRegex(RuntimeError, "BLKID_SIGNATURE"):
            self.initialize()
        self.assertEqual(self.formats(), [])

    def test_root_alias_or_untrusted_block_device_refused(self):
        self.planner.block_metadata = lambda path: {"block": True, "uid": 0, "major": 259, "minor": 0}
        with self.assertRaisesRegex(RuntimeError, "ROOT_BLOCK"):
            self.initialize()
        self.assertEqual(self.formats(), [])

    def test_changed_toolchain_refused(self):
        self.host["fingerprint"] = "wrong"
        with self.assertRaisesRegex(RuntimeError, "TOOLCHAIN"):
            self.initialize()
        self.assertEqual(self.formats(), [])

    def test_stale_lsblk_fields_still_require_authoritative_blkid(self):
        self.initialize()
        self.snapshot["blockdevices"][1].update(fstype=None, uuid=None)
        self.verify()
        self.probe = "UUID=wrong\nTYPE=xfs\nLABEL=" + m.LABEL + "\nUSAGE=filesystem"
        with self.assertRaisesRegex(RuntimeError, "PROBE_MISMATCH"):
            self.verify()

    def test_other_label_type_uuid_or_duplicate_metadata_refused(self):
        self.initialize()
        good = self.probe
        for output in [good.replace(m.LABEL, "wrong"), good.replace("TYPE=xfs", "TYPE=ext4"),
                       good.replace(FS_UUID, "wrong"), good + "\nUUID=" + FS_UUID,
                       good + "\nPTTYPE=gpt", good + "\nmalformed"]:
            with self.subTest(output=output):
                self.probe = output
                with self.assertRaises(RuntimeError):
                    self.verify(complete=True)
        self.assertEqual(len(self.formats()), 1)

    def test_journal_host_volume_context_or_uuid_tamper_refused(self):
        self.initialize()
        saved = copy.deepcopy(self.state.value)
        for key, value in [("status", "UNKNOWN"), ("fingerprint", "wrong"),
                           ("label", "wrong"), ("filesystemUUID", "not-a-uuid")]:
            with self.subTest(key=key):
                self.state.value = {**saved, key: value}
                with self.assertRaises((RuntimeError, ValueError)):
                    self.verify()
        self.state.value = saved
        with self.assertRaisesRegex(RuntimeError, "HOST_OR_VOLUME"):
            self.operation.verify("i-11111111111111111", VOLUME, m.CONFIRMATION)

    def test_pinned_companion_and_python39_grammar(self):
        ast.parse(SCRIPT.read_text(), feature_version=(3, 9))
        data = Path(plan.__file__).read_bytes().replace(b"\r\n", b"\n")
        self.assertEqual(hashlib.sha256(data).hexdigest(), m.PLAN_SHA256)
        with tempfile.TemporaryDirectory() as directory:
            p = Path(directory) / "chain-storage-plan.py"
            p.write_bytes(data)
            self.assertEqual(m.load_plan(p).DATA_BYTES, plan.DATA_BYTES)
            p.write_bytes(data + b"\n")
            with self.assertRaisesRegex(RuntimeError, "DIGEST_MISMATCH"):
                m.load_plan(p)


@unittest.skipUnless(sys.platform == "linux" and getattr(os, "geteuid", lambda: -1)() == 0,
                     "Linux root durable state semantics")
class LinuxStorageStateTests(unittest.TestCase):
    def setUp(self):
        core_file = SCRIPT.with_name("host-toolchain.py")
        self.core = plan.load_toolchain(core_file)

    def test_private_state_atomic_write_pending_and_symlink_refusal(self):
        with tempfile.TemporaryDirectory(dir=Path.home()) as directory:
            parent = Path(directory)
            state = m.State(self.core, parent / "chain-storage")
            state.begin()
            self.assertEqual(state.directory.stat().st_mode & 0o777, 0o700)
            state.save({"status": "FORMAT_INTENT"})
            self.assertEqual(state.read()["status"], "FORMAT_INTENT")
            state.save({"status": "FORMAT_COMPLETE"})
            pending = state.directory / "operation.pending"
            pending.write_text("uncertain write")
            with self.assertRaisesRegex(RuntimeError, "PENDING_STORAGE"):
                state.read()
            with self.assertRaises(FileExistsError):
                state.save({"status": "RESET"})
            self.assertEqual(json.loads((state.directory / "operation.json").read_text())["status"],
                             "FORMAT_COMPLETE")
            link = parent / "link"
            link.symlink_to(state.directory)
            with self.assertRaises(RuntimeError):
                m.State(self.core, link).read()

    def test_untrusted_parent_and_existing_empty_state_refused(self):
        with tempfile.TemporaryDirectory(dir=Path.home()) as directory:
            parent = Path(directory)
            state = m.State(self.core, parent / "chain-storage")
            parent.chmod(0o777)
            with self.assertRaisesRegex(RuntimeError, "UNTRUSTED_STORAGE_STATE_PARENT"):
                state.begin()
            parent.chmod(0o700)
            state.begin()
            with self.assertRaisesRegex(RuntimeError, "USE_VERIFY"):
                state.begin()
            with self.assertRaises(FileNotFoundError):
                state.read()


if __name__ == "__main__":
    unittest.main()
