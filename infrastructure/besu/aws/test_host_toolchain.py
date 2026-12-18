"""Guard tests without root, AWS access, RPM transactions or systemd mutations."""
import ast
import importlib.util
import json
import os
import sys
from pathlib import Path
import tempfile
import unittest

SCRIPT = Path(__file__).with_name("host-toolchain.py")
spec = importlib.util.spec_from_file_location("host_toolchain", SCRIPT)
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
INSTANCE = "i-0edc4eea9a8efa5ee"
VOLUME = "vol-008eb90fe37e59666"


class FakeHost:
    def __init__(self):
        self.calls = []
        self.versions = dict.fromkeys(m.POLICY["packages"])
        self.active = False
        self.masked = False
        self.fail_install = False
        self.release = m.POLICY["systemRelease"]
        self.ident = {"accountId": m.POLICY["account"], "region": m.POLICY["region"],
                      "imageId": m.POLICY["imageId"], "instanceId": INSTANCE,
                      "architecture": "x86_64"}

    def run(self, args, allowed=(0,)):
        self.calls.append(args)
        if args[0].endswith("rpm"):
            if args[-1] == "system-release":
                return 0, self.release
            version = self.versions[args[-1]]
            return (0, version) if version else (1, "not installed")
        if args[1] == "is-active":
            return (0, "active") if self.active else (3, "inactive")
        if args[1] == "is-enabled":
            return 0, "masked" if self.masked else "disabled"
        if args[1] == "mask":
            self.masked = True
            return 0, ""
        if args[0].endswith("dnf"):
            if self.fail_install:
                self.versions["docker"] = m.POLICY["packages"]["docker"]
                raise m.Refusal("simulated interrupted package transaction")
            self.versions = m.POLICY["packages"].copy()
            return 0, "Complete"
        if args[0].endswith("node-22"):
            return 0, "v22.24.0"
        if args[0].endswith("docker"):
            return 0, "Docker version 25.0.18, build test"
        raise AssertionError(args)


class BootstrapTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.source = self.root / "host.json"
        self.provenance = {"schemaVersion": 1, "classification": "PRIVATE_DEMO",
                           "stage": "HOST_FOUNDATION_ONLY", "mintEnabled": False,
                           "sourceRevision": m.POLICY["hostSourceRevision"],
                           "dataVolumeId": VOLUME}
        self.write_source()
        self.host = FakeHost()
        self.bootstrap = m.Bootstrap(self.host.run, lambda: self.host.ident,
                                     self.source, self.root / "state", lambda *a, **kw: None)
        # Replace only durable filesystem writing for portable Windows tests.
        # Production write ordering/fsync is exercised separately on Linux.
        self.records = []
        def save(value):
            self.bootstrap.state_dir.mkdir(exist_ok=True)
            self.records.append(json.loads(json.dumps(value)))
            (self.bootstrap.state_dir / "operation.json").write_text(json.dumps(value))
        self.bootstrap.save = save

    def write_source(self):
        self.source.write_text(json.dumps(self.provenance))

    def plan(self):
        return self.bootstrap.inspect(INSTANCE, VOLUME)

    def install(self):
        return self.bootstrap.install(INSTANCE, VOLUME, self.plan()["fingerprint"])

    def test_plan_has_no_writes_or_package_manager_calls(self):
        before = list(self.root.iterdir())
        plan = self.plan()
        self.assertEqual(plan["status"], "TOOLCHAIN_PLAN")
        self.assertEqual(before, list(self.root.iterdir()))
        self.assertTrue(all(c[0].endswith(("rpm", "systemctl")) for c in self.host.calls))
        self.assertTrue(all(c[1] == "is-active" for c in self.host.calls if c[0].endswith("systemctl")))

    def test_identity_mismatch_refuses_before_install(self):
        for key in self.host.ident:
            with self.subTest(key=key):
                original = self.host.ident[key]
                self.host.ident[key] = "unexpected"
                with self.assertRaisesRegex(m.Refusal, "IMDS_IDENTITY_MISMATCH"):
                    self.plan()
                self.host.ident[key] = original
        self.assertFalse(self.records)

    def test_mint_enabled_or_wrong_source_volume_stage_refused(self):
        for key, value in (("mintEnabled", True), ("sourceRevision", "bad"),
                           ("dataVolumeId", "vol-bad"), ("stage", "NODE_READY")):
            with self.subTest(key=key):
                original = self.provenance[key]
                self.provenance[key] = value
                self.write_source()
                with self.assertRaisesRegex(m.Refusal, "PROVENANCE_MISMATCH"):
                    self.plan()
                self.provenance[key] = original

    def test_wrong_release_refused(self):
        self.host.release = "latest"
        with self.assertRaisesRegex(m.Refusal, "SYSTEM_RELEASE_MISMATCH"):
            self.plan()

    def test_active_docker_refused(self):
        self.host.active = True
        with self.assertRaisesRegex(m.Refusal, "MUST_BE_STOPPED"):
            self.plan()

    def test_existing_unowned_packages_refused(self):
        self.host.versions["docker"] = m.POLICY["packages"]["docker"]
        with self.assertRaisesRegex(m.Refusal, "UNOWNED_PACKAGES"):
            self.plan()

    def test_wrong_confirmation_has_no_mutations(self):
        with self.assertRaisesRegex(m.Refusal, "CONFIRMATION_REQUIRED"):
            self.bootstrap.install(INSTANCE, VOLUME, "wrong")
        self.assertFalse(self.records)
        self.assertFalse(self.host.masked)

    def test_install_masks_before_dnf_and_records_intent(self):
        def run(args, allowed=(0,)):
            if args[0].endswith("dnf"):
                self.assertEqual(self.records[-1]["status"], "STARTED")
                self.assertTrue(self.host.masked)
            return self.host.run(args, allowed)
        self.bootstrap.run = run
        result = self.install()
        self.assertEqual(result["status"], "TOOLCHAIN_INSTALLED_VERIFIED")
        self.assertEqual([r["status"] for r in self.records], ["STARTED", "COMPLETE"])
        self.assertFalse(self.host.active)
        self.assertFalse(any("start" in c or "enable" in c for c in self.host.calls))

    def test_interrupted_transaction_never_automatically_retried(self):
        self.host.fail_install = True
        fingerprint = self.plan()["fingerprint"]
        with self.assertRaisesRegex(m.Refusal, "interrupted"):
            self.bootstrap.install(INSTANCE, VOLUME, fingerprint)
        with self.assertRaisesRegex(m.Refusal, "NO_AUTOMATIC_RETRY"):
            self.bootstrap.install(INSTANCE, VOLUME, fingerprint)
        self.assertEqual(sum(c[0].endswith("dnf") for c in self.host.calls), 1)
        self.assertEqual(self.records[-1]["status"], "STARTED")

    def test_completed_replay_verifies_without_dnf(self):
        self.install()
        self.assertEqual(self.install()["status"], "TOOLCHAIN_ALREADY_VERIFIED")
        self.assertEqual(sum(c[0].endswith("dnf") for c in self.host.calls), 1)

    def test_completed_install_drift_refused(self):
        self.install()
        self.host.versions["nodejs22"] = "different"
        with self.assertRaisesRegex(m.Refusal, "VERSION_DRIFT"):
            self.plan()

    def test_mask_removed_after_completion_refused(self):
        self.install()
        self.host.masked = False
        with self.assertRaisesRegex(m.Refusal, "PERSISTENT_DOCKER_MASK_REQUIRED"):
            self.install()

    def test_journal_cannot_move_to_another_host(self):
        self.install()
        path = self.bootstrap.state_dir / "operation.json"
        value = json.loads(path.read_text())
        value["fingerprint"] = "foreign"
        path.write_text(json.dumps(value))
        with self.assertRaisesRegex(m.Refusal, "JOURNAL_IDENTITY_MISMATCH"):
            self.plan()

    def test_exact_dated_repo_and_nevra_pins(self):
        args = m.dnf_command()
        self.assertIn("--releasever=2023.12.20261217", args)
        self.assertIn("--disablerepo=*", args)
        self.assertIn("--setopt=gpgcheck=1", args)
        self.assertIn("docker-0:25.0.18-1.amzn2023.0.4.x86_64", args)
        self.assertIn("nodejs22-1:22.24.0-1.amzn2023.0.1.x86_64", args)

    def test_python39_syntax(self):
        ast.parse(SCRIPT.read_text(), feature_version=(3, 9))


@unittest.skipUnless(sys.platform == "linux", "Linux durable filesystem semantics")
class LinuxStateTests(unittest.TestCase):
    def test_atomic_durable_save_and_exclusive_pending_file(self):
        with tempfile.TemporaryDirectory() as directory:
            bootstrap = m.Bootstrap(state_dir=Path(directory))
            bootstrap.save({"status": "STARTED"})
            journal = Path(directory) / "operation.json"
            self.assertEqual(journal.stat().st_mode & 0o777, 0o600)
            bootstrap.save({"status": "COMPLETE"})
            self.assertEqual(json.loads(journal.read_text())["status"], "COMPLETE")
            pending = Path(directory) / "operation.pending"
            pending.write_text("preserved uncertain write")
            with self.assertRaises(FileExistsError):
                bootstrap.save({"status": "STARTED"})
            self.assertEqual(pending.read_text(), "preserved uncertain write")
            self.assertEqual(json.loads(journal.read_text())["status"], "COMPLETE")

    @unittest.skipUnless(getattr(os, "geteuid", lambda: -1)() == 0, "Root ownership guard")
    def test_protected_rejects_symlinks_and_readable_state(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "state.json"
            path.write_text("{}")
            path.chmod(0o600)
            m.protected(path)
            path.chmod(0o644)
            with self.assertRaisesRegex(m.Refusal, "ROOT_ONLY_PATH"):
                m.protected(path)
            path.chmod(0o600)
            link = Path(directory) / "link.json"
            link.symlink_to(path)
            with self.assertRaisesRegex(m.Refusal, "SYMLINK_REFUSED"):
                m.protected(link)


if __name__ == "__main__":
    unittest.main()
