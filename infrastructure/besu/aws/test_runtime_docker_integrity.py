import stat
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch
import test_runtime_storage_guard as existing

guard = existing.guard
REPORT = ".M.......  g /run/docker\n.M.......    /var/lib/docker"

class RuntimeDockerIntegrityTests(unittest.TestCase):
    def setUp(self):
        self.base = SimpleNamespace(run=Mock(return_value=(1, REPORT)),
                                    package_integrity=Mock(return_value={"status": "delegated"}))
        self.subject = guard.HostEvidence.__new__(guard.HostEvidence)
        self.subject.base = self.base
        self.subject.core = existing.core
        self.entries = {
            "/run/docker": self.entry(0o755),
            "/var/lib/docker": self.entry(0o710),
        }

    def entry(self, mode, uid=0, gid=0, kind=stat.S_IFDIR):
        return SimpleNamespace(st_mode=kind | mode, st_uid=uid, st_gid=gid)

    def inspect(self):
        with patch.object(guard, "Path") as paths:
            paths.side_effect = lambda name: SimpleNamespace(lstat=lambda: self.entries[name])
            return self.subject.runtime_package_integrity("docker")

    def test_exact_runtime_findings_and_subsets_accepted(self):
        for report in (REPORT, "\n".join(reversed(REPORT.splitlines())), *REPORT.splitlines()):
            with self.subTest(report=report):
                self.base.run.return_value = (1, report)
                result = self.inspect()
                self.assertEqual(result["status"], "VERIFIED_RUNTIME_DIRECTORIES")
                self.assertEqual(set(result["directoryEvidence"]), set(self.entries))
        self.base.package_integrity.assert_not_called()

    def test_every_other_rpm_finding_refused(self):
        reports = (
            "", REPORT + "\n" + REPORT.splitlines()[0],
            REPORT + "\nS.5...... /usr/bin/docker",
            REPORT.replace(".M.......", ".M5......", 1),
            REPORT.replace("/run/docker", "/run/other"),
            REPORT.replace("g /run/docker", "/run/docker"),
            "missing /usr/bin/dockerd",
        )
        for report in reports:
            with self.subTest(report=report):
                self.base.run.return_value = (1, report)
                with self.assertRaisesRegex(existing.core.Refusal, "RPM_INTEGRITY_FAILED"):
                    self.inspect()

    def test_directory_type_owner_and_mode_drift_refused(self):
        for name in self.entries:
            original = self.entries[name]
            for replacement in (
                self.entry(0o777), self.entry(0o750),
                self.entry(0o755, uid=1000), self.entry(0o755, gid=1000),
                self.entry(0o755, kind=stat.S_IFLNK),
                self.entry(0o755, kind=stat.S_IFREG),
            ):
                with self.subTest(path=name, replacement=replacement):
                    self.entries[name] = replacement
                    try:
                        with self.assertRaisesRegex(existing.core.Refusal, "DIRECTORY_MISMATCH"):
                            self.inspect()
                    finally:
                        self.entries[name] = original

    def test_missing_directory_refused(self):
        with patch.object(guard, "Path") as paths:
            paths.return_value.lstat.side_effect = FileNotFoundError("missing")
            with self.assertRaises(FileNotFoundError):
                self.subject.runtime_package_integrity("docker")

    def test_clean_package_and_inconsistent_success(self):
        self.base.run.return_value = (0, "")
        with patch.object(guard, "Path") as paths:
            self.assertEqual(self.subject.runtime_package_integrity("docker"), {"status": "PASSED"})
            paths.assert_not_called()
        self.base.run.return_value = (0, REPORT)
        with self.assertRaisesRegex(existing.core.Refusal, "VERIFICATION_INCONSISTENT"):
            self.inspect()

    def test_other_packages_keep_original_verification(self):
        result = self.subject.runtime_package_integrity("nodejs22")
        self.assertEqual(result, {"status": "delegated"})
        self.base.package_integrity.assert_called_once_with("nodejs22")
        self.base.run.assert_not_called()

if __name__ == "__main__":
    unittest.main()
