import contextlib
import importlib.machinery
import importlib.util
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch

ROOT = Path(__file__).parent
REVISION = "1" * 40

class PatchCliTests(unittest.TestCase):
    def setUp(self):
        spec = importlib.util.spec_from_file_location("patch_cli_worker", ROOT / "image-scan-job.py")
        self.worker = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.worker)
        self.mirror = Mock(return_value={"status": "MIRROR_STUB"})
        self.builder = Mock(return_value={
            "status": "PATCH_STUB", "chainStartupAllowed": False, "mintEnabled": False})
        self.worker.mirror_and_scan = self.mirror
        self.import_error = False

    def invoke(self, extra):
        test = self
        original_spec = importlib.util.spec_from_file_location
        class Loader:
            def create_module(self, spec):
                return None
            def exec_module(self, module):
                if test.import_error:
                    raise RuntimeError("SYNTHETIC_PATCH_IMPORT_FAILURE")
                module.build_and_scan = test.builder
        def factory(name, path, *args, **kwargs):
            if path is not None and Path(path).name == "image-patch-job.py":
                return importlib.machinery.ModuleSpec(name, Loader())
            return original_spec(name, path, *args, **kwargs)
        args = ["image-scan-job.py", "--policy", str(ROOT / "runtime-policy.json"),
                "--source-revision", REVISION, *extra]
        output = io.StringIO()
        with patch.object(sys, "argv", args), \
             patch.object(importlib.util, "spec_from_file_location", side_effect=factory), \
             contextlib.redirect_stdout(output):
            code = self.worker.main()
        return code, json.loads(output.getvalue())

    def patch_args(self):
        return ["--patch-policy", str(ROOT / "image-patch-policy.json"),
                "--dockerfile", str(ROOT / "Dockerfile.os-patched")]

    def test_default_mode_remains_mirror(self):
        code, output = self.invoke([])
        self.assertEqual(code, 0)
        self.assertEqual(output["result"]["status"], "MIRROR_STUB")
        self.mirror.assert_called_once()
        self.builder.assert_not_called()

    def test_explicit_patch_mode_passes_exact_source_bytes(self):
        code, output = self.invoke(self.patch_args())
        self.assertEqual(code, 0)
        self.assertEqual(output["result"]["status"], "PATCH_STUB")
        self.mirror.assert_not_called()
        self.builder.assert_called_once()
        args, kwargs = self.builder.call_args
        self.assertEqual(args[0], (ROOT / "runtime-policy.json").read_bytes())
        self.assertEqual(args[1], (ROOT / "image-patch-policy.json").read_bytes())
        self.assertEqual(args[2], (ROOT / "Dockerfile.os-patched").read_bytes())
        self.assertEqual(args[3], REVISION)
        self.assertTrue(callable(args[4]))
        self.assertIs(kwargs["run"], self.worker.command)
        self.assertIs(kwargs["emit"], self.worker.emit)

    def test_incomplete_patch_arguments_fail_before_dispatch(self):
        for extra in (["--patch-policy", "unused"], ["--dockerfile", "unused"]):
            with self.subTest(extra=extra):
                code, output = self.invoke(extra)
                self.assertEqual(code, 1)
                self.assertIn("PATCH_ARGUMENT_PAIR_REQUIRED", output["reason"])
        self.mirror.assert_not_called()
        self.builder.assert_not_called()

    def test_patch_import_failure_does_not_fall_back_to_mirror(self):
        self.import_error = True
        code, output = self.invoke(self.patch_args())
        self.assertEqual(code, 1)
        self.assertIn("SYNTHETIC_PATCH_IMPORT_FAILURE", output["reason"])
        self.mirror.assert_not_called()
        self.builder.assert_not_called()

    def test_real_cli_refuses_unmanaged_execution_in_both_modes(self):
        with tempfile.TemporaryDirectory() as directory:
            environment = {k: v for k, v in os.environ.items()
                           if not k.startswith(("AWS_", "CODEBUILD_"))}
            environment.update(CODEBUILD_BUILD_ID="", PATH=directory, HOME=directory,
                               AWS_EC2_METADATA_DISABLED="true")
            for extra in ([], self.patch_args()):
                with self.subTest(extra=extra):
                    result = subprocess.run(
                        [sys.executable, "-B", str(ROOT / "image-scan-job.py"),
                         "--policy", str(ROOT / "runtime-policy.json"),
                         "--source-revision", REVISION, *extra],
                        env=environment, capture_output=True, text=True, timeout=10)
                    self.assertEqual(result.returncode, 1, result.stderr)
                    self.assertIn("DEDICATED_MANAGED_BUILD_REQUIRED", result.stdout)

if __name__ == "__main__":
    unittest.main()
