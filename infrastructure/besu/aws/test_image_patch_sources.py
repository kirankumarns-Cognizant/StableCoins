import hashlib
import importlib.util
import json
from pathlib import Path
import shlex
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).parent
RECIPE = (ROOT / "Dockerfile.os-patched").read_text()
spec = importlib.util.spec_from_file_location("source_plan", ROOT / "image-patch-plan.py")
planner = importlib.util.module_from_spec(spec)
spec.loader.exec_module(planner)

class SnapshotSourceTests(unittest.TestCase):
    def test_only_four_date_pinned_signed_sources_are_declared(self):
        line = next(s for s in RECIPE.splitlines()
                    if "> /tmp/stablecoins-snapshot.list;" in s)
        entries = [s for s in shlex.split(line.rstrip().rstrip(chr(92)).rstrip()) if s.startswith("deb [")]
        self.assertEqual(len(entries), 4)
        for suite, entry in zip(
                ("noble", "noble-updates", "noble-backports", "noble-security"),
                entries):
            self.assertEqual(entry,
                "deb [arch=amd64 signed-by=/usr/share/keyrings/ubuntu-archive-keyring.gpg snapshot=no] "
                "https://snapshot.ubuntu.com/ubuntu/20261220T190000Z/ "
                + suite + " main restricted universe multiverse")

    def test_every_apt_operation_uses_isolated_sources_without_running_apt(self):
        function = next(s.strip().rstrip(chr(92)).strip()
                        for s in RECIPE.splitlines() if "apt-get() {" in s)
        self.assertEqual(function.count("/usr/bin/apt-get"), 1)
        with tempfile.TemporaryDirectory() as directory:
            fake = Path(directory) / "fake-apt"
            fake.write_text("#!/bin/sh\nprintf '%s\\n' \"$@\"\n")
            fake.chmod(0o700)
            isolated = function.replace("/usr/bin/apt-get", shlex.quote(str(fake)))
            for action in ("update", "indextargets", "install", "upgrade", "clean"):
                with self.subTest(action=action):
                    result = subprocess.run(
                        ["/bin/bash", "--noprofile", "--norc", "-c",
                         isolated + "\napt-get " + action],
                        capture_output=True, text=True, check=True, timeout=5)
                    self.assertEqual(result.stdout.splitlines(), [
                        "-o", "Dir::Etc::sourcelist=/tmp/stablecoins-snapshot.list",
                        "-o", "Dir::Etc::sourceparts=-", action])

    def test_removing_source_isolation_is_rejected_even_after_rehash(self):
        altered = RECIPE.replace("Dir::Etc::sourceparts=-", "Dir::Etc::sourceparts=default")
        policy = json.loads((ROOT / "image-patch-policy.json").read_bytes())
        policy["dockerfileSha256"] = hashlib.sha256(altered.encode()).hexdigest()
        with self.assertRaisesRegex(RuntimeError, "CONTRACT"):
            planner.patch_plan((ROOT / "runtime-policy.json").read_bytes(),
                               json.dumps(policy).encode(), altered.encode())

    def test_existing_index_guard_and_verification_remain(self):
        self.assertIn("UNPINNED_APT_INDEX", RECIPE)
        self.assertIn("rm -rf /var/lib/apt/lists/*;", RECIPE)
        self.assertNotIn("--allow-unauthenticated", RECIPE)
        self.assertNotIn("Verify-Peer=false", RECIPE)
