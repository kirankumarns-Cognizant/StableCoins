"""Offline planner failure paths and actual CLI; no AWS or Docker dependency."""
import ast
import copy
import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

SCRIPT = Path(__file__).with_name("chain-bootstrap-plan.py")
spec = importlib.util.spec_from_file_location("chain_bootstrap_plan", SCRIPT)
job = importlib.util.module_from_spec(spec)
spec.loader.exec_module(job)


def acceptance():
    # Synthetic receipt with the selected public image identities, not AWS evidence.
    return {
        "schemaVersion": 1, "classification": "PRIVATE_DEMO",
        "status": "IMAGE_READINESS_ACCEPTED", "imageReference": job.IMAGE,
        "configDigest": job.CONFIG_DIGEST, "applicationManifestSha256": job.APPLICATION_DIGEST,
        "sourceRevision": "1" * 40, "runtimeUser": "1000:1000",
        "runtimeRequirements": dict(job.NATIVE_REQUIREMENTS),
        "chainStartupAllowed": False, "mintEnabled": False, "version1MustRetain": True,
        "scan": {"status": "ECR_BASIC_SCAN_GATE_PASSED", "registryId": "640237069320",
                 "repositoryName": job.REPOSITORY, "imageDigest": job.IMAGE_DIGEST,
                 "assessmentScope": "ECR_BASIC_REPORTED_FINDINGS",
                 "findingSeverityCounts": {}, "chainStartupAllowed": False, "mintEnabled": False},
    }


def request():
    # Public synthetic account; never a funded address or test private key.
    return {"schemaVersion": 1, **job.HOST,
            "setupAccount": {"address": "0x" + "1" * 40, "nativeGasWei": "1000"}}


class BootstrapPlanTests(unittest.TestCase):
    def setUp(self):
        self.record, self.request = acceptance(), request()

    def prepare(self):
        return job.prepare(self.record, self.request)

    def test_complete_input_never_authorizes_execution_or_claims_live_evidence(self):
        with patch.object(subprocess, "run", side_effect=AssertionError("Unexpected external command")):
            result = self.prepare()
        self.assertEqual(result["status"], "CHAIN_BOOTSTRAP_PLAN_PREPARED")
        self.assertEqual(result["assessmentScope"], "OFFLINE_INPUT_CONSISTENCY_ONLY")
        for key in ("freshAwsObservationPerformed", "setupAccountAuthorityVerified",
                    "initializationImplemented", "initializationAllowed", "chainStartupAllowed", "mintEnabled"):
            self.assertIs(result[key], False)
        self.assertTrue(result["version1MustRetain"])
        self.assertIn("FRESH_HOST_STORAGE_AND_LOCAL_IMAGE_VERIFICATION", result["remainingExecutionGates"])

    def test_missing_setup_account_reports_inputs_without_inventing_wallet_or_gas(self):
        for absent in (True, False):
            with self.subTest(absent=absent):
                self.request = request()
                if absent:
                    del self.request["setupAccount"]
                else:
                    self.request["setupAccount"] = None
                result = self.prepare()
                self.assertEqual(result["status"], "CHAIN_BOOTSTRAP_PLAN_INPUTS_PENDING")
                self.assertIsNone(result["context"]["setupAccount"])
                self.assertEqual(result["missingInputs"], ["setupAccount.address", "setupAccount.nativeGasWei"])

    def test_every_host_storage_network_binding_is_required_and_exact(self):
        for key, value in job.HOST.items():
            for change in ("missing", "changed"):
                with self.subTest(key=key, change=change):
                    self.request = request()
                    if change == "missing":
                        del self.request[key]
                    else:
                        self.request[key] = value + 1 if type(value) is int else value + "-wrong"
                    with self.assertRaises(job.Refusal):
                        self.prepare()

    def test_unknown_fields_and_secret_fields_are_refused(self):
        for field in ("privateKey", "password", "chainStartupAllowed", "devicePath"):
            with self.subTest(field=field):
                self.request = request()
                self.request[field] = "DO_NOT_ECHO_THIS_VALUE"
                with self.assertRaisesRegex(job.Refusal, "REQUEST_FIELDS_MISMATCH"):
                    self.prepare()
        self.request = request()
        self.request["setupAccount"]["privateKey"] = "DO_NOT_ECHO_THIS_VALUE"
        with self.assertRaisesRegex(job.Refusal, "PUBLIC_FIELDS"):
            self.prepare()

    def test_wrong_image_config_manifest_and_runtime_are_refused(self):
        changes = {"imageReference": "hyperledger/besu:26.9.0", "configDigest": "sha256:" + "0" * 64,
                   "applicationManifestSha256": "0" * 64, "runtimeUser": "root", "sourceRevision": "main"}
        for key, value in changes.items():
            with self.subTest(key=key):
                self.record = acceptance()
                self.record[key] = value
                with self.assertRaises(job.Refusal):
                    self.prepare()

    def test_activation_retention_and_native_scratch_flags_are_strict(self):
        changes = [("chainStartupAllowed", True), ("chainStartupAllowed", 0),
                   ("mintEnabled", True), ("version1MustRetain", False), ("schemaVersion", True)]
        for key, value in changes:
            with self.subTest(key=key, value=value):
                self.record = acceptance()
                self.record[key] = value
                with self.assertRaises(job.Refusal):
                    self.prepare()
        for value in (False, 1):
            self.record = acceptance()
            self.record["runtimeRequirements"]["nativeScratchMustNotUsePersistentChainVolume"] = value
            with self.assertRaises(job.Refusal):
                self.prepare()

    def test_scan_must_bind_selected_image_repository_account_and_disabled_flags(self):
        for key, value in {"imageDigest": "sha256:" + "0" * 64, "registryId": "000000000000",
                           "repositoryName": "different", "status": "PENDING", "mintEnabled": True,
                           "chainStartupAllowed": True, "assessmentScope": "ALL_SECURITY"}.items():
            with self.subTest(key=key):
                self.record = acceptance()
                self.record["scan"][key] = value
                with self.assertRaisesRegex(job.Refusal, "SCAN_BINDING"):
                    self.prepare()

    def test_findings_and_invalid_count_types_are_refused(self):
        for counts in ({"MEDIUM": 1}, {"HIGH": -1}, {"LOW": False}, {"LOW": "0"},
                       {"UNKNOWN": 0}, [], None):
            with self.subTest(counts=counts):
                self.record = acceptance()
                self.record["scan"]["findingSeverityCounts"] = counts
                with self.assertRaisesRegex(job.Refusal, "FINDINGS_NOT_ZERO"):
                    self.prepare()
        self.record = acceptance()
        self.record["scan"]["findingSeverityCounts"] = {"LOW": 0}
        self.prepare()

    def test_setup_account_and_allocation_validation(self):
        for address in ("0x" + "0" * 40, "0x1234", "0x" + "A" * 40, 123):
            with self.subTest(address=address):
                self.request = request()
                self.request["setupAccount"]["address"] = address
                with self.assertRaisesRegex(job.Refusal, "ADDRESS"):
                    self.prepare()
        for amount in ("0", "-1", "1.5", "01", "1e18", str(2**256), 1, True):
            with self.subTest(amount=amount):
                self.request = request()
                self.request["setupAccount"]["nativeGasWei"] = amount
                with self.assertRaisesRegex(job.Refusal, "ALLOCATION"):
                    self.prepare()

    def test_fingerprint_binds_gas_intent_and_acceptance_record_not_json_order(self):
        first = self.prepare()["fingerprint"]
        self.request = dict(reversed(list(self.request.items())))
        self.assertEqual(first, self.prepare()["fingerprint"])
        self.request["setupAccount"]["nativeGasWei"] = "1001"
        second = self.prepare()["fingerprint"]
        self.assertNotEqual(first, second)
        self.record["recordedAtUTC"] = "2026-12-21T16:36:54Z"
        self.assertNotEqual(second, self.prepare()["fingerprint"])

    def test_inputs_not_modified_and_result_does_not_alias_input_account(self):
        before = copy.deepcopy((self.record, self.request))
        result = self.prepare()
        self.assertEqual(before, (self.record, self.request))
        result["context"]["setupAccount"]["nativeGasWei"] = "99"
        self.assertEqual(self.request["setupAccount"]["nativeGasWei"], "1000")

    def test_parser_rejects_duplicate_nonfinite_oversize_and_nonobject_json(self):
        values = [b'{"schemaVersion":1,"schemaVersion":1}', b'{"x":NaN}', b'[]',
                  b'\xff', b'{' + b' ' * job.MAX_INPUT_BYTES]
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "input.json"
            for value in values:
                with self.subTest(length=len(value)):
                    path.write_bytes(value)
                    with self.assertRaises(job.Refusal):
                        job.read_json(path)

    def cli(self, directory):
        return subprocess.run([sys.executable, "-B", str(SCRIPT), "--acceptance",
                               str(directory / "acceptance.json"), "--request", str(directory / "request.json")],
                              text=True, capture_output=True, timeout=15)

    def test_cli_complete_pending_and_rejected_inputs_without_file_mutations(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "acceptance.json").write_text(json.dumps(self.record), encoding="utf-8")
            for setup, code, status in [(request()["setupAccount"], 0, "CHAIN_BOOTSTRAP_PLAN_PREPARED"),
                                        (None, 2, "CHAIN_BOOTSTRAP_PLAN_INPUTS_PENDING")]:
                self.request["setupAccount"] = setup
                (root / "request.json").write_text(json.dumps(self.request), encoding="utf-8")
                before = {f.name: f.read_bytes() for f in root.iterdir()}
                result = self.cli(root)
                self.assertEqual(result.returncode, code, result.stderr)
                self.assertEqual(json.loads(result.stdout)["status"], status)
                self.assertEqual(result.stderr, "")
                self.assertEqual(before, {f.name: f.read_bytes() for f in root.iterdir()})
            self.request["privateKey"] = "SENSITIVE_SENTINEL"
            (root / "request.json").write_text(json.dumps(self.request), encoding="utf-8")
            result = self.cli(root)
            self.assertEqual(result.returncode, 1)
            self.assertEqual(json.loads(result.stderr)["reason"], "REQUEST_FIELDS_MISMATCH")
            self.assertNotIn("SENSITIVE_SENTINEL", result.stdout + result.stderr)
            self.assertEqual(result.stdout, "")

    def test_cli_missing_file_and_usage_errors_are_sanitized(self):
        with tempfile.TemporaryDirectory() as directory:
            result = self.cli(Path(directory))
            self.assertEqual(result.returncode, 1)
            self.assertNotIn(directory, result.stderr)
        result = subprocess.run([sys.executable, "-B", str(SCRIPT), "--private-key", "SENSITIVE_SENTINEL"],
                                capture_output=True, text=True, timeout=15)
        self.assertEqual(result.returncode, 1)
        self.assertNotIn("SENSITIVE_SENTINEL", result.stdout + result.stderr)

    def test_example_is_unfunded_and_requests_no_side_effect_capabilities(self):
        example = job.read_json(SCRIPT.with_name("chain-bootstrap-request.example.json"))
        result = job.prepare(self.record, example)
        self.assertIsNone(result["context"]["setupAccount"])
        tree = ast.parse(SCRIPT.read_text(encoding="utf-8"), feature_version=(3, 9))
        imported = {n.names[0].name for n in ast.walk(tree) if isinstance(n, ast.Import)}
        self.assertFalse(imported & {"subprocess", "socket", "requests", "boto3", "os"})


if __name__ == "__main__":
    unittest.main()
