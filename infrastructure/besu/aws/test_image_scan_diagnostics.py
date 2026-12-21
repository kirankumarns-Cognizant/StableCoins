import contextlib
import importlib.util
import io
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location(
    "scan_diagnostics_job", Path(__file__).with_name("image-scan-job.py"))
job = importlib.util.module_from_spec(spec)
spec.loader.exec_module(job)

class BuildDiagnosticsTests(unittest.TestCase):
    def test_failed_build_preserves_package_error_and_raises(self):
        result = SimpleNamespace(returncode=1, stdout="APT_STDOUT_ERROR",
                                 stderr="APT_STDERR_ERROR")
        output = io.StringIO()
        with patch.object(job.subprocess, "run", return_value=result):
            with contextlib.redirect_stdout(output):
                with self.assertRaisesRegex(RuntimeError, "COMMAND_FAILED"):
                    job.command(["docker", "--config", "/tmp/profile", "build", "."])
        text = output.getvalue()
        self.assertIn("APT_STDOUT_ERROR", text)
        self.assertIn("APT_STDERR_ERROR", text)
        self.assertIn("DOCKER_BUILD_FAILURE_OUTPUT_END", text)

    def test_other_command_failures_do_not_print_output(self):
        result = SimpleNamespace(returncode=1, stdout="PRIVATE_STDOUT",
                                 stderr="ordinary failure")
        output = io.StringIO()
        with patch.object(job.subprocess, "run", return_value=result):
            with contextlib.redirect_stdout(output):
                with self.assertRaises(RuntimeError):
                    job.command(["docker", "login", "registry"])
        self.assertEqual(output.getvalue(), "")

    def test_success_returns_output_without_failure_logging(self):
        result = SimpleNamespace(returncode=0, stdout="success\n", stderr="")
        output = io.StringIO()
        with patch.object(job.subprocess, "run", return_value=result):
            with contextlib.redirect_stdout(output):
                self.assertEqual(job.command(["docker", "build", "."]), "success")
        self.assertEqual(output.getvalue(), "")

if __name__ == "__main__":
    unittest.main()
