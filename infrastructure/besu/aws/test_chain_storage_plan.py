"""Captured lsblk JSON guards; no root, AWS, disk or mount operations."""
import ast
import copy
import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest

SCRIPT = Path(__file__).with_name("chain-storage-plan.py")
spec = importlib.util.spec_from_file_location("chain_storage", SCRIPT)
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
INSTANCE = "i-0edc4eea9a8efa5ee"
VOLUME = "vol-008eb90fe37e59666"
# Owner-supplied pre-initialization inventory. UUIDs are filesystem identities,
# not credentials; JSON field types intentionally match util-linux output.
FIXTURE = json.loads('{"blockdevices": [{"path": "/dev/nvme0n1", "name": "nvme0n1", "pkname": null, "serial": "vol0729bdc484e474c9e", "size": 32212254720, "type": "disk", "ro": false, "fstype": null, "uuid": null, "mountpoints": [null], "children": [{"path": "/dev/nvme0n1p1", "name": "nvme0n1p1", "pkname": "nvme0n1", "serial": null, "size": 32199654912, "type": "part", "ro": false, "fstype": "xfs", "uuid": "f843adf6-0fe5-4591-9b06-f919c716caf6", "mountpoints": ["/"]}, {"path": "/dev/nvme0n1p127", "name": "nvme0n1p127", "pkname": "nvme0n1", "serial": null, "size": 1048576, "type": "part", "ro": false, "fstype": null, "uuid": null, "mountpoints": [null]}, {"path": "/dev/nvme0n1p128", "name": "nvme0n1p128", "pkname": "nvme0n1", "serial": null, "size": 10485760, "type": "part", "ro": false, "fstype": "vfat", "uuid": "1C9B-99EF", "mountpoints": ["/boot/efi"]}]}, {"path": "/dev/nvme1n1", "name": "nvme1n1", "pkname": null, "serial": "vol008eb90fe37e59666", "size": 107374182400, "type": "disk", "ro": false, "fstype": null, "uuid": null, "mountpoints": [null]}]}')


class StoragePlanTests(unittest.TestCase):
    def setUp(self):
        self.snapshot = copy.deepcopy(FIXTURE)
        self.calls = []
        self.host = {"journal": {"status": "COMPLETE"},
                     "context": {"instanceId": INSTANCE, "dataVolumeId": VOLUME},
                     "fingerprint": "523eb5dbf1f2701515361c6a10adad280fe6b52a6e2d11b74a121a277e520fb0"}
        self.core = SimpleNamespace(canonical=lambda value: json.dumps(value, sort_keys=True,
                                                                      separators=(",", ":")))
        self.blocks = {"/dev/nvme0n1": {"block": True, "uid": 0, "major": 259, "minor": 0},
                       "/dev/nvme1n1": {"block": True, "uid": 0, "major": 259, "minor": 4}}
        self.paths = {"/": {"directory": True, "uid": 0, "gid": 0, "mode": 0o555, "empty": False}}
        self.signatures = ""
        self.plan = m.StoragePlan(self.core, run=self.run_command,
                                  host_guard=lambda *args: self.host,
                                  block_metadata=lambda path: self.blocks[path],
                                  file_metadata=lambda path: self.paths.get(path))

    def run_command(self, args, allowed=(0,)):
        self.calls.append(args)
        if args[0].endswith("lsblk"):
            return 0, json.dumps(self.snapshot)
        if args[0].endswith("wipefs"):
            self.assertIn("--no-act", args)
            return 0, self.signatures
        if args[0].endswith("rpm"):
            return 0, "util-linux 2.37.4-1.amzn2023.0.7.x86_64\nxfsprogs 6.12.0-3.amzn2023.0.3.x86_64"
        raise AssertionError("Unexpected mutation/command: " + repr(args))

    def inspect(self):
        return self.plan.inspect(INSTANCE, VOLUME)

    def data(self):
        return self.snapshot["blockdevices"][1]

    def test_captured_inventory_passes_and_has_no_mutation_command(self):
        result = self.inspect()
        self.assertEqual(result["status"], "CHAIN_STORAGE_PREFLIGHT_PASSED")
        self.assertEqual(result["currentDevice"]["serial"], "vol008eb90fe37e59666")
        self.assertEqual(result["context"]["dataBytes"], 107374182400)
        self.assertFalse(result["initializationImplemented"])
        self.assertFalse(result["dataVolumeModified"])
        self.assertTrue(result["readOnly"])
        self.assertEqual([Path(c[0]).name for c in self.calls], ["lsblk", "wipefs", "rpm"])

    def test_root_disk_selection_refused(self):
        with self.assertRaisesRegex(m.Refusal, "ROOT_OR_CHILD"):
            m.select_fresh_disk(self.snapshot, m.ROOT_VOLUME)

    def test_wrong_root_identity_refused(self):
        self.snapshot["blockdevices"][0]["serial"] = "vol11111111111111111"
        with self.assertRaisesRegex(m.Refusal, "ROOT_IDENTITY"):
            self.inspect()

    def test_duplicate_serial_refused(self):
        row = copy.deepcopy(self.data());row["path"] = "/dev/nvme2n1"
        self.snapshot["blockdevices"].append(row)
        with self.assertRaisesRegex(m.Refusal, "NOT_UNIQUE"):
            self.inspect()

    def test_duplicate_device_path_refused(self):
        self.data()["path"] = "/dev/nvme0n1"
        with self.assertRaisesRegex(m.Refusal, "DUPLICATE"):
            self.inspect()

    def test_changed_nvme_name_is_selected_by_volume_serial(self):
        self.data()["path"] = "/dev/nvme8n1"
        self.data()["name"] = "nvme8n1"
        self.blocks["/dev/nvme8n1"] = self.blocks["/dev/nvme1n1"]
        self.assertEqual(self.inspect()["currentDevice"]["path"], "/dev/nvme8n1")

    def test_device_shape_and_existing_state_fail_closed(self):
        cases = (("type", "part"), ("pkname", "nvme0n1"), ("size", "107374182400"),
                 ("size", 100), ("ro", True), ("ro", None), ("fstype", "xfs"),
                 ("uuid", "existing"), ("mountpoints", ["/elsewhere"]),
                 ("path", "/dev/root"))
        for key, value in cases:
            with self.subTest(key=key, value=value):
                original = self.data()[key]
                self.data()[key] = value
                with self.assertRaises(m.Refusal):
                    self.inspect()
                self.data()[key] = original

    def test_partitions_refused(self):
        self.data()["children"] = [{"path": "/dev/nvme1n1p1", "mountpoints": [None]}]
        with self.assertRaisesRegex(m.Refusal, "PARTITIONS_REFUSED"):
            self.inspect()

    def test_root_alias_block_device_refused(self):
        self.blocks["/dev/nvme1n1"] = self.blocks["/dev/nvme0n1"]
        with self.assertRaisesRegex(m.Refusal, "ROOT_DEVICE_ALIAS"):
            self.inspect()

    def test_untrusted_block_type_or_owner_refused(self):
        for key, value in (("block", False), ("uid", 1000)):
            original = self.blocks["/dev/nvme1n1"][key]
            self.blocks["/dev/nvme1n1"][key] = value
            with self.assertRaisesRegex(m.Refusal, "UNTRUSTED_BLOCK"):
                self.inspect()
            self.blocks["/dev/nvme1n1"][key] = original

    def test_signature_finding_refused(self):
        self.signatures = "DEVICE OFFSET TYPE UUID LABEL\nnvme1n1 0x200 gpt existing"
        with self.assertRaisesRegex(m.Refusal, "DISK_SIGNATURES"):
            self.inspect()

    def test_existing_storage_journal_path_refused(self):
        self.paths[m.STATE_DIR] = {"directory": True}
        with self.assertRaisesRegex(m.Refusal, "EXISTING_STORAGE_SETUP"):
            self.inspect()

    def test_untrusted_mount_path_or_parent_refused(self):
        for key, value in (("directory", False), ("uid", 1000), ("gid", 1000), ("mode", 0o777)):
            self.paths["/srv"] = {"directory": True, "uid": 0, "gid": 0, "mode": 0o755,
                                  "empty": True}
            self.paths["/srv"][key] = value
            with self.assertRaisesRegex(m.Refusal, "UNTRUSTED_STORAGE_PATH"):
                self.inspect()

    def test_nonempty_target_refused(self):
        self.paths[m.MOUNTPOINT] = {"directory": True, "uid": 0, "gid": 0,
                                    "mode": 0o700, "empty": False}
        with self.assertRaisesRegex(m.Refusal, "NONEMPTY_STORAGE_PATH"):
            self.inspect()

    def test_other_disk_mounted_on_target_subtree_refused(self):
        self.snapshot["blockdevices"][0]["children"][0]["mountpoints"].append(m.MOUNTPOINT+"/child")
        with self.assertRaisesRegex(m.Refusal, "MOUNTPOINT_OCCUPIED"):
            self.inspect()

    def test_uncompleted_toolchain_or_other_host_refused(self):
        self.host["journal"]["status"] = "STARTED"
        with self.assertRaisesRegex(m.Refusal, "ACCEPTED_TOOLCHAIN"):
            self.inspect()
        self.host["journal"]["status"] = "COMPLETE"
        self.host["context"]["instanceId"] = "unexpected"
        with self.assertRaisesRegex(m.Refusal, "HOST_CONTEXT"):
            self.inspect()

    def test_fingerprint_stable_across_device_renumbering(self):
        first = self.inspect()["fingerprint"]
        self.data()["path"] = "/dev/nvme3n1";self.data()["name"] = "nvme3n1"
        self.blocks["/dev/nvme3n1"] = self.blocks["/dev/nvme1n1"]
        self.assertEqual(first, self.inspect()["fingerprint"])

    def test_pinned_companion_and_python39_grammar(self):
        ast.parse(SCRIPT.read_text(), feature_version=(3, 9))
        original = SCRIPT.with_name("host-toolchain.py").read_bytes().replace(b"\r\n", b"\n")
        self.assertEqual(hashlib.sha256(original).hexdigest(), m.TOOLCHAIN_SHA256)
        with tempfile.TemporaryDirectory() as directory:
            companion = Path(directory)/"host-toolchain.py"
            companion.write_bytes(original)
            self.assertEqual(m.load_toolchain(companion).VERIFIER_ID, "al2023-component-and-node-alternatives-v3")
            companion.write_bytes(original+b"\n")
            with self.assertRaisesRegex(m.Refusal, "DIGEST_MISMATCH"):
                m.load_toolchain(companion)


if __name__ == "__main__":
    unittest.main()
