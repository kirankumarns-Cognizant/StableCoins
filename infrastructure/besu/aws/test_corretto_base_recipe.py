import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).parent
RECIPE = (ROOT / "Dockerfile.corretto-expat-patched").read_text()

class CorrettoRecipeTests(unittest.TestCase):
    def test_manifest_covers_nested_hidden_and_spaced_files_without_find(self):
        function = next(line.strip().rstrip(chr(92)).strip()
                        for line in RECIPE.splitlines()
                        if "java_file_manifest() {" in line)
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            files = [root / "java", root / ".hidden", root / "nested dir/file name"]
            for i, path in enumerate(files):
                path.parent.mkdir(exist_ok=True)
                path.write_bytes(("content-" + str(i)).encode())
            (root / "linked-file").symlink_to(files[0])
            (root / "empty-directory").mkdir()
            command = ("export LC_ALL=C; shopt -s globstar dotglob nullglob;\n"
                       + function + "\njava_file_manifest")
            result = subprocess.run(
                ["/bin/bash", "--noprofile", "--norc", "-euo", "pipefail", "-c", command],
                env={**os.environ, "JAVA_ROOT": str(root)},
                capture_output=True, text=True, check=True, timeout=5)
            expected = sorted(
                hashlib.sha256(path.read_bytes()).hexdigest() + "  " + str(path)
                for path in files)
            self.assertEqual(result.stdout.splitlines(), expected)

    def test_full_run_block_has_valid_bash_syntax(self):
        lines = RECIPE.splitlines()
        start = next(i for i, line in enumerate(lines) if line.startswith("RUN "))
        fragments = []
        for i in range(start, len(lines)):
            line = lines[i][4:] if i == start else lines[i]
            continued = line.rstrip().endswith(chr(92))
            fragments.append(line.rstrip()[:-1] if continued else line)
            if not continued:
                break
        subprocess.run(["/bin/bash", "-n"], input=" ".join(fragments),
                       text=True, check=True, timeout=5)

    def test_policy_hash_and_preservation_checks_remain(self):
        policy = json.loads((ROOT / "corretto-expat-patch-policy.json").read_text())
        self.assertEqual(hashlib.sha256(RECIPE.encode()).hexdigest(),
                         policy["dockerfileSha256"])
        self.assertNotIn('find "$JAVA_ROOT"', RECIPE)
        self.assertIn("cmp /tmp/java-before.sha256 /tmp/java-after.sha256", RECIPE)
        self.assertIn("cmp /tmp/packages-before.txt /tmp/packages-after.txt", RECIPE)
        self.assertIn("install -y expat-2.11.0-1.amzn2023.0.2.x86_64", RECIPE)
