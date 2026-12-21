from types import SimpleNamespace
import unittest
from unittest.mock import MagicMock, patch
from test_image_patch_ca import job

class CAResolutionTests(unittest.TestCase):
    def test_missing_python_default_uses_standard_linux_bundle(self):
        def candidate(name):
            value = MagicMock()
            value.is_file.return_value = str(name) == "/etc/ssl/certs/ca-certificates.crt"
            return value
        with patch.object(job.ssl, "get_default_verify_paths",
                          return_value=SimpleNamespace(cafile=None, openssl_cafile=None)):
            with patch.object(job, "Path", side_effect=candidate):
                self.assertEqual(job.find_build_ca(), "/etc/ssl/certs/ca-certificates.crt")

    def test_no_existing_bundle_returns_none(self):
        with patch.object(job.ssl, "get_default_verify_paths",
                          return_value=SimpleNamespace(cafile=None, openssl_cafile=None)):
            with patch.object(job, "Path") as paths:
                paths.return_value.is_file.return_value = False
                self.assertIsNone(job.find_build_ca())

    def test_python_default_has_priority(self):
        with patch.object(job.ssl, "get_default_verify_paths",
                          return_value=SimpleNamespace(cafile="/default-ca.pem", openssl_cafile=None)):
            with patch.object(job, "Path") as paths:
                paths.return_value.is_file.return_value = True
                self.assertEqual(job.find_build_ca(), "/default-ca.pem")
