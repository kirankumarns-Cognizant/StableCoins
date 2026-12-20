import ast
import contextlib
import copy
import importlib.util
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import unittest

ROOT = Path(__file__).parent
def load(name, filename):
    spec = importlib.util.spec_from_file_location(name, ROOT / filename)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

job = load("scan_job", "image-scan-job.py")
gate = load("scan_job_gate", "image-scan-gate.py")
POLICY = json.loads((ROOT / "runtime-policy.json").read_text())
REVISION = "a" * 40
DIGEST = "sha256:" + "b" * 64

class FakeCommands:
    def __init__(self):
        self.calls = []
        self.present = False
        self.push_error = False
        self.wait_error = False
        self.lookup_failure = "ImageNotFound"
        self.account = job.ACCOUNT
        self.registry = {"registryId": job.ACCOUNT, "scanningConfiguration": {"scanType": "BASIC"}}
        self.repository = {
            "registryId": job.ACCOUNT, "repositoryName": job.REPOSITORY,
            "repositoryUri": job.REGISTRY + "/" + job.REPOSITORY,
            "imageTagMutability": "IMMUTABLE",
            "imageScanningConfiguration": {"scanOnPush": True}}
        image = POLICY["candidateImage"]
        self.source = {"Id": image["configDigest"], "Architecture": "amd64",
                       "Os": "linux", "Config": {"User": image["defaultUser"]},
                       "RepoDigests": [image["reference"]]}
        self.mirror = {"registryId": job.ACCOUNT, "repositoryName": job.REPOSITORY,
                       "imageId": {"imageDigest": DIGEST},
                       "imageManifest": json.dumps({"config": {"digest": image["configDigest"]}})}
        self.scan = {
            "registryId": job.ACCOUNT, "repositoryName": job.REPOSITORY,
            "imageId": {"imageDigest": DIGEST},
            "imageScanStatus": {"status": "COMPLETE"},
            "imageScanFindings": {"imageScanCompletedAt": "2026-12-20T19:00:00Z",
                                 "findingSeverityCounts": {}}}

    def run(self, args, input_text=None, timeout=180):
        self.calls.append((tuple(args), input_text, timeout))
        if args[0] == "aws":
            action = tuple(args[1:3])
            if action == ("sts", "get-caller-identity"):
                return json.dumps({"Account": self.account})
            if action == ("ecr", "get-registry-scanning-configuration"):
                return json.dumps(self.registry)
            if action == ("ecr", "describe-repositories"):
                return json.dumps({"repositories": [self.repository]})
            if action == ("ecr", "batch-get-image"):
                return json.dumps({"images": [self.mirror], "failures": []}
                                  if self.present else
                                  {"images": [], "failures": [{"failureCode": self.lookup_failure}]})
            if action == ("ecr", "get-login-password"):
                return "synthetic-ecr-password"
            if action == ("ecr", "wait"):
                if self.wait_error:
                    raise RuntimeError("SYNTHETIC_WAIT_FAILURE")
                return ""
            if action == ("ecr", "describe-image-scan-findings"):
                return json.dumps(self.scan)
        if args[0] == "docker":
            assert args[1] == "--config"
            assert Path(args[2]).stat().st_mode & 0o777 == 0o700
            if args[3:5] == ["image", "inspect"]:
                return json.dumps([self.source])
            if args[3] == "push":
                self.present = True
                if self.push_error:
                    raise RuntimeError("SYNTHETIC_PUSH_OUTCOME_LOST")
            assert args[3] in ("pull", "image", "login", "tag", "push")
            return ""
        raise AssertionError("Unexpected command: " + repr(args))

class ScanJobTests(unittest.TestCase):
    def setUp(self):
        self.fake = FakeCommands()
        self.policy = copy.deepcopy(POLICY)
        self.output = io.StringIO()
        redirect = contextlib.redirect_stdout(self.output)
        redirect.__enter__()
        self.addCleanup(redirect.__exit__, None, None, None)

    def execute(self, **kwargs):
        return job.mirror_and_scan(
            self.policy, kwargs.get("revision", REVISION), gate.assess_scan,
            run=self.fake.run, build_id=kwargs.get("build_id", job.PROJECT + ":test"))

    def docker_calls(self):
        return [call for call in self.fake.calls if call[0][0] == "docker"]

    def test_new_mirror_scan_and_private_credentials(self):
        result = self.execute()
        self.assertFalse(result["reused"])
        self.assertEqual(result["imageDigest"], DIGEST)
        self.assertFalse(result["chainStartupAllowed"])
        self.assertFalse(result["mintEnabled"])
        calls = self.docker_calls()
        self.assertEqual([c[0][3] for c in calls], ["pull", "image", "login", "tag", "push"])
        login = next(c for c in calls if c[0][3] == "login")
        self.assertEqual(login[1], "synthetic-ecr-password\n")
        self.assertNotIn("synthetic-ecr-password", self.output.getvalue())
        self.assertTrue(all("synthetic-ecr-password" not in arg for c in self.fake.calls for arg in c[0]))

    def test_existing_matching_mirror_is_reused(self):
        self.fake.present = True
        self.assertTrue(self.execute()["reused"])
        self.assertEqual(self.docker_calls(), [])

    def test_invalid_execution_context_stops_before_aws(self):
        for kwargs in ({"build_id": ""}, {"build_id": "another-project:test"}, {"revision": "main"}):
            with self.subTest(kwargs=kwargs):
                with self.assertRaises(RuntimeError):
                    self.execute(**kwargs)
        for key, value in (("schemaVersion", True), ("chainStartupAllowed", True),
                           ("mintEnabled", True), ("classification", "OTHER")):
            original = self.policy[key]
            self.policy[key] = value
            with self.subTest(key=key):
                with self.assertRaises(RuntimeError):
                    self.execute()
            self.policy[key] = original
        self.assertEqual(self.fake.calls, [])

    def test_wrong_caller_account_refused(self):
        self.fake.account = "000000000000"
        with self.assertRaisesRegex(RuntimeError, "CALLER_ACCOUNT_MISMATCH"):
            self.execute()
        self.assertEqual(self.docker_calls(), [])

    def test_registry_and_repository_drift_refused(self):
        cases = [
            (self.fake.registry["scanningConfiguration"], "scanType", "ENHANCED"),
            (self.fake.repository, "registryId", "wrong"),
            (self.fake.repository, "repositoryName", "wrong"),
            (self.fake.repository, "repositoryUri", "wrong"),
            (self.fake.repository, "imageTagMutability", "MUTABLE"),
            (self.fake.repository["imageScanningConfiguration"], "scanOnPush", False)]
        for mapping, key, value in cases:
            original = mapping[key]
            mapping[key] = value
            with self.subTest(key=key):
                with self.assertRaises(RuntimeError):
                    self.execute()
            mapping[key] = original
        self.assertEqual(self.docker_calls(), [])

    def test_source_identity_drift_never_pushes(self):
        for key, value in (("Id", "wrong"), ("Architecture", "arm64"), ("Os", "windows"),
                           ("Config", {"User": "unexpected"}), ("RepoDigests", [])):
            original = self.fake.source[key]
            self.fake.source[key] = value
            self.fake.calls.clear()
            with self.subTest(key=key):
                with self.assertRaisesRegex(RuntimeError, "SOURCE_IMAGE_IDENTITY_MISMATCH"):
                    self.execute()
                self.assertFalse(any(c[0][3] == "push" for c in self.docker_calls()))
            self.fake.source[key] = original

    def test_conflicting_existing_mirror_is_not_overwritten(self):
        self.fake.present = True
        self.fake.mirror["imageManifest"] = json.dumps({"config": {"digest": "wrong"}})
        with self.assertRaisesRegex(RuntimeError, "MIRROR_CONFIG_MISMATCH"):
            self.execute()
        self.assertEqual(self.docker_calls(), [])

    def test_lookup_errors_are_not_treated_as_missing_images(self):
        self.fake.lookup_failure = "OtherFailure"
        with self.assertRaisesRegex(RuntimeError, "LOOKUP_UNCONFIRMED"):
            self.execute()
        self.assertEqual(self.docker_calls(), [])

    def test_findings_require_review(self):
        self.fake.present = True
        self.fake.scan["imageScanFindings"]["findingSeverityCounts"] = {"LOW": 1}
        with self.assertRaisesRegex(RuntimeError, "FINDINGS_REQUIRE_REVIEW"):
            self.execute()
        self.assertEqual(self.docker_calls(), [])

    def test_lost_push_outcome_recovers_without_second_push(self):
        self.fake.push_error = True
        with self.assertRaisesRegex(RuntimeError, "PUSH_OUTCOME_LOST"):
            self.execute()
        self.fake.calls.clear()
        self.assertTrue(self.execute()["reused"])
        self.assertEqual(self.docker_calls(), [])

    def test_scan_wait_failure_does_not_pass_gate(self):
        self.fake.present = True
        self.fake.wait_error = True
        with self.assertRaisesRegex(RuntimeError, "WAIT_FAILURE"):
            self.execute()
        self.assertEqual(self.docker_calls(), [])

    def test_python39_syntax_and_unmanaged_cli_refusal(self):
        source = ROOT / "image-scan-job.py"
        ast.parse(source.read_text(), feature_version=(3, 9))
        result = subprocess.run(
            [sys.executable, "-B", str(source), "--policy", str(ROOT / "runtime-policy.json"),
             "--source-revision", REVISION],
            env=dict(os.environ, CODEBUILD_BUILD_ID=""),
            capture_output=True, text=True, timeout=10)
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertIn("DEDICATED_MANAGED_BUILD_REQUIRED", result.stdout)

if __name__ == "__main__":
    unittest.main()
