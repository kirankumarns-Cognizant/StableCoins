import hashlib
from unittest.mock import patch
"""Synthetic AWS/Docker commands; real temporary-file receipt handling."""
import ast
import copy
import importlib.util
import json
from pathlib import Path
import unittest

ROOT = Path(__file__).parent
def load(name, filename):
    spec = importlib.util.spec_from_file_location(name, ROOT / filename)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

job = load("patch_job", "image-patch-job.py")
planner = load("patch_job_plan", "image-patch-plan.py")
gate = load("patch_job_gate", "image-scan-gate.py")
BASE_BYTES = (ROOT / "runtime-policy.json").read_bytes()
POLICY_BYTES = (ROOT / "image-patch-policy.json").read_bytes()
RECIPE = (ROOT / "Dockerfile.os-patched").read_bytes()
PLAN = planner.patch_plan(BASE_BYTES, POLICY_BYTES, RECIPE)
REVISION = "1" * 40
CONFIG = "sha256:" + "c" * 64
DIGEST = "sha256:" + "d" * 64
CID = "e" * 64

class FakeCommands:
    def __init__(self):
        self.calls = []
        self.events = []
        self.present = False
        self.push_error = False
        self.scan_error = None
        self.copy_error = False
        self.lookup_failure = "ImageNotFound"
        self.found_registry = job.ACCOUNT
        self.manifest_config = CONFIG
        self.account = job.ACCOUNT
        self.registry = {"registryId": job.ACCOUNT,
                         "scanningConfiguration": {"scanType": "BASIC"}}
        self.repository = {
            "registryId": job.ACCOUNT, "repositoryName": job.REPOSITORY,
            "repositoryUri": job.REGISTRY + "/" + job.REPOSITORY,
            "imageTagMutability": "IMMUTABLE",
            "imageScanningConfiguration": {"scanOnPush": True}}
        self.base = {
            "Id": PLAN["baseConfigDigest"], "Os": "linux", "Architecture": "amd64",
            "RootFS": {"Layers": ["sha256:" + "a" * 64]},
            "Config": {"User": "root", "Entrypoint": ["besu-entry.sh"],
                       "Cmd": None, "WorkingDir": "/opt/besu",
                       "Env": ["JAVA_HOME=/opt/java/openjdk"], "Labels": {}}}
        self.build_labels = {
            "org.stablecoins.patch.inputs": PLAN["inputDigest"],
            "org.stablecoins.base.config": PLAN["baseConfigDigest"],
            "org.stablecoins.base.reference": PLAN["baseImage"],
            "org.stablecoins.patch.recipe": PLAN["dockerfileSha256"],
            "org.stablecoins.build.source.revision": REVISION}
        self.candidate = copy.deepcopy(self.base)
        self.candidate["Id"] = CONFIG
        self.candidate["RootFS"]["Layers"].append("sha256:" + "b" * 64)
        self.candidate["Config"]["User"] = "1000:1000"
        self.candidate["Config"]["Labels"] = {
            **self.build_labels,
            "org.stablecoins.image.stage": "CANDIDATE_NOT_STARTUP_APPROVAL",
            "org.stablecoins.ubuntu.snapshot": PLAN["snapshot"]}
        self.packages = (
            "perl-base\t5.38.2-3.2ubuntu0.9\tperl\t5.38.2-3.2ubuntu0.9\n"
            "libc6:amd64\t2.39-0ubuntu8.10\tglibc\t2.39-0ubuntu8.10\n").encode()
        self.os_data = b'ID=ubuntu\nVERSION_ID="24.04"\n'
        self.manifest = (("f" * 64) + "  /opt/besu/bin/besu\n").encode()
        self.created = 0
        self.removed = 0
        self.scan = {
            "registryId": job.ACCOUNT, "repositoryName": job.REPOSITORY,
            "imageId": {"imageDigest": DIGEST},
            "imageScanStatus": {"status": "COMPLETE"},
            "imageScanFindings": {"imageScanCompletedAt": "2026-12-20T20:00:00Z",
                                 "findingSeverityCounts": {}}}

    def emit(self, status, **values):
        self.events.append({"status": status, **values})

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
                if not self.present:
                    return json.dumps({"images": [], "failures": [
                        {"failureCode": self.lookup_failure}]})
                return json.dumps({"images": [{
                    "registryId": self.found_registry,
                    "repositoryName": job.REPOSITORY,
                    "imageId": {"imageDigest": DIGEST},
                    "imageManifest": json.dumps({
                        "config": {"digest": self.manifest_config}})}],
                    "failures": []})
            if action == ("ecr", "get-login-password"):
                return "synthetic-patch-password"
            if action == ("ecr", "describe-image-scan-findings"):
                if self.scan_error:
                    raise self.scan_error
                return json.dumps(self.scan)
        if args[0] == "docker":
            assert args[1] == "--config"
            assert Path(args[2]).stat().st_mode & 0o777 == 0o700
            action = args[3]
            if action in ("login", "pull", "tag"):
                return ""
            if args[3:5] == ["image", "inspect"]:
                return json.dumps([self.base if args[5] == PLAN["baseImage"]
                                   else self.candidate])
            if action == "build":
                context = Path(args[-1])
                assert {p.name for p in context.iterdir()} == {
                    "Dockerfile", "build-ca-certificates.crt"}
                ca = context / "build-ca-certificates.crt"
                assert ca.is_file() and not ca.is_symlink()
                data = ca.read_bytes()
                assert b"-----BEGIN CERTIFICATE-----" in data
                assert b"PRIVATE KEY" not in data
                verifier = job.ssl.SSLContext(job.ssl.PROTOCOL_TLS_CLIENT)
                certificates = job.re.findall(
                    b"-----BEGIN CERTIFICATE-----.*?-----END CERTIFICATE-----",
                    data, job.re.DOTALL)
                verifier.load_verify_locations(
                    cadata=b"\n".join(certificates).decode("ascii"))
                assert verifier.cert_store_stats()["x509_ca"] > 0
                assert (context / "Dockerfile").read_bytes() == RECIPE
                assert "--pull=false" in args
                labels = dict(args[i + 1].split("=", 1)
                              for i, value in enumerate(args) if value == "--label")
                assert labels == self.build_labels
                return ""
            if action == "create":
                assert "--read-only" in args
                assert args[args.index("--network") + 1] == "none"
                assert args[args.index("--entrypoint") + 1] == "/bin/true"
                self.created += 1
                return CID
            if action == "inspect":
                return json.dumps([{"State": {
                    "Status": "created", "Running": False,
                    "StartedAt": "0001-01-01T00:00:00Z"}}])
            if action == "cp":
                if self.copy_error:
                    raise RuntimeError("SYNTHETIC_COPY_FAILURE")
                source, target = args[-2:]
                if source.endswith("/package-inventory.tsv"):
                    data = self.packages
                elif source.endswith("/besu-jre-files.sha256"):
                    data = self.manifest
                elif source.endswith("/os-release"):
                    data = self.os_data
                else:
                    raise AssertionError(source)
                Path(target).write_bytes(data)
                return ""
            if action == "rm":
                assert "--volumes" in args and args[-1] == CID
                assert "--force" not in args
                self.removed += 1
                return CID
            if action == "push":
                self.present = True
                if self.push_error:
                    raise RuntimeError("SYNTHETIC_PUSH_OUTCOME_LOST")
                return ""
        raise AssertionError("Unexpected command: " + repr(args))

class PatchJobTests(unittest.TestCase):
    def setUp(self):
        self.fake = FakeCommands()
        def prepare_ca(context):
            data = (ROOT / "testdata/build-ca.pem").read_bytes()
            target = Path(context) / "build-ca-certificates.crt"
            with target.open("xb") as stream:
                stream.write(data)
            target.chmod(0o644)
            return hashlib.sha256(data).hexdigest()
        ca_patch = patch.object(job, "write_build_ca", side_effect=prepare_ca)
        ca_patch.start()
        self.addCleanup(ca_patch.stop)

    def execute(self, revision=REVISION, build_id=job.PROJECT + ":unit"):
        return job.build_and_scan(
            BASE_BYTES, POLICY_BYTES, RECIPE, revision, gate.assess_scan,
            self.fake.run, self.fake.emit, build_id=build_id)

    def actions(self):
        return [call[0][3] for call in self.fake.calls if call[0][0] == "docker"]

    def test_fresh_candidate_build_receipts_credentials_and_gate(self):
        result = self.execute()
        self.assertFalse(result["reused"])
        self.assertEqual(result["configDigest"], CONFIG)
        self.assertEqual(result["imageDigest"], DIGEST)
        self.assertEqual(result["inventory"]["perlBaseVersion"], "5.38.2-3.2ubuntu0.9")
        self.assertFalse(result["chainStartupAllowed"])
        self.assertFalse(result["mintEnabled"])
        self.assertEqual(self.actions().count("build"), 1)
        self.assertEqual(self.actions().count("push"), 1)
        self.assertNotIn("run", self.actions())
        self.assertNotIn("start", self.actions())
        self.assertEqual(self.fake.created, self.fake.removed)
        login = next(c for c in self.fake.calls
                     if c[0][0] == "docker" and c[0][3] == "login")
        self.assertEqual(login[1], "synthetic-patch-password\n")
        self.assertTrue(all("synthetic-patch-password" not in arg
                            for c in self.fake.calls for arg in c[0]))
        self.assertNotIn("synthetic-patch-password", json.dumps(self.fake.events))

    def test_cached_candidate_reused_with_original_build_revision(self):
        self.fake.present = True
        newer_revision = "2" * 40
        result = self.execute(revision=newer_revision)
        self.assertTrue(result["reused"])
        self.assertEqual(result["artifactBuildRevision"], REVISION)
        self.assertEqual(result["sourceRevision"], newer_revision)
        self.assertNotIn("build", self.actions())
        self.assertNotIn("push", self.actions())
        self.assertEqual(self.fake.created, self.fake.removed)

    def test_invalid_execution_context_stops_before_aws(self):
        for kwargs in ({"build_id": ""}, {"build_id": "wrong:unit"}, {"revision": "main"}):
            with self.subTest(kwargs=kwargs):
                with self.assertRaises(RuntimeError):
                    self.execute(**kwargs)
        self.assertEqual(self.fake.calls, [])

    def test_wrong_account_or_repository_configuration_refused(self):
        cases = [
            lambda f: setattr(f, "account", "000000000000"),
            lambda f: f.registry["scanningConfiguration"].update(scanType="ENHANCED"),
            lambda f: f.repository.update(repositoryUri="wrong"),
            lambda f: f.repository.update(imageTagMutability="MUTABLE"),
            lambda f: f.repository["imageScanningConfiguration"].update(scanOnPush=False)]
        for change in cases:
            self.fake = FakeCommands()
            change(self.fake)
            with self.subTest(change=change):
                with self.assertRaises(RuntimeError):
                    self.execute()
                self.assertEqual(self.actions(), [])

    def test_base_identity_drift_never_builds(self):
        self.fake.base["Id"] = "sha256:" + "9" * 64
        with self.assertRaisesRegex(RuntimeError, "BASE_IMAGE_IDENTITY_MISMATCH"):
            self.execute()
        self.assertNotIn("build", self.actions())
        self.assertNotIn("push", self.actions())

    def test_candidate_configuration_layers_and_provenance_checked(self):
        changes = [
            lambda c: c["Config"].update(User="root"),
            lambda c: c.update(Architecture="arm64"),
            lambda c: c["Config"].update(Entrypoint=["unexpected"]),
            lambda c: c["Config"].update(Env=["unexpected"]),
            lambda c: c["RootFS"].update(Layers=["sha256:" + "9" * 64]),
            lambda c: c["Config"]["Labels"].update({"org.stablecoins.patch.inputs": "wrong"})]
        for change in changes:
            self.fake = FakeCommands()
            change(self.fake.candidate)
            with self.subTest(change=change):
                with self.assertRaises(RuntimeError):
                    self.execute()
                self.assertNotIn("push", self.actions())

    def test_bad_receipts_stop_publication_and_remove_container(self):
        changes = [
            lambda f: setattr(f, "packages", f.packages.replace(b"ubuntu0.9", b"ubuntu0.6")),
            lambda f: setattr(f, "packages", b"invalid\n"),
            lambda f: setattr(f, "os_data", b'ID=ubuntu\nVERSION_ID="26.04"\n'),
            lambda f: setattr(f, "manifest", b"invalid\n"),
            lambda f: setattr(f, "copy_error", True)]
        for change in changes:
            self.fake = FakeCommands()
            change(self.fake)
            with self.subTest(change=change):
                with self.assertRaises(RuntimeError):
                    self.execute()
                self.assertNotIn("push", self.actions())
                self.assertEqual(self.fake.created, 1)
                self.assertEqual(self.fake.removed, 1)

    def test_foreign_or_mismatched_cached_image_not_overwritten(self):
        for field, value in (("found_registry", "000000000000"),
                             ("manifest_config", "sha256:" + "9" * 64)):
            self.fake = FakeCommands()
            self.fake.present = True
            setattr(self.fake, field, value)
            with self.subTest(field=field):
                with self.assertRaises(RuntimeError):
                    self.execute()
                self.assertNotIn("build", self.actions())
                self.assertNotIn("push", self.actions())

    def test_lookup_error_not_treated_as_missing_image(self):
        self.fake.lookup_failure = "OtherFailure"
        with self.assertRaisesRegex(RuntimeError, "LOOKUP_UNCONFIRMED"):
            self.execute()
        self.assertEqual(self.actions(), [])

    def test_lost_push_recovers_without_second_build_or_push(self):
        self.fake.push_error = True
        with self.assertRaisesRegex(RuntimeError, "PUSH_OUTCOME_LOST"):
            self.execute()
        self.fake.calls.clear()
        self.fake.push_error = False
        self.assertTrue(self.execute()["reused"])
        self.assertNotIn("build", self.actions())
        self.assertNotIn("push", self.actions())

    def test_findings_and_scan_permission_errors_fail_closed(self):
        self.fake.present = True
        self.fake.scan["imageScanFindings"]["findingSeverityCounts"] = {"LOW": 1}
        with self.assertRaisesRegex(RuntimeError, "FINDINGS_REQUIRE_REVIEW"):
            self.execute()
        self.fake = FakeCommands()
        self.fake.present = True
        self.fake.scan_error = RuntimeError("An error occurred (AccessDeniedException)")
        with self.assertRaisesRegex(RuntimeError, "AccessDenied"):
            self.execute()
        queries = [c for c in self.fake.calls
                   if c[0][0] == "aws" and c[0][1:3] == ("ecr", "describe-image-scan-findings")]
        self.assertEqual(len(queries), 1)
        self.assertFalse(any("start-image-scan" in c[0] for c in self.fake.calls))

    def test_python39_source_compatibility(self):
        ast.parse((ROOT / "image-patch-job.py").read_text(), feature_version=(3, 9))

if __name__ == "__main__":
    unittest.main()
