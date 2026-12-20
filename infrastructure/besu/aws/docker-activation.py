#!/usr/bin/env python3
"""Explicit Docker-engine activation only; no image pull, container or chain start."""
import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import stat
import subprocess
import sys

GUARD_SHA256 = "b0b7bd10c62f97b7d971885c6d55c17908b90a9aa61a2ee3336f10ee385f52c9"
POLICY_SHA256 = "c4ed2e810140a30e65227a69e0f3192fc10684aa9f7edeb1179b76500561088b"
STATE_DIR = Path("/var/lib/stablecoins/besu-runtime")
CLI_DIR = STATE_DIR / "docker-cli"
UNITS = ("docker.service", "docker.socket")


def require(value, reason):
    if not value:
        raise RuntimeError(reason)


def command(args, allowed=(0,)):
    result = subprocess.run(args, text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                            check=False, timeout=90)
    require(result.returncode in allowed, "RUNTIME_COMMAND_FAILED: " + " ".join(args) +
            " exit=" + str(result.returncode) + " stdout=" + result.stdout[-2000:] +
            " stderr=" + result.stderr[-2000:])
    return result.returncode, result.stdout.strip()


def load_inputs(directory):
    root = Path(directory)
    data = (root / "runtime-storage-guard.py").read_bytes()
    require(hashlib.sha256(data).hexdigest() == GUARD_SHA256, "RUNTIME_GUARD_DIGEST_MISMATCH")
    spec = importlib.util.spec_from_file_location("verified_runtime_guard", root / "runtime-storage-guard.py")
    guard = importlib.util.module_from_spec(spec)
    exec(compile(data, str(root / "runtime-storage-guard.py"), "exec"), guard.__dict__)
    data = (root / "runtime-policy.json").read_bytes()
    require(hashlib.sha256(data).hexdigest() == POLICY_SHA256, "RUNTIME_POLICY_DIGEST_MISMATCH")
    policy = json.loads(data)
    require(policy["schemaVersion"] == 1 and policy["classification"] == "PRIVATE_DEMO" and
            policy["chainStartupAllowed"] is False and policy["mintEnabled"] is False,
            "RUNTIME_POLICY_SCOPE_MISMATCH")
    return guard, policy


def check_socket(info, group):
    require(stat.S_ISSOCK(info.st_mode) and info.st_uid == 0 and info.st_gid == group and
            stat.S_IMODE(info.st_mode) == 0o660, "UNEXPECTED_DOCKER_SOCKET")


class RuntimeFiles:
    def __init__(self, policy, trusted, cli_dir=CLI_DIR):
        self.policy, self.trusted, self.cli_dir = policy, trusted, Path(cli_dir)

    def vendor(self, before=False):
        for name, expected in self.policy["vendorFiles"].items():
            path = Path(name)
            for parent in reversed(path.parents):self.trusted(parent, directory=True)
            self.trusted(path)
            require(hashlib.sha256(path.read_bytes()).hexdigest() == expected,
                    "DOCKER_VENDOR_CONFIGURATION_DRIFT: " + name)
        config = Path("/etc/docker/daemon.json")
        require(not config.exists() and not config.is_symlink(), "CUSTOM_DOCKER_DAEMON_CONFIG_REFUSED")
        generated = Path("/run/docker/runtimes.env")
        if before:
            require(not generated.exists() and not generated.is_symlink(), "PREEXISTING_DOCKER_RUNTIME_ENV_REFUSED")
        elif generated.exists() or generated.is_symlink():
            self.trusted(generated)

    def masks(self):
        for unit in UNITS:
            path = Path("/etc/systemd/system") / unit
            info = path.lstat()
            require(stat.S_ISLNK(info.st_mode) and info.st_uid == 0 and info.st_gid == 0 and
                    os.readlink(str(path)) == "/dev/null", "EXPECTED_DOCKER_MASK_REQUIRED")

    def graph_empty(self):
        for path in (Path("/var/lib/docker"), Path("/var/lib/docker/containers")):
            if path.exists() or path.is_symlink():
                self.trusted(path, directory=True)
                if path.name == "containers":
                    require(not any(path.iterdir()), "EXISTING_DOCKER_CONTAINERS_REFUSED")

    def prepare_cli(self):
        self.cli_dir.mkdir(mode=0o700)
        self.trusted(self.cli_dir, directory=True)
        path = self.cli_dir / "config.json"
        fd = os.open(str(path), os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
        with os.fdopen(fd, "w") as stream:
            stream.write('{"auths":{}}\n');stream.flush();os.fsync(stream.fileno())
        fd = os.open(str(self.cli_dir), os.O_RDONLY | os.O_DIRECTORY)
        try:os.fsync(fd)
        finally:os.close(fd)

    def verify_cli(self):
        info = self.trusted(self.cli_dir, directory=True)
        require(stat.S_IMODE(info.st_mode) == 0o700, "PRIVATE_DOCKER_CLI_DIRECTORY_REQUIRED")
        path = self.cli_dir / "config.json"
        info = self.trusted(path)
        require(stat.S_IMODE(info.st_mode) == 0o600 and json.loads(path.read_text()) == {"auths": {}},
                "FOREIGN_DOCKER_CLI_CONFIGURATION_REFUSED")

    def verify_socket(self):
        import grp
        check_socket(Path("/run/docker.sock").lstat(), grp.getgrnam("docker").gr_gid)


class Activation:
    def __init__(self, policy, storage, state, files, run=command, now=None, emit=None):
        self.policy, self.storage, self.state, self.files, self.run = policy, storage, state, files, run
        self.now = now or (lambda: "")
        self.emit = emit or (lambda phase: None)

    def context(self):
        return {"schemaVersion": 1, "classification": "PRIVATE_DEMO", "storage": self.storage(),
                "daemonPolicy": self.policy["host"]}

    def fingerprint(self, context):
        return hashlib.sha256(json.dumps(context, sort_keys=True, separators=(",", ":")).encode()).hexdigest()

    def properties(self, unit):
        _, output = self.run(["/usr/bin/systemctl", "show", unit, "-p", "FragmentPath", "-p", "DropInPaths"])
        pairs = [line.partition("=") for line in output.splitlines()]
        require(all(separator for _,separator,_ in pairs) and len({key for key,_,_ in pairs}) == len(pairs),
                "INVALID_DOCKER_UNIT_PROPERTIES")
        values = {key:value for key,_,value in pairs}
        require(values.get("FragmentPath") == "/usr/lib/systemd/system/" + unit and
                values.get("DropInPaths") == "", "CUSTOM_DOCKER_UNIT_REFUSED: " + unit)

    def preflight(self):
        require(not self.state.present(), "EXISTING_DOCKER_INTENT_USE_VERIFY")
        context = self.context()
        self.files.vendor(before=True);self.files.masks();self.files.graph_empty()
        for unit in UNITS:
            _, active = self.run(["/usr/bin/systemctl", "is-active", unit], (0,3,4))
            _, enabled = self.run(["/usr/bin/systemctl", "is-enabled", unit], (0,1))
            require(active == "inactive" and enabled == "masked", "MASKED_INACTIVE_DOCKER_REQUIRED")
        return context

    def result(self, status, context):
        return {"status": status, "fingerprint": self.fingerprint(context),
                "apiEndpoint": self.policy["host"]["apiEndpoint"], "dockerBootAutostart": "disabled",
                "imagePulled": False, "containerStarted": False, "chainStartupAllowed": False,
                "mintEnabled": False}

    def plan(self):
        return self.result("DOCKER_ACTIVATION_PLAN", self.preflight())

    def verify_engine(self):
        self.files.vendor();self.files.verify_cli()
        for unit in UNITS:
            self.properties(unit)
            _, active = self.run(["/usr/bin/systemctl", "is-active", unit], (0,3,4))
            _, enabled = self.run(["/usr/bin/systemctl", "is-enabled", unit], (0,1))
            require(active == "active" and enabled == "disabled", "ACTIVE_MANUAL_DOCKER_REQUIRED")
        self.files.verify_socket()
        _, output = self.run(["/usr/bin/docker", "--host", self.policy["host"]["apiEndpoint"],
                              "--config", str(self.files.cli_dir), "info", "--format", "{{json .}}"])
        info = json.loads(output)
        require(info.get("ServerVersion") == self.policy["host"]["serverVersion"] and
                info.get("OSType") == "linux" and info.get("Architecture") in ("x86_64","amd64") and
                info.get("DockerRootDir") == "/var/lib/docker", "DOCKER_ENGINE_IDENTITY_MISMATCH")
        require(type(info.get("Containers")) is int and info["Containers"] == 0,
                "UNEXPECTED_DOCKER_CONTAINERS")

    def activate(self, confirmation):
        context = self.preflight()
        fingerprint = self.fingerprint(context)
        require(confirmation == fingerprint, "EXACT_DOCKER_PLAN_CONFIRMATION_REQUIRED")
        record = {"status": "DOCKER_ACTIVATION_INTENT", "context": context, "fingerprint": fingerprint,
                  "intentAtUTC": self.now()}
        self.state.begin();self.state.save(record)
        require(self.state.read() == record, "DOCKER_INTENT_READBACK_MISMATCH")
        self.files.prepare_cli()
        self.emit("UNMASKING_DOCKER")
        self.run(["/usr/bin/systemctl", "unmask", *UNITS])
        self.run(["/usr/bin/systemctl", "disable", *UNITS])
        for unit in UNITS:self.properties(unit)
        self.emit("STARTING_DOCKER_ENGINE_ONLY")
        self.run(["/usr/bin/systemctl", "start", "docker.service"])
        self.verify_engine()
        require(self.context() == context, "STORAGE_IDENTITY_CHANGED_DURING_ACTIVATION")
        self.state.save({**record, "status": "DOCKER_ACTIVE", "completedAtUTC": self.now()})
        return self.result("DOCKER_ENGINE_ACTIVATED", context)

    def verify(self, complete=False):
        context = self.context();record = self.state.read()
        require(record.get("context") == context and record.get("fingerprint") == self.fingerprint(context) and
                record.get("status") in ("DOCKER_ACTIVATION_INTENT","DOCKER_ACTIVE"), "DOCKER_JOURNAL_MISMATCH")
        self.verify_engine()
        if record["status"] == "DOCKER_ACTIVATION_INTENT":
            require(complete, "DOCKER_INTENT_REQUIRES_EXPLICIT_COMPLETE")
            self.state.save({**record,"status":"DOCKER_ACTIVE","completedAtUTC":self.now(),
                             "completionMethod":"OBSERVE_EXISTING_ENGINE_ONLY"})
        return self.result("DOCKER_ENGINE_VERIFIED", context)


def service_states():
    result = {}
    for unit in UNITS:
        try:
            item = subprocess.run(["/usr/bin/systemctl","is-active",unit],text=True,
                                   stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=10,check=False)
            result[unit] = item.stdout.strip() or "UNKNOWN"
        except Exception:result[unit] = "UNKNOWN"
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode",choices=("plan","activate","verify","complete"))
    parser.add_argument("--instance",required=True);parser.add_argument("--volume",required=True)
    parser.add_argument("--confirm")
    args = parser.parse_args()
    require(sys.platform == "linux" and os.geteuid() == 0,"LINUX_ROOT_REQUIRED")
    guard, policy = load_inputs(Path(__file__).parent)
    boot,mount,initialization,plan,core = guard.dependencies(Path(__file__).parent)
    with core.install_lock(core.STATE_DIR):
        storage = guard.StorageGuard(boot,mount,initialization,plan,core,run=command)
        operation = Activation(policy,lambda:storage.check(args.instance,args.volume),
                               initialization.State(core,STATE_DIR),RuntimeFiles(policy["host"],boot.trusted),
                               now=initialization.utc,
                               emit=lambda phase:print(json.dumps({"status":"DOCKER_ACTIVATION_PROGRESS","phase":phase}),flush=True))
        result = (operation.plan() if args.mode=="plan" else operation.activate(args.confirm) if args.mode=="activate"
                  else operation.verify(args.mode=="complete"))
        print(json.dumps(result,indent=2))


if __name__ == "__main__":
    try:main()
    except Exception as error:
        print(json.dumps({"status":"DOCKER_ACTIVATION_STOPPED","reason":str(error),
                          "serviceStates":service_states(),
                          "instruction":"Preserve journal/configuration. Do not retry; share the complete output."}),file=sys.stderr)
        sys.exit(1)
