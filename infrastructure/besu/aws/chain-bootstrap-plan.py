#!/usr/bin/env python3
"""Offline AWS chain input review. No host access, initialization or startup."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import sys

MAX_INPUT_BYTES = 65536
IMAGE_DIGEST = "sha256:ad26b3a30d9dd3fd001cac390a1a58b7c0104fd86c1ea1a5b303745980e0713c"
CONFIG_DIGEST = "sha256:dd146fe613fa591d3d7f4a0b6fae61449f968748e32c8a92891b309f2e26d6da"
APPLICATION_DIGEST = "4553b7a663af45fef923654d2c357ee7ce0a9d8f4e6ec85a0839cd6ad87dac15"
REPOSITORY = "stablecoins-test/besu-runtime"
IMAGE = "640237069320.dkr.ecr.us-west-2.amazonaws.com/" + REPOSITORY + "@" + IMAGE_DIGEST
HOST = {
    "accountId": "640237069320", "region": "us-west-2",
    "instanceId": "i-0edc4eea9a8efa5ee",
    "dataVolumeId": "vol-008eb90fe37e59666",
    "filesystemUUID": "99be4cee-b185-4471-a76c-fc5533b5c97d",
    "mountpoint": "/srv/stablecoins/besu",
    "networkId": "besu-aws", "chainId": 20261125,
}
NATIVE_REQUIREMENTS = {
    "generalTmp": "noexec",
    "nativeLibraryScratch": "separate writable executable temporary directory",
    "nativeScratchMustNotUsePersistentChainVolume": True,
}


class Refusal(RuntimeError):
    """Only fixed, nonsecret reason codes may be reported by the CLI."""


def require(value, reason):
    if not value:
        raise Refusal(reason)


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False)


def digest(value):
    return hashlib.sha256(canonical(value).encode("utf-8")).hexdigest()


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        require(key not in result, "DUPLICATE_JSON_KEY")
        result[key] = value
    return result


def invalid_constant(_value):
    raise Refusal("INVALID_JSON_CONSTANT")


def read_json(path):
    try:
        with Path(path).open("rb") as stream:
            data = stream.read(MAX_INPUT_BYTES + 1)
        require(len(data) <= MAX_INPUT_BYTES, "INPUT_TOO_LARGE")
        value = json.loads(data.decode("utf-8"), object_pairs_hook=unique_object,
                           parse_constant=invalid_constant)
        require(type(value) is dict, "JSON_OBJECT_REQUIRED")
        return value
    except (OSError, UnicodeError, ValueError, RecursionError):
        raise Refusal("INPUT_UNREADABLE_OR_INVALID_JSON") from None


def validate_acceptance(record):
    require(type(record) is dict, "ACCEPTANCE_OBJECT_REQUIRED")
    require(type(record.get("schemaVersion")) is int and record["schemaVersion"] == 1
            and record.get("classification") == "PRIVATE_DEMO"
            and record.get("status") == "IMAGE_READINESS_ACCEPTED",
            "ACCEPTED_IMAGE_RECORD_REQUIRED")
    require(record.get("imageReference") == IMAGE
            and record.get("configDigest") == CONFIG_DIGEST
            and record.get("applicationManifestSha256") == APPLICATION_DIGEST,
            "ACCEPTED_IMAGE_IDENTITY_MISMATCH")
    require(record.get("chainStartupAllowed") is False
            and record.get("mintEnabled") is False
            and record.get("version1MustRetain") is True,
            "IMAGE_ACTIVATION_BOUNDARY_MISMATCH")
    require(record.get("runtimeUser") == "1000:1000"
            and record.get("runtimeRequirements") == NATIVE_REQUIREMENTS
            and record["runtimeRequirements"].get(
                "nativeScratchMustNotUsePersistentChainVolume") is True,
            "NATIVE_RUNTIME_REQUIREMENTS_MISMATCH")
    scan = record.get("scan")
    require(type(scan) is dict
            and scan.get("status") == "ECR_BASIC_SCAN_GATE_PASSED"
            and scan.get("registryId") == HOST["accountId"]
            and scan.get("repositoryName") == REPOSITORY
            and scan.get("imageDigest") == IMAGE_DIGEST
            and scan.get("assessmentScope") == "ECR_BASIC_REPORTED_FINDINGS"
            and scan.get("chainStartupAllowed") is False
            and scan.get("mintEnabled") is False,
            "ACCEPTED_SCAN_BINDING_MISMATCH")
    counts = scan.get("findingSeverityCounts")
    require(type(counts) is dict and all(
        key in {"CRITICAL", "HIGH", "MEDIUM", "LOW", "INFORMATIONAL", "UNDEFINED"}
        and type(value) is int and value == 0 for key, value in counts.items()),
        "SCAN_FINDINGS_NOT_ZERO")
    require(isinstance(record.get("sourceRevision"), str) and re.fullmatch(
        r"[0-9a-f]{40}", record["sourceRevision"]) is not None,
        "IMAGE_SOURCE_REVISION_REQUIRED")


def setup_intent(value):
    if value is None:
        return None
    require(type(value) is dict and set(value) == {"address", "nativeGasWei"},
            "SETUP_ACCOUNT_PUBLIC_FIELDS_REQUIRED")
    address, amount = value["address"], value["nativeGasWei"]
    require(isinstance(address, str) and re.fullmatch(r"0x[0-9a-f]{40}", address)
            and int(address[2:], 16) != 0, "INVALID_SETUP_ACCOUNT_ADDRESS")
    require(isinstance(amount, str) and re.fullmatch(r"[1-9][0-9]{0,77}", amount)
            and int(amount) < 2**256, "INVALID_NATIVE_GAS_ALLOCATION")
    return {"address": address, "nativeGasWei": amount}


def prepare(record, request):
    validate_acceptance(record)
    require(type(request) is dict, "REQUEST_OBJECT_REQUIRED")
    expected = {"schemaVersion", *HOST}
    require(expected <= set(request) <= expected | {"setupAccount"},
            "REQUEST_FIELDS_MISMATCH")
    require(type(request["schemaVersion"]) is int and request["schemaVersion"] == 1,
            "REQUEST_SCHEMA_MISMATCH")
    for name, value in HOST.items():
        require(type(request[name]) is type(value) and request[name] == value,
                "REQUEST_HOST_STORAGE_OR_NETWORK_MISMATCH")
    setup = setup_intent(request.get("setupAccount"))
    context = {
        "schemaVersion": 1, "classification": "PRIVATE_DEMO", **HOST,
        "imageReference": IMAGE, "configDigest": CONFIG_DIGEST,
        "applicationManifestSha256": APPLICATION_DIGEST,
        "imageSourceRevision": record["sourceRevision"],
        "imageAcceptanceRecordSha256": digest(record),
        "topology": {"validators": 4, "rpcNodes": 1, "hosts": 1},
        "runtimeUser": "1000:1000", "persistentMountOptions": ["nosuid", "nodev", "noexec"],
        "nativeRequirements": dict(NATIVE_REQUIREMENTS), "setupAccount": setup,
    }
    return {
        "status": "CHAIN_BOOTSTRAP_PLAN_INPUTS_PENDING" if setup is None
                  else "CHAIN_BOOTSTRAP_PLAN_PREPARED",
        "assessmentScope": "OFFLINE_INPUT_CONSISTENCY_ONLY",
        "context": context, "fingerprint": digest(context),
        "missingInputs": ["setupAccount.address", "setupAccount.nativeGasWei"]
                         if setup is None else [],
        "remainingExecutionGates": [
            "COMPLETE_PUBLISHED_SOURCE_AND_MANAGED_VALIDATION",
            "FRESH_HOST_STORAGE_AND_LOCAL_IMAGE_VERIFICATION",
            "DEDICATED_SETUP_ACCOUNT_CUSTODY_AND_ALLOCATION_REVIEW",
            "REVIEWED_EXPLICIT_INITIALIZATION_WITH_DURABLE_INTENT",
            "INITIALIZED_CHAIN_IDENTITY_AND_STARTUP_GUARD",
            "APPROVED_PRIVATE_TLS_DNS_AND_JAVA_TRUST_BEFORE_BACKEND_ACCESS",
        ],
        "readOnly": True, "freshAwsObservationPerformed": False,
        "setupAccountAuthorityVerified": False, "initializationImplemented": False,
        "initializationAllowed": False, "chainStartupAllowed": False,
        "mintEnabled": False, "version1MustRetain": True,
    }


class Parser(argparse.ArgumentParser):
    def error(self, _message):
        raise Refusal("USAGE_ACCEPTANCE_AND_REQUEST_REQUIRED")


def main(argv=None):
    try:
        parser = Parser(description=__doc__, allow_abbrev=False)
        parser.add_argument("--acceptance", required=True)
        parser.add_argument("--request", required=True)
        args = parser.parse_args(argv)
        result = prepare(read_json(args.acceptance), read_json(args.request))
        print(json.dumps(result, indent=2))
        return 2 if result["missingInputs"] else 0
    except Refusal as error:
        print(json.dumps({"status": "CHAIN_BOOTSTRAP_PLAN_STOPPED", "reason": str(error),
                          "initializationAllowed": False, "chainStartupAllowed": False,
                          "mintEnabled": False}), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
