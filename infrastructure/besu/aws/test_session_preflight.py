import copy
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch

ROOT = Path(__file__).parent
spec = importlib.util.spec_from_file_location("session_preflight", ROOT/"session-preflight.py")
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
ACCEPTED = json.loads((ROOT/"besu-v2-image-acceptance.json").read_text())

class SessionPreflightTests(unittest.TestCase):
    def test_accepted_image_is_digest_bound(self):
        self.assertEqual(m.acceptance(ACCEPTED), ACCEPTED["imageReference"])

    def test_invalid_acceptance_boundaries_refused(self):
        for field, value in (
            ("chainStartupAllowed", True), ("mintEnabled", True),
            ("version1MustRetain", False), ("status", "PENDING")):
            with self.subTest(field=field):
                changed = copy.deepcopy(ACCEPTED)
                changed[field] = value
                with self.assertRaises(RuntimeError):
                    m.acceptance(changed)
        changed = copy.deepcopy(ACCEPTED)
        changed["scan"]["status"] = "PENDING"
        with self.assertRaises(RuntimeError):
            m.acceptance(changed)

    def test_tag_only_or_foreign_image_refused(self):
        for reference in ("hyperledger/besu:latest",
                          ACCEPTED["imageReference"].replace("640237069320","111111111111")):
            changed = copy.deepcopy(ACCEPTED)
            changed["imageReference"] = reference
            with self.assertRaises(RuntimeError):
                m.acceptance(changed)

    def test_missing_cloud_tools_prevent_account_call(self):
        runner = Mock()
        with self.assertRaisesRegex(RuntimeError, "MISSING_CLOUDSHELL_TOOLS"):
            m.cloud_tools(runner=runner, which=lambda name: None)
        runner.assert_not_called()

    def test_wrong_account_refused(self):
        with self.assertRaisesRegex(RuntimeError, "AWS_ACCOUNT_MISMATCH"):
            m.cloud_tools(runner=lambda args: "111111111111",
                          which=lambda name: "/usr/bin/"+name)

    def test_wrong_node_major_refused(self):
        runner = lambda args: "640237069320" if args[0] == "aws" else "v20.19.0"
        with self.assertRaisesRegex(RuntimeError, "SUPPORTED_NODE_REQUIRED"):
            m.cloud_tools(runner=runner, which=lambda name: "/usr/bin/"+name)

    def test_cloud_report_reuses_progress_without_exposing_private_fields(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root/"besu-v2-image-acceptance.json").write_text(json.dumps(ACCEPTED))
            (root/".stablecoins-operations-status.json").write_text(json.dumps({
                "nextAction":"Prepare AWS bootstrap",
                "recordedAtUTC":"2026-12-21",
                "privateInternalNote":"MUST_NOT_APPEAR"
            }))
            with patch.object(m,"HERE",root), \
                 patch.object(m,"PROVENANCE",root/"absent-host-file"), \
                 patch.object(m.Path,"home",return_value=root), \
                 patch.object(m,"cloud_tools",return_value={"account":"640237069320","node":"v22.24.0"}):
                result = m.inspect("cloudshell")
            self.assertEqual(result["status"],"PREREQUISITE_CHECKS_PASSED")
            self.assertEqual(result["savedNextAction"],"Prepare AWS bootstrap")
            self.assertIs(result["actionsStarted"],False)
            self.assertNotIn("MUST_NOT_APPEAR",json.dumps(result))

    def test_cloud_mode_on_host_stops_before_any_command(self):
        with tempfile.TemporaryDirectory() as directory:
            provenance = Path(directory)/"host.json"
            provenance.write_text("{}")
            with patch.object(m,"PROVENANCE",provenance), \
                 patch.object(m,"cloud_tools") as tools:
                result = m.inspect("cloudshell")
            self.assertEqual(result["status"],"WRONG_CONTEXT")
            tools.assert_not_called()

    def test_host_mode_outside_host_stops_before_any_command(self):
        with tempfile.TemporaryDirectory() as directory:
            with patch.object(m,"PROVENANCE",Path(directory)/"absent"), \
                 patch.object(m,"run") as runner:
                result = m.inspect("host")
            self.assertEqual(result["status"],"WRONG_CONTEXT")
            runner.assert_not_called()

    def test_supported_node24_accepted(self):
        runner = lambda args: "640237069320" if args[0] == "aws" else "v24.24.0"
        result = m.cloud_tools(runner=runner, which=lambda name: "/usr/bin/"+name)
        self.assertEqual(result["node"], "v24.24.0")
