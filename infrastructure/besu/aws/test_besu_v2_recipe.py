import hashlib
import json
from pathlib import Path
import re
import unittest

ROOT = Path(__file__).parent
RECIPE = (ROOT / "Dockerfile.besu-v2").read_text()
POLICY = json.loads((ROOT / "besu-v2-image-policy.json").read_text())

class BesuVersion2RecipeTests(unittest.TestCase):
    def test_recipe_hash_and_immutable_private_sources(self):
        self.assertEqual(hashlib.sha256(RECIPE.encode()).hexdigest(),
                         POLICY["dockerfileSha256"])
        prefix = "640237069320.dkr.ecr.us-west-2.amazonaws.com/stablecoins-test/besu-runtime@sha256:"
        for key in ("applicationSource", "runtimeBase"):
            self.assertTrue(POLICY[key].startswith(prefix))
            self.assertRegex(POLICY[key][len(prefix):], r"^[a-f0-9]{64}$")
        self.assertNotEqual(POLICY["applicationSource"], POLICY["runtimeBase"])
        sources = [line for line in RECIPE.splitlines() if line.startswith("FROM ")]
        self.assertEqual(sources, [
            "FROM " + POLICY["applicationSource"] + " AS besu_source",
            "FROM " + POLICY["runtimeBase"]])

    def test_only_besu_application_is_copied_without_build_execution(self):
        instructions = [line.strip() for line in RECIPE.splitlines()]
        copies = [line for line in instructions if line.startswith(("COPY ", "ADD "))]
        self.assertEqual(copies, ["COPY --from=besu_source /opt/besu /opt/besu"])
        forbidden = {"RUN", "ONBUILD", "ADD"}
        self.assertFalse(any(line.split()[0].upper() in forbidden
                             for line in instructions if line))

    def test_nonroot_vendor_entrypoint_and_help_default(self):
        lines = RECIPE.splitlines()
        self.assertIn("USER 1000:1000", lines)
        entrypoints = [json.loads(s[len("ENTRYPOINT "):])
                       for s in lines if s.startswith("ENTRYPOINT ")]
        commands = [json.loads(s[len("CMD "):])
                    for s in lines if s.startswith("CMD ")]
        self.assertEqual(entrypoints, [["/opt/besu/bin/besu-entry.sh"]])
        self.assertEqual(commands, [["--help"]])
        self.assertIn("WORKDIR /opt/besu", lines)

    def test_new_runtime_java_home_is_inherited(self):
        self.assertNotIn("ENV JAVA_HOME", RECIPE)
        self.assertNotIn("/opt/java/openjdk", RECIPE)
        self.assertIn('ENV PATH="/opt/besu/bin:${PATH}"', RECIPE)
        self.assertIn("BESU_USING_JEMALLOC=false", RECIPE)

    def test_version1_retention_and_startup_gates_remain(self):
        self.assertIs(POLICY["version1MustRetain"], True)
        self.assertIs(POLICY["chainStartupAllowed"], False)
        self.assertIs(POLICY["mintEnabled"], False)
        self.assertEqual(POLICY["scanAcceptance"], "PENDING")
        self.assertEqual(POLICY["nativeCompatibility"], "PENDING")
