"""Guard tests without root, AWS access, RPM transactions or systemd mutations."""
import ast
import importlib.util
import json
import os
import sys
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from types import SimpleNamespace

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
        self.package_active = False
        self.bad_integrity = set()
        self.integrity_reports = {"nodejs22": ".M.......  g /usr/lib/node_modules"}
        self.integrity_codes = {}
        self.paths = {path: {"type": "directory", "uid": 0, "gid": 0, "mode": 0o755}
                      for path in ("/", "/usr", "/usr/lib", "/etc", "/etc/alternatives",
                                   "/usr/lib/nodejs22", "/usr/lib/nodejs22/lib",
                                   "/usr/lib/nodejs22/lib/node_modules")}
        self.paths["/usr/lib/node_modules"] = {
            "type": "symlink", "uid": 0, "gid": 0, "mode": 0o777,
            "target": "/etc/alternatives/node_modules"}
        self.paths["/etc/alternatives/node_modules"] = {
            "type": "symlink", "uid": 0, "gid": 0, "mode": 0o777,
            "target": "/usr/lib/nodejs22/lib/node_modules"}
        self.owners = {"/usr/bin/docker": "docker", "/usr/bin/dockerd": "docker",
                       "/usr/bin/node-22": "nodejs22"}
        # Independent captured host fixture, not derived from the verifier's pins.
        self.outputs = {"/usr/bin/docker": "Docker version 25.0.14, build 0bab007",
                        "/usr/bin/dockerd": "Docker version 25.0.18, build eaa0057",
                        "/usr/bin/node-22": "v22.24.0"}
        self.hashes = {
            "/usr/bin/docker": "24f88d17d7a33c113660d7ce35f6bde5b347da9052e29d1e4f71fd4333e538a8",
            "/usr/bin/dockerd": "e13042777a340019a2f07985b1f49f30744688f496ec0ccb421dddeb72fc0829",
        }
        self.release = m.POLICY["systemRelease"]
        self.ident = {"accountId": m.POLICY["account"], "region": m.POLICY["region"],
                      "imageId": m.POLICY["imageId"], "instanceId": INSTANCE,
                      "architecture": "x86_64"}

    def run(self, args, allowed=(0,)):
        self.calls.append(args)
        if args[0].endswith("pgrep"):
            return (0, "1234") if self.package_active else (1, "")
        if args[0].endswith("rpm"):
            if args[1] == "-V":
                if args[-1] in self.bad_integrity:
                    raise m.Refusal("RPM_INTEGRITY_FAILED: " + args[-1])
                report = self.integrity_reports.get(args[-1], "")
                return self.integrity_codes.get(args[-1], 1 if report else 0), report
            if args[1] == "-qf":
                return 0, self.owners[args[-1]]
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
        if args[0] in self.outputs:
            return 0, self.outputs[args[0]]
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
                                     self.source, self.root / "state", lambda *a, **kw: None,
                                     lambda path: self.host.hashes[path], lambda path: self.host.paths[path])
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

    def started(self):
        fingerprint = self.plan()["fingerprint"]
        self.bootstrap.save({"fingerprint": fingerprint, "context": self.plan()["context"],
                             "status": "STARTED"})
        self.host.versions = m.POLICY["packages"].copy()
        self.host.masked = True
        return fingerprint

    def complete(self, fingerprint):
        return self.bootstrap.complete(INSTANCE, VOLUME, fingerprint)

    def test_observed_vendor_cli_and_daemon_are_distinct_and_accepted(self):
        fingerprint = self.started()
        result = self.complete(fingerprint)
        self.assertEqual(result["status"], "TOOLCHAIN_EXISTING_INSTALLATION_VERIFIED")
        self.assertEqual(self.records[-1]["completion"]["previousStatus"], "STARTED")
        self.assertEqual(self.records[-1]["context"], self.records[0]["context"])
        self.assertFalse(result["packageTransactionRepeated"])
        self.assertTrue(self.host.masked)
        self.assertFalse(any(c[0].endswith("dnf") or "mask" in c or "start" in c
                             for c in self.host.calls))
        self.assertEqual(self.records[-1]["completion"]["method"], "VERIFY_EXISTING_PACKAGES_ONLY")
        self.assertEqual(result["verification"]["executables"]["/usr/bin/dockerd"]["version"],
                         "Docker version 25.0.18, build eaa0057")

    def test_wrong_cli_version_has_specific_diagnostic_and_no_journal_completion(self):
        fingerprint = self.started()
        self.host.outputs["/usr/bin/docker"] = "Docker version 25.0.18, build unknown"
        with self.assertRaisesRegex(m.Refusal, "VERSION_MISMATCH: /usr/bin/docker actual="):
            self.complete(fingerprint)
        self.assertEqual(self.records[-1]["status"], "STARTED")

    def test_docker_binary_digest_mismatch_refused_before_execution(self):
        for executable in ("/usr/bin/docker", "/usr/bin/dockerd"):
            with self.subTest(executable=executable):
                fingerprint = self.started() if not self.records else self.plan()["fingerprint"]
                original = self.host.hashes[executable]
                self.host.hashes[executable] = "0" * 64
                self.host.calls.clear()
                with self.assertRaisesRegex(m.Refusal, "DIGEST_MISMATCH: " + executable):
                    self.complete(fingerprint)
                self.assertNotIn([executable, "--version"], self.host.calls)
                self.host.hashes[executable] = original
                self.assertEqual(self.records[-1]["status"], "STARTED")

    def test_rpm_integrity_failure_blocks_completion_for_each_package(self):
        fingerprint = self.started()
        for package in ("docker", "nodejs22"):
            with self.subTest(package=package):
                self.host.bad_integrity = {package}
                with self.assertRaisesRegex(m.Refusal, "RPM_INTEGRITY_FAILED"):
                    self.complete(fingerprint)
                self.assertEqual(self.records[-1]["status"], "STARTED")

    def test_unexpected_binary_owner_refused(self):
        fingerprint = self.started()
        self.host.owners["/usr/bin/docker"] = "unexpected"
        with self.assertRaisesRegex(m.Refusal, "OWNER_MISMATCH"):
            self.complete(fingerprint)
        self.assertEqual(self.records[-1]["status"], "STARTED")

    def test_missing_package_never_installed_by_completion(self):
        fingerprint = self.started()
        self.host.versions["nodejs22"] = None
        with self.assertRaisesRegex(m.Refusal, "INSTALLED_VERSION_MISMATCH"):
            self.complete(fingerprint)
        self.assertFalse(any(c[0].endswith("dnf") for c in self.host.calls))
        self.assertEqual(self.records[-1]["status"], "STARTED")

    def test_active_transaction_refused_without_journal_changes(self):
        fingerprint = self.started()
        self.host.package_active = True
        with self.assertRaisesRegex(m.Refusal, "PACKAGE_TRANSACTION_ACTIVE"):
            self.complete(fingerprint)
        self.assertEqual(len(self.records), 1)

    def test_transaction_appearing_during_verification_prevents_completion(self):
        fingerprint = self.started()
        def run(args, allowed=(0,)):
            result = self.host.run(args, allowed)
            if args == ["/usr/bin/node-22", "--version"]:
                self.host.package_active = True
            return result
        self.bootstrap.run = run
        with self.assertRaisesRegex(m.Refusal, "PACKAGE_TRANSACTION_ACTIVE"):
            self.complete(fingerprint)
        self.assertEqual(len(self.records), 1)

    def test_missing_journal_is_not_created_by_completion(self):
        with self.assertRaisesRegex(m.Refusal, "EXISTING_INITIALIZATION_JOURNAL_REQUIRED"):
            self.complete(self.plan()["fingerprint"])
        self.assertFalse(self.bootstrap.state_dir.exists())

    def test_completion_wrong_confirmation_refused(self):
        self.started()
        with self.assertRaisesRegex(m.Refusal, "CONFIRMATION_REQUIRED"):
            self.complete("wrong")
        self.assertEqual(len(self.records), 1)

    def test_foreign_journal_context_refused_even_with_matching_fingerprint(self):
        fingerprint = self.started()
        path = self.bootstrap.state_dir / "operation.json"
        record = json.loads(path.read_text())
        record["context"]["instanceId"] = "i-11111111111111111"
        path.write_text(json.dumps(record))
        with self.assertRaisesRegex(m.Refusal, "JOURNAL_CONTEXT_MISMATCH"):
            self.complete(fingerprint)
        self.assertEqual(len(self.records), 1)

    def test_complete_replay_keeps_existing_audit_record(self):
        fingerprint = self.started()
        self.complete(fingerprint)
        record = (self.bootstrap.state_dir / "operation.json").read_bytes()
        result = self.complete(fingerprint)
        self.assertEqual(result["status"], "TOOLCHAIN_ALREADY_VERIFIED")
        self.assertEqual(record, (self.bootstrap.state_dir / "operation.json").read_bytes())
        self.assertEqual(len(self.records), 2)

    def test_only_exact_node_ghost_report_is_accepted(self):
        fingerprint = self.started()
        reports = (".M.......    /usr/lib/node_modules", ".M.......  c /usr/lib/node_modules",
                   ".M...UG..  g /usr/lib/node_modules", ".M.......  g /usr/lib/other",
                   "..5......    /usr/bin/node-22", "missing g /usr/lib/node_modules",
                   ".M.......  g /usr/lib/node_modules\n..5...... /usr/bin/node-22",
                   ".M.......  g /usr/lib/node_modules\n.M.......  g /usr/lib/node_modules")
        for report in reports:
            with self.subTest(report=report):
                self.host.integrity_reports["nodejs22"] = report
                with self.assertRaisesRegex(m.Refusal, "RPM_INTEGRITY_FAILED"):
                    self.complete(fingerprint)
                self.assertEqual(len(self.records), 1)

    def test_ghost_exception_cannot_apply_to_docker(self):
        fingerprint = self.started()
        self.host.integrity_reports["docker"] = ".M.......  g /usr/lib/node_modules"
        with self.assertRaisesRegex(m.Refusal, "RPM_INTEGRITY_FAILED: docker"):
            self.complete(fingerprint)
        self.assertEqual(len(self.records), 1)

    def test_alternative_wrong_target_type_or_ownership_refused(self):
        fingerprint = self.started()
        changes = (("target", "/tmp/modules"), ("type", "directory"), ("uid", 1000), ("gid", 1000))
        for link in ("/usr/lib/node_modules", "/etc/alternatives/node_modules"):
            for key, value in changes:
                with self.subTest(link=link, key=key):
                    original = self.host.paths[link][key]
                    self.host.paths[link][key] = value
                    with self.assertRaisesRegex(m.Refusal, "NODE_MODULE_ALTERNATIVE_MISMATCH"):
                        self.complete(fingerprint)
                    self.host.paths[link][key] = original
                    self.assertEqual(len(self.records), 1)

    def test_every_alternative_directory_must_remain_trusted(self):
        fingerprint = self.started()
        for directory, metadata in self.host.paths.items():
            if metadata["type"] != "directory":
                continue
            for key, value in (("mode", 0o777), ("uid", 1000), ("gid", 1000), ("type", "symlink")):
                with self.subTest(directory=directory, key=key):
                    original = metadata[key]
                    metadata[key] = value
                    with self.assertRaisesRegex(m.Refusal, "UNTRUSTED_NODE_MODULE_DIRECTORY"):
                        self.complete(fingerprint)
                    metadata[key] = original
                    self.assertEqual(len(self.records), 1)

    def test_no_rpm_finding_does_not_bypass_alternative_checks(self):
        fingerprint = self.started()
        self.host.integrity_reports["nodejs22"] = ""
        self.host.paths["/usr/lib/node_modules"]["target"] = "/tmp/other"
        with self.assertRaisesRegex(m.Refusal, "NODE_MODULE_ALTERNATIVE_MISMATCH"):
            self.complete(fingerprint)
        self.assertEqual(len(self.records), 1)

    def test_observed_ghost_finding_and_link_evidence_recorded(self):
        result = self.complete(self.started())
        integrity = result["verification"]["packageIntegrity"]["nodejs22"]
        self.assertEqual(integrity["status"], "VERIFIED_MANAGED_ALTERNATIVE")
        self.assertEqual(integrity["rpmFinding"], ".M.......  g /usr/lib/node_modules")
        self.assertEqual(integrity["managedPathEvidence"]["/etc/alternatives/node_modules"]["target"],
                         "/usr/lib/nodejs22/lib/node_modules")
        self.assertFalse(result["packageTransactionRepeated"])

    def test_rpm_success_with_finding_is_inconsistent(self):
        fingerprint = self.started()
        self.host.integrity_codes["nodejs22"] = 0
        with self.assertRaisesRegex(m.Refusal, "RPM_VERIFICATION_INCONSISTENT"):
            self.complete(fingerprint)

    def test_command_failure_includes_stdout_stderr_and_exit_code(self):
        failure = SimpleNamespace(returncode=2, stdout="RPM detailed stdout", stderr="RPM stderr")
        with patch.object(m.subprocess, "run", return_value=failure):
            with self.assertRaises(m.Refusal) as context:
                m.command(["/usr/bin/rpm", "-V", "nodejs22"])
        for detail in ("exit=2", "RPM detailed stdout", "RPM stderr"):
            self.assertIn(detail, str(context.exception))

    def test_historic_policy_fingerprint_preserved(self):
        self.assertEqual(self.plan()["fingerprint"],
                         "523eb5dbf1f2701515361c6a10adad280fe6b52a6e2d11b74a121a277e520fb0")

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

    def test_path_metadata_reads_link_itself_and_its_target_separately(self):
        with tempfile.TemporaryDirectory() as directory:
            target = Path(directory) / "target"
            target.mkdir(mode=0o755)
            link = Path(directory) / "link"
            link.symlink_to(target)
            evidence = m.path_metadata(link)
            self.assertEqual(evidence["type"], "symlink")
            self.assertEqual(evidence["target"], str(target))
            self.assertEqual(m.path_metadata(target)["type"], "directory")

    @unittest.skipUnless(getattr(os, "geteuid", lambda: -1)() == 0, "Root lock guard")
    def test_overlapping_operation_lock_refuses_without_journal_change(self):
        with tempfile.TemporaryDirectory(dir=Path.home()) as directory:
            state = Path(directory)
            journal = state / "operation.json"
            journal.write_text('{"status":"STARTED"}')
            journal.chmod(0o600)
            before = journal.read_bytes()
            with m.install_lock(state):
                with self.assertRaises(BlockingIOError):
                    with m.install_lock(state):
                        self.fail("Overlapping operation entered lock")
            self.assertEqual(journal.read_bytes(), before)


if __name__ == "__main__":
    unittest.main()
