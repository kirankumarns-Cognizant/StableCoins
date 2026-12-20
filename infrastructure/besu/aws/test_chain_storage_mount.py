"""Mount guard tests never mount, format or contact AWS."""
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
from test_chain_storage_initialize import CONTEXT, MemoryState, m as initialization

SCRIPT = Path(__file__).with_name("chain-storage-mount.py")
spec = importlib.util.spec_from_file_location("storage_mount", SCRIPT)
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
# Exact non-secret initialization record supplied by the owner on 20 December.
FORMAT_RECORD = json.loads('{"completedAtUTC":"2026-12-20T03:28:00.537232+00:00","completionMethod":"INITIALIZE_AND_OBSERVE","context":{"classification":"PRIVATE_DEMO","dataBytes":107374182400,"dataVolumeId":"vol-008eb90fe37e59666","instanceId":"i-0edc4eea9a8efa5ee","plannedFilesystem":"xfs","plannedMountOptions":["nodev","nosuid","noexec"],"plannedMountpoint":"/srv/stablecoins/besu","protectedRootVolumeId":"vol-0729bdc484e474c9e","schemaVersion":1,"toolchainFingerprint":"523eb5dbf1f2701515361c6a10adad280fe6b52a6e2d11b74a121a277e520fb0"},"filesystemUUID":"99be4cee-b185-4471-a76c-fc5533b5c97d","fingerprint":"f03cc186ac49fe28cb4253f7062753e0541a7a91835dce82803c948e10151da3","intentAtUTC":"2026-12-20T03:27:59.280581+00:00","label":"sc-besu-data","schemaVersion":1,"status":"FORMAT_COMPLETE"}')


class FakePaths:
    def __init__(self):
        self.marker_value = None
        self.prepared = False
        self.refuse = False
        self.marker_creates = 0

    def check(self, mounted=False):
        if self.refuse:
            raise RuntimeError("UNTRUSTED_MOUNT_PATH")

    def prepare(self):
        self.check()
        self.prepared = True

    def marker(self, expected, device, create=False):
        if self.marker_value is None and create:
            self.marker_value = copy.deepcopy(expected)
            self.marker_creates += 1
        if self.marker_value != expected:
            raise RuntimeError("VOLUME_MARKER_MISMATCH")


class MountTests(unittest.TestCase):
    def setUp(self):
        self.snapshot = copy.deepcopy(FIXTURE)
        self.data().update(fstype="xfs", uuid=m.FILESYSTEM_UUID)
        self.format_state = MemoryState()
        self.format_state.started = True
        self.format_state.value = copy.deepcopy(FORMAT_RECORD)
        self.mount_state = MemoryState()
        self.paths = FakePaths()
        self.commands = []
        self.mounts = [{"target": "/", "source": "/dev/nvme0n1p1", "fstype": "xfs",
                        "options": "rw,relatime", "maj:min": "259:1"}]
        self.host = {"fingerprint": CONTEXT["toolchainFingerprint"]}
        self.probe = "UUID=" + m.FILESYSTEM_UUID + "\nTYPE=xfs\nLABEL=sc-besu-data\nUSAGE=filesystem"
        self.core = SimpleNamespace(canonical=lambda v: json.dumps(v, sort_keys=True, separators=(",", ":")))
        self.planner = SimpleNamespace(accepted_host=lambda *args: self.host,
                                       block_metadata=self.metadata)
        self.operation = m.Mount(initialization, plan, self.core, self.format_state,
                                 self.mount_state, self.paths, self.planner, self.run_command)
        self.lose_mount_result = False
        self.fail_mount = False

    def data(self):
        return self.snapshot["blockdevices"][1]

    def metadata(self, path):
        return {"block": True, "uid": 0, "major": 259,
                "minor": 0 if path == "/dev/nvme0n1" else 4}

    def mounted(self):
        self.data()["mountpoints"] = [plan.MOUNTPOINT]
        self.mounts.append({"target": plan.MOUNTPOINT, "source": self.data()["path"],
                            "fstype": "xfs", "options": "rw,nodev,nosuid,noexec,relatime",
                            "maj:min": "259:4"})

    def run_command(self, args, allowed=(0,)):
        self.commands.append(args)
        name = Path(args[0]).name
        if name == "lsblk":
            return 0, json.dumps(self.snapshot)
        if name == "findmnt":
            self.assertIn("--kernel", args)
            return 0, json.dumps({"filesystems": self.mounts})
        if name == "blkid":
            return 0, self.probe
        if name == "mount":
            self.assertEqual(self.mount_state.value["status"], "MOUNT_INTENT")
            self.assertTrue(self.paths.prepared)
            if self.fail_mount:
                raise RuntimeError("mount outcome unknown")
            self.mounted()
            if self.lose_mount_result:
                raise RuntimeError("mount result lost")
            return 0, ""
        raise AssertionError("Forbidden command: " + repr(args))

    def mount(self, confirmation=initialization.CONFIRMATION):
        return self.operation.mount(INSTANCE, VOLUME, confirmation)

    def verify(self, complete=False):
        return self.operation.verify(INSTANCE, VOLUME, initialization.CONFIRMATION, complete)

    def mutations(self):
        return [c for c in self.commands if Path(c[0]).name == "mount"]

    def test_actual_format_fixture_binds_expected_identity(self):
        self.assertEqual(FORMAT_RECORD["context"], CONTEXT)
        self.assertEqual(FORMAT_RECORD["filesystemUUID"], m.FILESYSTEM_UUID)
        self.assertEqual(hashlib.sha256(self.core.canonical(CONTEXT).encode()).hexdigest(),
                         initialization.CONFIRMATION)

    def test_plan_is_read_only_and_mount_has_durable_intent_then_marker(self):
        result = self.operation.plan_mount(INSTANCE, VOLUME, initialization.CONFIRMATION)
        self.assertEqual(result["status"], "CHAIN_MOUNT_PLAN")
        self.assertFalse(self.mount_state.started)
        self.assertEqual(self.mutations(), [])
        result = self.mount()
        self.assertEqual(result["status"], "CHAIN_STORAGE_MOUNTED")
        self.assertEqual([v["status"] for v in self.mount_state.saves], ["MOUNT_INTENT", "MOUNT_COMPLETE"])
        self.assertEqual(self.mutations(), [["/usr/bin/mount", "-t", "xfs", "-o", "nodev,nosuid,noexec",
                                            "/dev/nvme1n1", plan.MOUNTPOINT]])
        self.assertEqual(self.paths.marker_creates, 1)
        self.assertFalse(result["formatExecuted"])
        self.assertFalse(result["automaticRemountConfigured"])
        self.assertFalse(result["dockerStarted"])
        self.assertFalse(result["mintEnabled"])

    def test_completed_verification_never_remounts_or_rewrites(self):
        self.mount()
        saved = copy.deepcopy(self.mount_state.saves)
        self.verify()
        self.verify(complete=True)
        with self.assertRaisesRegex(RuntimeError, "USE_VERIFY"):
            self.mount()
        self.assertEqual(self.mount_state.saves, saved)
        self.assertEqual(len(self.mutations()), 1)
        self.assertEqual(self.paths.marker_creates, 1)

    def test_wrong_confirmation_has_no_side_effect(self):
        with self.assertRaisesRegex(RuntimeError, "CONFIRMATION"):
            self.mount("wrong")
        self.assertFalse(self.mount_state.started)
        self.assertEqual(self.commands, [])

    def test_foreign_uuid_or_incomplete_format_refused(self):
        for key, value in [("status", "FORMAT_INTENT"), ("filesystemUUID", "11111111-1111-4111-8111-111111111111")]:
            with self.subTest(key=key):
                self.setUp()
                self.format_state.value[key] = value
                with self.assertRaisesRegex(RuntimeError, "ACCEPTED_COMPLETE"):
                    self.mount()
                self.assertFalse(self.mount_state.started)

    def test_root_wrong_size_readonly_or_partition_refused(self):
        for key, value in [("serial", "vol0729bdc484e474c9e"), ("size", 1), ("ro", True),
                           ("children", [{"path": "/dev/nvme1n1p1", "mountpoints": [None]}])]:
            with self.subTest(key=key):
                self.setUp()
                self.data()[key] = value
                with self.assertRaises(RuntimeError):
                    self.mount()
                self.assertEqual(self.mutations(), [])

    def test_duplicate_uuid_on_other_device_refused(self):
        self.snapshot["blockdevices"][0]["children"][0]["uuid"] = m.FILESYSTEM_UUID
        with self.assertRaisesRegex(RuntimeError, "DUPLICATE_FILESYSTEM_UUID"):
            self.mount()
        self.assertFalse(self.mount_state.started)

    def test_existing_mount_elsewhere_or_occupied_target_refused(self):
        for row in [{"target": "/other", "maj:min": "259:4"},
                    {"target": plan.MOUNTPOINT, "maj:min": "259:1"},
                    {"target": plan.MOUNTPOINT + "/child", "maj:min": "259:1"}]:
            with self.subTest(row=row):
                self.setUp()
                self.mounts.append(row)
                with self.assertRaisesRegex(RuntimeError, "ALREADY_MOUNTED_OR_TARGET_OCCUPIED"):
                    self.mount()
                self.assertEqual(self.mutations(), [])

    def test_unsafe_path_or_blkid_mismatch_refused_before_intent(self):
        self.paths.refuse = True
        with self.assertRaisesRegex(RuntimeError, "UNTRUSTED_MOUNT_PATH"):
            self.mount()
        self.paths.refuse = False
        self.probe = self.probe.replace("TYPE=xfs", "TYPE=ext4")
        with self.assertRaisesRegex(RuntimeError, "PROBE_MISMATCH"):
            self.mount()
        self.assertFalse(self.mount_state.started)

    def test_intent_write_failure_never_mounts(self):
        self.mount_state.fail_save = "MOUNT_INTENT"
        with self.assertRaisesRegex(RuntimeError, "journal write"):
            self.mount()
        self.assertEqual(self.mutations(), [])

    def test_unknown_mount_is_never_automatically_repeated(self):
        self.fail_mount = True
        with self.assertRaisesRegex(RuntimeError, "unknown"):
            self.mount()
        with self.assertRaisesRegex(RuntimeError, "USE_VERIFY"):
            self.mount()
        with self.assertRaises(RuntimeError):
            self.verify(complete=True)
        self.assertEqual(len(self.mutations()), 1)
        self.assertEqual(self.mount_state.value["status"], "MOUNT_INTENT")

    def test_lost_result_recovery_only_observes_and_creates_marker_once(self):
        self.lose_mount_result = True
        with self.assertRaisesRegex(RuntimeError, "result lost"):
            self.mount()
        with self.assertRaisesRegex(RuntimeError, "MARKER_MISMATCH"):
            self.verify()
        self.verify(complete=True)
        self.verify(complete=True)
        self.assertEqual(len(self.mutations()), 1)
        self.assertEqual(self.mount_state.value["completionMethod"], "OBSERVE_EXISTING_MOUNT_ONLY")
        self.assertEqual(self.paths.marker_creates, 1)

    def test_completion_write_failure_keeps_observed_marker_and_avoids_remount(self):
        self.mount_state.fail_save = "MOUNT_COMPLETE"
        with self.assertRaisesRegex(RuntimeError, "journal write"):
            self.mount()
        self.mount_state.fail_save = None
        self.verify(complete=True)
        self.assertEqual(len(self.mutations()), 1)
        self.assertEqual(self.paths.marker_creates, 1)

    def test_mount_option_source_topology_and_extra_mount_drift_refused(self):
        for change in ("missing_options", "wrong_device", "wrong_type", "extra_mount", "wrong_target", "topology"):
            with self.subTest(change=change):
                self.setUp()
                self.mount()
                row = self.mounts[-1]
                if change == "missing_options":row["options"] = "rw,nodev,nosuid"
                if change == "wrong_device":row["maj:min"] = "259:1"
                if change == "wrong_type":row["fstype"] = "ext4"
                if change == "extra_mount":self.mounts.append(dict(row))
                if change == "wrong_target":row["target"] = "/elsewhere"
                if change == "topology":self.data()["mountpoints"] = [plan.MOUNTPOINT, "/elsewhere"]
                with self.assertRaises(RuntimeError):self.verify()
                self.assertEqual(len(self.mutations()), 1)

    def test_marker_or_mount_journal_drift_refused(self):
        self.mount()
        original = copy.deepcopy(self.paths.marker_value)
        self.paths.marker_value["filesystemUUID"] = "wrong"
        with self.assertRaisesRegex(RuntimeError, "MARKER_MISMATCH"):
            self.verify(complete=True)
        self.paths.marker_value = original
        self.mount_state.value["identity"]["mountpoint"] = "/wrong"
        with self.assertRaisesRegex(RuntimeError, "JOURNAL_IDENTITY"):
            self.verify()

    def test_device_renumbering_uses_volume_serial(self):
        self.data()["path"] = "/dev/nvme2n1"
        self.mount()
        self.assertEqual(self.mutations()[0][-2], "/dev/nvme2n1")
        self.verify()

    def test_pinned_initialization_and_python39_syntax(self):
        ast.parse(SCRIPT.read_text(), feature_version=(3, 9))
        data = Path(initialization.__file__).read_bytes().replace(b"\r\n", b"\n")
        self.assertEqual(hashlib.sha256(data).hexdigest(), m.INITIALIZATION_SHA256)
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "chain-storage-initialize.py"
            path.write_bytes(data)
            self.assertEqual(m.load_initialization(path).CONFIRMATION, initialization.CONFIRMATION)
            path.write_bytes(data + b"\n")
            with self.assertRaisesRegex(RuntimeError, "DIGEST_MISMATCH"):
                m.load_initialization(path)


class PathPolicyTests(unittest.TestCase):
    def setUp(self):
        self.metadata = {"/": {"directory": True, "uid": 0, "gid": 0, "mode": 0o555, "empty": False},
                         "/srv": {"directory": True, "uid": 0, "gid": 0, "mode": 0o755, "empty": True}}
        self.fake = SimpleNamespace(MOUNTPOINT=plan.MOUNTPOINT,
                                     path_metadata=lambda path: self.metadata.get(path))
        self.paths = m.Paths(self.fake, None, None)

    def test_fresh_missing_mount_paths_are_allowed_without_writes(self):
        self.paths.check()

    def test_link_owner_writable_parent_and_nonempty_target_refused(self):
        for path in ("/srv", "/srv/stablecoins", plan.MOUNTPOINT):
            for key, value in (("directory", False), ("uid", 1), ("gid", 1), ("mode", 0o777)):
                with self.subTest(path=path, key=key):
                    self.setUp()
                    self.metadata[path] = {"directory": True, "uid": 0, "gid": 0, "mode": 0o700, "empty": True}
                    self.metadata[path][key] = value
                    with self.assertRaises(RuntimeError):self.paths.check()
        self.metadata = {"/srv/stablecoins": {"directory": True, "uid": 0, "gid": 0, "mode": 0o755, "empty": True}}
        with self.assertRaisesRegex(RuntimeError, "PRIVATE_MOUNT_PARENT"):
            self.paths.check()
        self.setUp()
        self.metadata[plan.MOUNTPOINT] = {"directory": True, "uid": 0, "gid": 0, "mode": 0o700, "empty": False}
        with self.assertRaisesRegex(RuntimeError, "NONEMPTY"):
            self.paths.check()


@unittest.skipUnless(sys.platform == "linux" and getattr(os, "geteuid", lambda: -1)() == 0,
                     "Linux root durable marker semantics")
class LinuxMarkerTests(unittest.TestCase):
    def test_marker_durability_replay_and_mismatched_device(self):
        core = plan.load_toolchain(SCRIPT.with_name("host-toolchain.py"))
        with tempfile.TemporaryDirectory(dir=Path.home()) as directory:
            parent = Path(directory)
            target = parent / "volume"
            paths = m.Paths(plan, core, initialization)
            paths.target = target
            paths.prepare()
            self.assertEqual(target.stat().st_mode & 0o777, 0o700)
            device = {"major": os.major(target.stat().st_dev), "minor": os.minor(target.stat().st_dev)}
            expected = {"schemaVersion": 1, "filesystemUUID": m.FILESYSTEM_UUID}
            paths.marker(expected, device, create=True)
            saved = target / ".stablecoins-storage" / "operation.json"
            before = saved.read_bytes()
            paths.marker(expected, device, create=True)
            self.assertEqual(saved.read_bytes(), before)
            self.assertEqual(saved.stat().st_mode & 0o777, 0o600)
            with self.assertRaisesRegex(RuntimeError, "DEVICE_CHANGED"):
                paths.marker(expected, {"major": device["major"], "minor": device["minor"] + 1})
            with self.assertRaisesRegex(RuntimeError, "MARKER_MISMATCH"):
                paths.marker({"schemaVersion": 2}, device)

    def test_marker_refuses_to_claim_existing_data_without_identity(self):
        core = plan.load_toolchain(SCRIPT.with_name("host-toolchain.py"))
        with tempfile.TemporaryDirectory(dir=Path.home()) as directory:
            target = Path(directory)
            (target / "existing-data").write_text("preserve")
            paths = m.Paths(plan, core, initialization)
            paths.target = target
            device = {"major": os.major(target.stat().st_dev), "minor": os.minor(target.stat().st_dev)}
            # /root is private but mode need not match this setup's expected parent;
            # bypass only path policy here to exercise actual device/data protection.
            with patch.object(paths, "check"):
                with self.assertRaisesRegex(RuntimeError, "DATA_PRESENT"):
                    paths.marker({"filesystemUUID": m.FILESYSTEM_UUID}, device, create=True)
            self.assertEqual((target / "existing-data").read_text(), "preserve")


if __name__ == "__main__":
    unittest.main()
