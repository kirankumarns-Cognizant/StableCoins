#!/usr/bin/env python3
"""Read-only assessment of ECR Basic findings; never enables chain startup."""
import argparse
from datetime import datetime
import json
from pathlib import Path
import re

ACCOUNT = "640237069320"
REPOSITORY = "stablecoins-test/besu-runtime"
SEVERITIES = {"CRITICAL", "HIGH", "MEDIUM", "LOW", "INFORMATIONAL", "UNDEFINED"}

class ScanRefusal(RuntimeError):
    pass

def require(condition, reason):
    if not condition:
        raise ScanRefusal(reason)

def assess_scan(response, digest):
    require(isinstance(digest, str) and re.fullmatch(r"sha256:[0-9a-f]{64}", digest),
            "SCAN_EXACT_DIGEST_REQUIRED")
    require(isinstance(response, dict), "SCAN_RESPONSE_INVALID")
    require(response.get("registryId") == ACCOUNT, "SCAN_ACCOUNT_MISMATCH")
    require(response.get("repositoryName") == REPOSITORY, "SCAN_REPOSITORY_MISMATCH")
    image = response.get("imageId")
    require(isinstance(image, dict) and image.get("imageDigest") == digest,
            "SCAN_DIGEST_MISMATCH")
    status = response.get("imageScanStatus")
    require(isinstance(status, dict) and status.get("status") == "COMPLETE",
            "SCAN_NOT_COMPLETE")
    findings = response.get("imageScanFindings")
    require(isinstance(findings, dict), "SCAN_FINDINGS_MISSING")
    completed = findings.get("imageScanCompletedAt")
    require(isinstance(completed, str), "SCAN_COMPLETION_TIME_INVALID")
    try:
        parsed = datetime.fromisoformat(completed.replace("Z", "+00:00"))
    except ValueError:
        raise ScanRefusal("SCAN_COMPLETION_TIME_INVALID")
    require(parsed.tzinfo is not None, "SCAN_COMPLETION_TIME_INVALID")
    counts = findings.get("findingSeverityCounts")
    require(isinstance(counts, dict), "SCAN_COUNTS_MISSING")
    require(all(key in SEVERITIES and type(value) is int and value >= 0
                for key, value in counts.items()), "SCAN_COUNTS_INVALID")
    require(all(value == 0 for value in counts.values()), "SCAN_FINDINGS_REQUIRE_REVIEW")
    require(not findings.get("findings") and not findings.get("enhancedFindings"),
            "SCAN_FINDINGS_INCONSISTENT")
    return {"status": "ECR_BASIC_SCAN_GATE_PASSED", "registryId": ACCOUNT,
            "repositoryName": REPOSITORY, "imageDigest": digest,
            "imageScanCompletedAt": completed, "findingSeverityCounts": counts,
            "assessmentScope": "ECR_BASIC_REPORTED_FINDINGS",
            "chainStartupAllowed": False, "mintEnabled": False}

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--scan-json", required=True)
    parser.add_argument("--digest", required=True)
    args = parser.parse_args()
    try:
        result = assess_scan(json.loads(Path(args.scan_json).read_text()), args.digest)
    except (ScanRefusal, OSError, ValueError) as error:
        print(json.dumps({"status": "ECR_BASIC_SCAN_STOPPED", "reason": str(error)}))
        return 1
    print(json.dumps(result, sort_keys=True))
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
