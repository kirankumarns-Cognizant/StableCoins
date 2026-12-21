import hashlib
import importlib.util
from pathlib import Path
import ssl
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import MagicMock, patch

spec = importlib.util.spec_from_file_location(
    "patch_ca_job", Path(__file__).with_name("image-patch-job.py"))
job = importlib.util.module_from_spec(spec)
spec.loader.exec_module(job)

class BuildCATests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.context = Path(self.directory.name)
        self.bundle = Path(__file__).with_name("testdata").joinpath("build-ca.pem").read_bytes()
        self.source = MagicMock()
        self.source.resolve.return_value = self.source
        self.source.stat.return_value = SimpleNamespace(st_uid=0, st_mode=0o100644)
        self.source.is_file.return_value = True
        self.source.read_bytes.return_value = self.bundle
        resolver_patch = patch.object(job, "find_build_ca", return_value="/managed-ca.pem")
        resolver_patch.start()
        self.addCleanup(resolver_patch.stop)
        path_patch = patch.object(job, "Path", side_effect=lambda value:
                                 self.source if str(value) == "/managed-ca.pem"
                                 else Path(value))
        path_patch.start()
        self.addCleanup(path_patch.stop)

    def test_unicode_comments_preserved_and_certificates_validated(self):
        data = "# Certificate authority: Ångström\n".encode("utf-8") + self.bundle
        self.source.read_bytes.return_value = data
        digest = job.write_build_ca(self.context)
        self.assertEqual((self.context / "build-ca-certificates.crt").read_bytes(), data)
        self.assertEqual(digest, hashlib.sha256(data).hexdigest())

    def test_valid_bundle_copied_exactly_and_digest_recorded(self):
        digest = job.write_build_ca(self.context)
        target = self.context / "build-ca-certificates.crt"
        self.assertEqual(target.read_bytes(), self.bundle)
        self.assertEqual(digest, hashlib.sha256(self.bundle).hexdigest())
        self.assertEqual(target.stat().st_mode & 0o777, 0o644)

    def test_untrusted_owner_or_writable_bundle_refused(self):
        for uid, mode in ((1000, 0o100644), (0, 0o100664), (0, 0o100646)):
            with self.subTest(uid=uid, mode=mode):
                self.source.stat.return_value = SimpleNamespace(st_uid=uid, st_mode=mode)
                with self.assertRaisesRegex(RuntimeError, "UNTRUSTED"):
                    job.write_build_ca(self.context)
        self.assertFalse((self.context / "build-ca-certificates.crt").exists())

    def test_missing_configuration_refused(self):
        job.find_build_ca.return_value = None
        with self.assertRaisesRegex(RuntimeError, "MISSING"):
            job.write_build_ca(self.context)

    def test_invalid_bundle_and_private_key_refused(self):
        for data in (b"", b"not a certificate",
                     self.bundle + b"PRIVATE KEY"):
            with self.subTest(data_length=len(data)):
                self.source.read_bytes.return_value = data
                with self.assertRaisesRegex(RuntimeError, "INVALID"):
                    job.write_build_ca(self.context)

    def test_malformed_certificate_refused_before_write(self):
        self.source.read_bytes.return_value = (
            b"-----BEGIN CERTIFICATE-----\ninvalid\n-----END CERTIFICATE-----\n")
        with self.assertRaises((ssl.SSLError, ValueError)):
            job.write_build_ca(self.context)
        self.assertFalse((self.context / "build-ca-certificates.crt").exists())

    def test_existing_context_bundle_not_overwritten(self):
        target = self.context / "build-ca-certificates.crt"
        target.write_bytes(b"preserve")
        with self.assertRaises(FileExistsError):
            job.write_build_ca(self.context)
        self.assertEqual(target.read_bytes(), b"preserve")

if __name__ == "__main__":
    unittest.main()
