"""Bounded observation of an existing ECR scan. Never starts a scan."""
import math
import re
import time

class ScanReadinessError(RuntimeError):
    pass

def wait_for_scan(query, timeout=330, interval=5,
                  clock=time.monotonic, sleeper=time.sleep):
    for value in (timeout, interval):
        if type(value) not in (int, float) or not math.isfinite(value) or value <= 0:
            raise ScanReadinessError("SCAN_WAIT_LIMIT_INVALID")
    deadline = clock() + timeout
    while True:
        remaining = deadline - clock()
        if remaining <= 0:
            raise ScanReadinessError("SCAN_READINESS_DEADLINE")
        try:
            report = query(min(30, remaining))
        except RuntimeError as error:
            match = re.search(r"An error occurred \(([^)]+)\)", str(error))
            if not match or match.group(1) != "ScanNotFoundException":
                raise
        else:
            if clock() >= deadline:
                raise ScanReadinessError("SCAN_READINESS_DEADLINE")
            if not isinstance(report, dict):
                raise ScanReadinessError("SCAN_RESPONSE_INVALID")
            status = report.get("imageScanStatus")
            if not isinstance(status, dict):
                raise ScanReadinessError("SCAN_RESPONSE_INVALID")
            status = status.get("status")
            if status == "COMPLETE":
                return report
            if status not in ("IN_PROGRESS", "PENDING"):
                raise ScanReadinessError("SCAN_STATUS_NOT_ACCEPTABLE: " + str(status))
        remaining = deadline - clock()
        if remaining <= 0:
            raise ScanReadinessError("SCAN_READINESS_DEADLINE")
        sleeper(min(interval, remaining))
