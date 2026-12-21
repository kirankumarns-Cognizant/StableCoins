import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location(
    "scan_readiness", Path(__file__).with_name("image-scan-readiness.py"))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
COMPLETE = {"imageScanStatus": {"status": "COMPLETE"}}

class FakeTime:
    def __init__(self):
        self.now = 0
        self.sleeps = []
    def clock(self):
        return self.now
    def sleep(self, seconds):
        self.sleeps.append(seconds)
        self.now += seconds

class ScanReadinessTests(unittest.TestCase):
    def setUp(self):
        self.time = FakeTime()
        self.calls = []

    def wait(self, query, **kwargs):
        return module.wait_for_scan(query, clock=self.time.clock,
                                    sleeper=self.time.sleep, **kwargs)

    def test_complete_returned_without_sleep(self):
        def query(timeout):
            self.calls.append(timeout)
            return COMPLETE
        self.assertIs(self.wait(query), COMPLETE)
        self.assertEqual(self.calls, [30])
        self.assertEqual(self.time.sleeps, [])

    def test_missing_pending_then_complete(self):
        responses = iter([
            RuntimeError("An error occurred (ScanNotFoundException) when calling DescribeImageScanFindings"),
            {"imageScanStatus": {"status": "PENDING"}},
            {"imageScanStatus": {"status": "IN_PROGRESS"}},
            COMPLETE])
        def query(timeout):
            self.calls.append(timeout)
            value = next(responses)
            if isinstance(value, Exception):
                raise value
            return value
        self.assertIs(self.wait(query, timeout=60), COMPLETE)
        self.assertEqual(len(self.calls), 4)
        self.assertEqual(self.time.sleeps, [5, 5, 5])

    def test_permission_failure_is_not_retried(self):
        error = RuntimeError("An error occurred (AccessDeniedException); prior (ScanNotFoundException)")
        def query(timeout):
            self.calls.append(timeout)
            raise error
        with self.assertRaises(RuntimeError) as raised:
            self.wait(query)
        self.assertIs(raised.exception, error)
        self.assertEqual(len(self.calls), 1)
        self.assertEqual(self.time.sleeps, [])

    def test_unknown_command_failure_is_not_retried(self):
        def query(timeout):
            self.calls.append(timeout)
            raise RuntimeError("COMMAND_FAILED")
        with self.assertRaisesRegex(RuntimeError, "COMMAND_FAILED"):
            self.wait(query)
        self.assertEqual(len(self.calls), 1)
        self.assertEqual(self.time.sleeps, [])

    def test_terminal_and_malformed_states_refused(self):
        reports = [None, {}, {"imageScanStatus": []}]
        reports += [{"imageScanStatus": {"status": status}} for status in
                    ("FAILED", "UNSUPPORTED_IMAGE", "FINDINGS_UNAVAILABLE", "ACTIVE", None)]
        for report in reports:
            with self.subTest(report=report):
                with self.assertRaises(module.ScanReadinessError):
                    self.wait(lambda timeout: report)
        self.assertEqual(self.time.sleeps, [])

    def test_readiness_deadline_is_bounded(self):
        def query(timeout):
            self.calls.append(timeout)
            raise RuntimeError("An error occurred (ScanNotFoundException)")
        with self.assertRaisesRegex(module.ScanReadinessError, "DEADLINE"):
            self.wait(query, timeout=12, interval=5)
        self.assertEqual(self.calls, [12, 7, 2])
        self.assertEqual(self.time.sleeps, [5, 5, 2])
        self.assertEqual(self.time.now, 12)

    def test_late_complete_response_does_not_bypass_deadline(self):
        def query(timeout):
            self.time.now += 20
            return COMPLETE
        with self.assertRaisesRegex(module.ScanReadinessError, "DEADLINE"):
            self.wait(query, timeout=10)

    def test_invalid_limits_refused_before_query(self):
        def query(timeout):
            self.fail("Query must not run")
        for options in (
            {"timeout": 0}, {"timeout": -1}, {"timeout": True},
            {"timeout": float("inf")}, {"timeout": float("nan")},
            {"interval": 0}, {"interval": "5"}):
            with self.subTest(options=options):
                with self.assertRaisesRegex(module.ScanReadinessError, "LIMIT_INVALID"):
                    self.wait(query, **options)

if __name__ == "__main__":
    unittest.main()
