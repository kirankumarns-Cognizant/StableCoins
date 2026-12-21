import copy
from datetime import datetime, timezone
import hashlib
import importlib.util
import json
from pathlib import Path
import unittest

ROOT = Path(__file__).parent
spec = importlib.util.spec_from_file_location("patch_plan_module", ROOT / "image-patch-plan.py")
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
BASE = (ROOT / "runtime-policy.json").read_bytes()
POLICY = json.loads((ROOT / "image-patch-policy.json").read_bytes())
RECIPE = (ROOT / "Dockerfile.os-patched").read_bytes()
NOW = datetime(2026, 12, 20, 23, 0, tzinfo=timezone.utc)

class PatchPlanTests(unittest.TestCase):
    def evaluate(self, policy=None, recipe=None, base=None):
        return module.patch_plan(
            BASE if base is None else base,
            json.dumps(POLICY if policy is None else policy).encode(),
            RECIPE if recipe is None else recipe, now=NOW)

    def rehashed(self, recipe):
        policy = copy.deepcopy(POLICY)
        policy["dockerfileSha256"] = hashlib.sha256(recipe).hexdigest()
        return policy

    def test_valid_plan_keeps_runtime_disabled(self):
        result = self.evaluate()
        self.assertEqual(result["status"], "OS_PATCH_PLAN_VALIDATED")
        self.assertEqual(result["baseImage"], json.loads(BASE)["candidateImage"]["reference"])
        self.assertEqual(result["runtimeUser"], "1000:1000")
        self.assertFalse(result["chainStartupAllowed"])
        self.assertFalse(result["mintEnabled"])
        self.assertRegex(result["tag"], r"^patched-[a-f0-9]{64}$")

    def test_changed_base_bytes_rejected(self):
        with self.assertRaisesRegex(module.PatchRefusal, "BASE_POLICY_HASH_MISMATCH"):
            self.evaluate(base=BASE + b"\n")

    def test_changed_recipe_bytes_rejected(self):
        with self.assertRaisesRegex(module.PatchRefusal, "RECIPE_HASH_MISMATCH"):
            self.evaluate(recipe=RECIPE + b"\n")

    def test_schema_and_enabled_flags_rejected(self):
        for key, value in (("schemaVersion", True), ("chainStartupAllowed", True),
                           ("mintEnabled", True), ("classification", "OTHER")):
            policy = copy.deepcopy(POLICY)
            policy[key] = value
            with self.subTest(key=key):
                with self.assertRaises(module.PatchRefusal):
                    self.evaluate(policy=policy)
        policy = copy.deepcopy(POLICY)
        policy["unexpectedOverride"] = True
        with self.assertRaises(module.PatchRefusal):
            self.evaluate(policy=policy)

    def test_invalid_and_future_snapshots_rejected(self):
        for snapshot in ("latest", "20261301T000000Z", "20300101T000000Z"):
            policy = copy.deepcopy(POLICY)
            policy["snapshot"] = snapshot
            with self.subTest(snapshot=snapshot):
                with self.assertRaisesRegex(module.PatchRefusal, "SNAPSHOT"):
                    self.evaluate(policy=policy)

    def test_wrong_platform_user_or_patch_minimum_rejected(self):
        for key, value in (("ubuntuRelease", "26.04"), ("runtimeUser", "0:0"),
                           ("minimumPerlBaseVersion", "5.38.2-3.2ubuntu0.8")):
            policy = copy.deepcopy(POLICY)
            policy[key] = value
            with self.subTest(key=key):
                with self.assertRaises(module.PatchRefusal):
                    self.evaluate(policy=policy)

    def test_different_base_candidate_rejected_even_with_updated_hash(self):
        base = json.loads(BASE)
        base["candidateImage"]["version"] = "26.12.0"
        encoded = json.dumps(base).encode()
        policy = copy.deepcopy(POLICY)
        policy["basePolicySha256"] = hashlib.sha256(encoded).hexdigest()
        with self.assertRaisesRegex(module.PatchRefusal, "BASE_CANDIDATE_INVALID"):
            self.evaluate(policy=policy, base=encoded)

    def test_rehashed_recipe_still_must_preserve_safety_contract(self):
        changes = [
            (b"USER 1000:1000", b"USER 0:0"),
            (b'["/bin/bash", "-euo", "pipefail", "-c"]', b'["/bin/sh", "-c"]'),
            (b"cmp /tmp/stablecoins-before.sha256 /tmp/stablecoins-after.sha256", b":"),
            (b"https://snapshot.ubuntu.com/", b"https://archive.ubuntu.com/"),
            (b"apt-get upgrade", b"apt-get upgrade --allow-unauthenticated"),
        ]
        for old, new in changes:
            recipe = RECIPE.replace(old, new)
            self.assertNotEqual(recipe, RECIPE)
            with self.subTest(change=old):
                with self.assertRaises(module.PatchRefusal):
                    self.evaluate(policy=self.rehashed(recipe), recipe=recipe)

    def test_shell_syntax_is_checked_without_execution(self):
        recipe = RECIPE.replace(b"while IFS= read -r uri; do",
                                b"while IFS= read -r uri; done")
        self.assertNotEqual(recipe, RECIPE)
        with self.assertRaisesRegex(module.PatchRefusal, "BASH_SYNTAX_INVALID"):
            self.evaluate(policy=self.rehashed(recipe), recipe=recipe)

    def test_policy_formatting_does_not_change_immutable_tag(self):
        first = self.evaluate()
        second = module.patch_plan(BASE, json.dumps(POLICY, indent=4, sort_keys=True).encode(),
                                   RECIPE, now=NOW)
        self.assertEqual(first["tag"], second["tag"])

if __name__ == "__main__":
    unittest.main()
