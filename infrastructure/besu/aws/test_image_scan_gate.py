import ast
import copy
import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

SOURCE = Path(__file__).with_name("image-scan-gate.py")
spec = importlib.util.spec_from_file_location("image_scan_gate", SOURCE)
gate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gate)
DIGEST = "sha256:" + "a" * 64

class ImageScanGateTests(unittest.TestCase):
    def setUp(self):
        self.report = {
            "registryId": "640237069320",
            "repositoryName": "stablecoins-test/besu-runtime",
            "imageId": {"imageDigest": DIGEST},
            "imageScanStatus": {"status": "COMPLETE"},
            "imageScanFindings": {
                "imageScanCompletedAt": "2026-12-20T19:00:00Z",
                "findingSeverityCounts": {}}}

    def assess(self):
        return gate.assess_scan(self.report, DIGEST)

    def test_complete_zero_findings_pass_without_enabling_runtime(self):
        for counts in ({}, {s: 0 for s in gate.SEVERITIES}):
            self.report["imageScanFindings"]["findingSeverityCounts"] = counts
            result = self.assess()
            self.assertEqual(result["status"], "ECR_BASIC_SCAN_GATE_PASSED")
            self.assertEqual(result["imageDigest"], DIGEST)
            self.assertIs(result["chainStartupAllowed"], False)
            self.assertIs(result["mintEnabled"], False)

    def test_account_repository_and_digest_are_bound(self):
        for key, value in (
            ("registryId", "000000000000"),
            ("repositoryName", "stablecoins-test/payment-service"),
            ("imageId", {"imageDigest": "sha256:" + "b" * 64}),
            ("imageId", None)):
            with self.subTest(key=key):
                report = copy.deepcopy(self.report)
                report[key] = value
                with self.assertRaises(gate.ScanRefusal):
                    gate.assess_scan(report, DIGEST)

    def test_exact_digest_required(self):
        for digest in (None, "", 123, "latest", "sha256:abc", "sha256:" + "A" * 64):
            with self.subTest(digest=digest):
                with self.assertRaises(gate.ScanRefusal):
                    gate.assess_scan(self.report, digest)

    def test_incomplete_or_missing_scan_refused(self):
        for status in (None, {}, {"status": "IN_PROGRESS"}, {"status": "FAILED"},
                       {"status": "UNSUPPORTED_IMAGE"}, {"status": "FINDINGS_UNAVAILABLE"}):
            self.report["imageScanStatus"] = status
            with self.subTest(status=status):
                with self.assertRaisesRegex(gate.ScanRefusal, "SCAN_NOT_COMPLETE"):
                    self.assess()

    def test_counts_must_be_present_and_valid(self):
        for counts in (None, [], "0", {"HIGH": True}, {"HIGH": 0.0},
                       {"HIGH": -1}, {"UNKNOWN": 0}):
            self.report["imageScanFindings"]["findingSeverityCounts"] = counts
            with self.subTest(counts=counts):
                with self.assertRaises(gate.ScanRefusal):
                    self.assess()

    def test_every_nonzero_severity_requires_review(self):
        for severity in gate.SEVERITIES:
            self.report["imageScanFindings"]["findingSeverityCounts"] = {severity: 1}
            with self.subTest(severity=severity):
                with self.assertRaisesRegex(gate.ScanRefusal, "FINDINGS_REQUIRE_REVIEW"):
                    self.assess()

    def test_completion_timestamp_required(self):
        for completed in (None, 123, "", "invalid", "2026-12-20T19:00:00"):
            self.report["imageScanFindings"]["imageScanCompletedAt"] = completed
            with self.subTest(completed=completed):
                with self.assertRaisesRegex(gate.ScanRefusal, "COMPLETION_TIME_INVALID"):
                    self.assess()

    def test_populated_findings_cannot_claim_zero(self):
        for key in ("findings", "enhancedFindings"):
            report = copy.deepcopy(self.report)
            report["imageScanFindings"][key] = [{"name": "synthetic-finding"}]
            with self.subTest(key=key):
                with self.assertRaisesRegex(gate.ScanRefusal, "FINDINGS_INCONSISTENT"):
                    gate.assess_scan(report, DIGEST)

    def test_python39_syntax_and_cli_exit_status(self):
        ast.parse(SOURCE.read_text(), feature_version=(3, 9))
        with tempfile.TemporaryDirectory() as directory:
            report = Path(directory) / "scan.json"
            for count, expected_exit in ((0, 0), (1, 1)):
                self.report["imageScanFindings"]["findingSeverityCounts"] = {"HIGH": count}
                report.write_text(json.dumps(self.report))
                result = subprocess.run(
                    [sys.executable, "-B", str(SOURCE), "--scan-json", str(report),
                     "--digest", DIGEST], capture_output=True, text=True, timeout=10)
                self.assertEqual(result.returncode, expected_exit, result.stderr)
                output = json.loads(result.stdout)
                self.assertEqual(output["status"], "ECR_BASIC_SCAN_GATE_PASSED"
                                 if count == 0 else "ECR_BASIC_SCAN_STOPPED")
            self.assertEqual(list(Path(directory).iterdir()), [report])

if __name__ == "__main__":
    unittest.main()
