"""Boot-unit lifecycle tests never change systemd or reboot a host."""
import ast
import copy
import hashlib
import importlib.util
import os
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from test_chain_storage_initialize import MemoryState, m as initialization
from test_chain_storage_mount import FORMAT_RECORD, m as mount, plan

SCRIPT = Path(__file__).with_name("chain-storage-boot.py")
spec = importlib.util.spec_from_file_location("storage_boot", SCRIPT)
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
BOOT_ONE = "b96b6de3-c87e-4b06-b12c-cda6292062f2"
BOOT_TWO = "5cf74dcf-50b6-4858-8fe6-4b00d78e5cef"
STORAGE = {"filesystemUUID": mount.FILESYSTEM_UUID, "context": FORMAT_RECORD["context"],
           "fingerprint": FORMAT_RECORD["fingerprint"]}
# Owner-observed unit state before installing persistent configuration.
PREEXISTING = "LoadState=loaded\nActiveState=active\nFragmentPath=\nUnitFileState=\nDropInPaths="


class FakeFiles:
    def __init__(self):
        self.content = None
        self.conflict = False
        self.wants = False
        self.writes = 0

    def inspect(self):
        return self.content

    def check_fstab(self):
        if self.conflict:
            raise RuntimeError("CONFLICTING_FSTAB_STORAGE_ENTRY")

    def write(self):
        if self.content is not None:
            raise RuntimeError("existing file")
        self.content = m.UNIT_TEXT.encode()
        self.writes += 1

    def verify_enablement(self):
        if not self.wants:
            raise RuntimeError("BOOT_MOUNT_WANTS_LINK_MISMATCH")


class BootMountTests(unittest.TestCase):
    def setUp(self):
        self.state = MemoryState()
        self.files = FakeFiles()
        self.storage = copy.deepcopy(STORAGE)
        self.calls = []
        self.properties = PREEXISTING
        self.enabled = False
        self.fail_command = None
        self.current_boot = BOOT_ONE
        self.operation = m.BootMount(lambda: self.storage, self.state, self.files, self.run_command,
                                     lambda: "2026-12-20T12:00:00Z", lambda: self.current_boot)

    def run_command(self, args, allowed=(0,)):
        self.calls.append(args)
        if self.fail_command and self.fail_command in args:
            raise RuntimeError("unknown command outcome")
        if args[0] == "/usr/bin/systemd-analyze":
            self.assertEqual(self.state.value["status"], "BOOT_MOUNT_INTENT")
            return 0, ""
        self.assertEqual(args[0], "/usr/bin/systemctl")
        if args[1] == "show":return 0, self.properties
        if args[1] == "daemon-reload":
            self.properties = PREEXISTING.replace("FragmentPath=", "FragmentPath=" + m.UNIT_PATH)
            return 0, ""
        if args[1] == "enable":
            self.assertEqual(args, ["/usr/bin/systemctl", "enable", m.UNIT])
            self.assertNotIn("--now", args)
            self.enabled, self.files.wants = True, True
            self.properties = self.properties.replace("UnitFileState=", "UnitFileState=enabled")
            return 0, ""
        if args[1] == "is-enabled":return 0, "enabled" if self.enabled else "disabled"
        raise AssertionError("Forbidden host action: " + repr(args))

    def test_read_only_plan_and_durable_install_without_start_or_reboot(self):
        self.assertEqual(self.operation.plan()["status"], "CHAIN_BOOT_MOUNT_PLAN")
        self.assertFalse(self.state.started)
        result = self.operation.install()
        self.assertEqual(result["status"], "CHAIN_BOOT_MOUNT_CONFIGURED")
        self.assertEqual([v["status"] for v in self.state.saves], ["BOOT_MOUNT_INTENT", "BOOT_MOUNT_COMPLETE"])
        self.assertTrue(self.files.wants)
        for key in ("formatExecuted", "mountExecuted", "rebootExecuted", "dockerStarted", "mintEnabled"):
            self.assertFalse(result[key])
        self.assertFalse(result["rebootObserved"])
        self.assertEqual(self.files.writes, 1)

    def test_saved_boot_identity_distinguishes_configuration_from_reboot_acceptance(self):
        self.operation.install()
        saved = copy.deepcopy(self.state.saves)
        self.assertFalse(self.operation.verify()["rebootObserved"])
        self.current_boot = BOOT_TWO
        self.assertTrue(self.operation.verify()["rebootObserved"])
        self.assertEqual(self.state.saves, saved)
        self.assertEqual(self.files.writes, 1)

    def test_existing_fstab_file_fragment_dropin_and_unit_state_refused(self):
        cases = ["fstab", "file", "fragment", "dropin", "enabled", "inactive"]
        for case in cases:
            with self.subTest(case=case):
                self.setUp()
                if case == "fstab":self.files.conflict = True
                if case == "file":self.files.content = m.UNIT_TEXT.encode()
                if case == "fragment":self.properties = PREEXISTING.replace("FragmentPath=", "FragmentPath=/other")
                if case == "dropin":self.properties = PREEXISTING.replace("DropInPaths=", "DropInPaths=/other")
                if case == "enabled":self.properties = PREEXISTING.replace("UnitFileState=", "UnitFileState=enabled")
                if case == "inactive":self.properties = PREEXISTING.replace("ActiveState=active", "ActiveState=inactive")
                with self.assertRaises(RuntimeError):self.operation.install()
                self.assertFalse(self.state.started)
                self.assertEqual(self.files.writes, 0)

    def test_storage_identity_failure_stops_before_unit_changes(self):
        self.operation.guard = lambda: (_ for _ in ()).throw(RuntimeError("wrong volume"))
        with self.assertRaisesRegex(RuntimeError, "wrong volume"):self.operation.install()
        self.assertFalse(self.state.started)

    def test_intent_write_failure_stops_before_file_creation(self):
        self.state.fail_save = "BOOT_MOUNT_INTENT"
        with self.assertRaisesRegex(RuntimeError, "journal write"):self.operation.install()
        self.assertEqual(self.files.writes, 0)

    def test_unknown_enable_is_not_automatically_repeated(self):
        self.fail_command = "enable"
        with self.assertRaisesRegex(RuntimeError, "unknown"):self.operation.install()
        before = copy.deepcopy(self.calls)
        with self.assertRaisesRegex(RuntimeError, "USE_VERIFY"):self.operation.install()
        self.assertEqual(self.calls, before)
        self.assertEqual(self.state.value["status"], "BOOT_MOUNT_INTENT")

    def test_lost_completion_can_only_observe_existing_configuration(self):
        self.state.fail_save = "BOOT_MOUNT_COMPLETE"
        with self.assertRaisesRegex(RuntimeError, "journal write"):self.operation.install()
        self.state.fail_save = None
        with self.assertRaisesRegex(RuntimeError, "EXPLICIT_COMPLETE"):self.operation.verify()
        before = len([c for c in self.calls if "enable" in c])
        self.operation.verify(complete=True)
        self.operation.verify(complete=True)
        self.assertEqual(len([c for c in self.calls if "enable" in c]), before)
        self.assertEqual(self.files.writes, 1)
        self.assertEqual(self.state.value["completionMethod"], "OBSERVE_EXISTING_UNIT_ONLY")

    def test_unit_or_enablement_drift_refused(self):
        for kind in ("unit", "wants", "enabled"):
            with self.subTest(kind=kind):
                self.setUp();self.operation.install()
                if kind == "unit":self.files.content += b"# unexpected"
                if kind == "wants":self.files.wants = False
                if kind == "enabled":self.enabled = False
                with self.assertRaises(RuntimeError):self.operation.verify(complete=True)

    def test_changed_journal_identity_or_boot_id_refused(self):
        self.operation.install()
        self.state.value["identity"]["deviceLink"] = "/wrong"
        with self.assertRaisesRegex(RuntimeError, "JOURNAL_IDENTITY"):self.operation.verify()
        self.state.value["identity"] = self.operation.identity()
        self.state.value["installedBootId"] = "wrong"
        with self.assertRaises(ValueError):self.operation.verify()

    def test_unit_uses_exact_volume_and_only_storage_boot_target(self):
        self.assertIn("What=" + m.DEVICE_LINK, m.UNIT_TEXT)
        self.assertIn("Where=/srv/stablecoins/besu", m.UNIT_TEXT)
        self.assertIn("Options=nodev,nosuid,noexec", m.UNIT_TEXT)
        self.assertIn("WantedBy=local-fs.target", m.UNIT_TEXT)
        self.assertNotIn("docker", m.UNIT_TEXT)
        self.assertNotIn("ExecStart", m.UNIT_TEXT)
        self.assertEqual(hashlib.sha256(m.UNIT_TEXT.encode()).hexdigest(), m.UNIT_SHA256)

    def test_pinned_mount_and_python39_syntax(self):
        ast.parse(SCRIPT.read_text(), feature_version=(3,9))
        data = Path(mount.__file__).read_bytes().replace(b"\r\n", b"\n")
        self.assertEqual(hashlib.sha256(data).hexdigest(), m.MOUNT_SHA256)
        with tempfile.TemporaryDirectory() as directory:
            p = Path(directory) / "chain-storage-mount.py";p.write_bytes(data)
            self.assertEqual(m.load_mount(p).FILESYSTEM_UUID, mount.FILESYSTEM_UUID)
            p.write_bytes(data + b"\n")
            with self.assertRaisesRegex(RuntimeError, "DIGEST_MISMATCH"):m.load_mount(p)


class ParserAndGuardTests(unittest.TestCase):
    def test_properties_reject_duplicate_or_malformed_input(self):
        self.assertEqual(m.parse_properties(PREEXISTING)["FragmentPath"], "")
        for value in ("broken", "ActiveState=active\nActiveState=inactive"):
            with self.assertRaisesRegex(RuntimeError, "PROPERTIES"):m.parse_properties(value)

    def test_mounted_guard_requires_complete_record_and_existing_marker(self):
        identity = {"filesystemUUID": mount.FILESYSTEM_UUID}
        observed = {"path": "/dev/nvme1n1", "deviceIdentity": {"major":259,"minor":4}}
        marker_calls = []
        operation = SimpleNamespace(format_record=lambda *a: FORMAT_RECORD, identity=lambda r: identity,
            read_mount=lambda i:{"status":"MOUNT_COMPLETE"}, observe=lambda *a,**k:observed,
            paths=SimpleNamespace(marker=lambda *a:marker_calls.append(a)))
        with patch.object(m, "check_device_link") as check:
            self.assertEqual(m.mounted_identity(operation,"i","v","c"),identity)
            check.assert_called_once_with(observed)
        self.assertEqual(len(marker_calls),1)
        operation.read_mount = lambda i:{"status":"MOUNT_INTENT"}
        with self.assertRaisesRegex(RuntimeError,"COMPLETE_MOUNT"):
            m.mounted_identity(operation,"i","v","c")


@unittest.skipUnless(sys.platform == "linux" and getattr(os,"geteuid",lambda:-1)()==0,
                     "Linux root durable unit-file semantics")
class LinuxUnitFilesTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(dir=Path.home())
        self.addCleanup(self.temp.cleanup)
        self.directory = Path(self.temp.name)
        self.fstab = self.directory / "fstab"
        self.fstab.write_text("UUID=root / xfs defaults 0 1\n")
        self.files = m.UnitFiles(self.directory / m.UNIT, self.fstab)

    def test_exclusive_durable_unit_write_and_correct_enablement_link(self):
        self.assertIsNone(self.files.inspect())
        self.files.check_fstab();self.files.write()
        self.assertEqual(self.files.inspect(),m.UNIT_TEXT.encode())
        self.assertEqual(self.files.target.stat().st_mode & 0o777,0o644)
        with self.assertRaisesRegex(RuntimeError,"EXISTING_UNIT"):self.files.write()
        wants = self.directory / "local-fs.target.wants";wants.mkdir(mode=0o755)
        (wants / m.UNIT).symlink_to(self.files.target)
        self.files.verify_enablement()
        (wants / m.UNIT).unlink();(wants / m.UNIT).symlink_to(self.fstab)
        with self.assertRaisesRegex(RuntimeError,"WANTS_LINK"):self.files.verify_enablement()

    def test_pending_symlink_unsafe_parent_and_encoded_fstab_conflicts_refused(self):
        self.files.pending.write_text("preserve uncertain write")
        with self.assertRaisesRegex(RuntimeError,"PENDING_UNIT"):self.files.write()
        self.files.pending.unlink()
        self.files.target.symlink_to(self.fstab)
        with self.assertRaisesRegex(RuntimeError,"UNTRUSTED"):self.files.inspect()
        self.files.target.unlink()
        self.directory.chmod(0o777)
        with self.assertRaisesRegex(RuntimeError,"UNTRUSTED"):self.files.inspect()
        self.directory.chmod(0o700)
        for target in ("/srv/stablecoins/besu","/srv/stablecoins/besu/child",r"/srv/stablecoins/bes\165",
                       "//srv//stablecoins/besu", "/srv/stablecoins/x/../besu"):
            self.fstab.write_text("UUID=x " + target + " xfs defaults 0 2\n")
            with self.assertRaisesRegex(RuntimeError,"FSTAB_STORAGE"):self.files.check_fstab()


if __name__ == "__main__":unittest.main()
