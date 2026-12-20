import ast,copy,hashlib,importlib.util,json,os,stat,sys,tempfile,unittest
from pathlib import Path
from types import SimpleNamespace
from test_chain_storage_initialize import MemoryState
from test_chain_storage_boot import STORAGE,m as boot
spec=importlib.util.spec_from_file_location("activation",Path(__file__).with_name("docker-activation.py"))
m=importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
POLICY=json.loads(Path(__file__).with_name("runtime-policy.json").read_text())
class FakeFiles:
    def __init__(self):
        self.cli_dir=m.CLI_DIR
        self.ready=False
        self.bad=False
    def vendor(self,before=False):
        if self.bad:raise RuntimeError("vendor drift")
    def masks(self):pass
    def graph_empty(self):pass
    def prepare_cli(self):self.ready=True
    def verify_cli(self):
        if not self.ready:raise RuntimeError("missing private profile")
    def verify_socket(self):pass
class ActivationTests(unittest.TestCase):
    def setUp(self):
        self.state=MemoryState()
        self.files=FakeFiles()
        self.storage=copy.deepcopy(STORAGE)
        self.active=False
        self.masked=True
        self.calls=[]
        self.fail=None
        self.custom=False
        self.info={"ServerVersion":"25.0.18","OSType":"linux","Architecture":"x86_64","DockerRootDir":"/var/lib/docker","Containers":0}
        self.op=m.Activation(POLICY,lambda:self.storage,self.state,self.files,self.run_command,lambda:"2026-12-20T13:00:00Z")
    def run_command(self,args,allowed=(0,)):
        self.calls.append(args)
        if self.fail and self.fail in args:raise RuntimeError("unknown outcome")
        if args[0]=="/usr/bin/docker":
            self.assertEqual(args[1:5],["--host","unix:///run/docker.sock","--config",str(m.CLI_DIR)])
            self.assertEqual(args[5:],["info","--format","{{json .}}"])
            return 0,json.dumps(self.info)
        self.assertEqual(args[0],"/usr/bin/systemctl")
        action=args[1]
        if action=="is-active":return (0,"active") if self.active else (3,"inactive")
        if action=="is-enabled":return 0,"masked" if self.masked else "disabled"
        if action=="show":return 0,"FragmentPath="+("/other" if self.custom else "/usr/lib/systemd/system/"+args[2])+"\nDropInPaths="
        self.assertEqual(self.state.value["status"],"DOCKER_ACTIVATION_INTENT")
        if action=="unmask":self.masked=False
        elif action=="disable":pass
        elif action=="start":
            self.assertTrue(self.files.ready)
            self.active=True
        else:raise AssertionError("Forbidden action: "+repr(args))
        return 0,""
    def activate(self):
        return self.op.activate(self.op.plan()["fingerprint"])
    def starts(self):
        return [c for c in self.calls if len(c)>1 and c[1]=="start"]
    def test_plan_activation_and_read_only_verification(self):
        self.op.plan()
        self.assertFalse(self.state.started)
        result=self.activate()
        self.assertEqual(result["status"],"DOCKER_ENGINE_ACTIVATED")
        self.assertEqual([v["status"] for v in self.state.saves],["DOCKER_ACTIVATION_INTENT","DOCKER_ACTIVE"])
        before=copy.deepcopy(self.state.saves)
        self.op.verify()
        self.assertEqual(self.state.saves,before)
        self.assertEqual(self.starts(),[["/usr/bin/systemctl","start","docker.service"]])
        for key in ("imagePulled","containerStarted","chainStartupAllowed","mintEnabled"):
            self.assertFalse(result[key])
    def test_wrong_confirmation_and_vendor_drift_refused(self):
        with self.assertRaisesRegex(RuntimeError,"CONFIRMATION"):self.op.activate("wrong")
        self.assertFalse(self.state.started)
        self.files.bad=True
        with self.assertRaisesRegex(RuntimeError,"vendor drift"):self.op.plan()
        self.assertEqual(self.starts(),[])
    def test_custom_unit_refused_before_start(self):
        self.custom=True
        with self.assertRaisesRegex(RuntimeError,"CUSTOM_DOCKER_UNIT"):self.activate()
        self.assertEqual(self.starts(),[])
    def test_unknown_start_is_not_retried(self):
        self.fail="start"
        with self.assertRaisesRegex(RuntimeError,"unknown outcome"):self.activate()
        before=copy.deepcopy(self.calls)
        with self.assertRaisesRegex(RuntimeError,"USE_VERIFY"):self.op.activate("anything")
        self.assertEqual(self.calls,before)
    def test_lost_completion_only_observes_existing_engine(self):
        self.state.fail_save="DOCKER_ACTIVE"
        with self.assertRaisesRegex(RuntimeError,"journal write"):self.activate()
        self.state.fail_save=None
        with self.assertRaisesRegex(RuntimeError,"EXPLICIT_COMPLETE"):self.op.verify()
        self.op.verify(complete=True)
        self.op.verify(complete=True)
        self.assertEqual(len(self.starts()),1)
        self.assertEqual(self.state.value["completionMethod"],"OBSERVE_EXISTING_ENGINE_ONLY")
    def test_engine_identity_and_unexpected_containers_refused(self):
        self.activate()
        for key,value in (("ServerVersion","wrong"),("Architecture","arm64"),("DockerRootDir","/other"),("Containers",1)):
            with self.subTest(key=key):
                original=self.info[key]
                self.info[key]=value
                try:
                    with self.assertRaises(RuntimeError):self.op.verify()
                finally:self.info[key]=original
    def test_source_pins_and_python39_syntax(self):
        ast.parse(Path(__file__).with_name("docker-activation.py").read_text(),feature_version=(3,9))
        with tempfile.TemporaryDirectory() as directory:
            for name,digest in (("runtime-storage-guard.py",m.GUARD_SHA256),("runtime-policy.json",m.POLICY_SHA256)):
                data=Path(__file__).with_name(name).read_bytes().replace(b"\r\n",b"\n")
                self.assertEqual(hashlib.sha256(data).hexdigest(),digest)
                Path(directory,name).write_bytes(data)
            m.load_inputs(directory)
            Path(directory,"runtime-policy.json").write_text("{}")
            with self.assertRaisesRegex(RuntimeError,"POLICY_DIGEST"):m.load_inputs(directory)
    def test_private_unix_socket_required(self):
        info=SimpleNamespace(st_mode=stat.S_IFSOCK|0o660,st_uid=0,st_gid=999)
        m.check_socket(info,999)
        info.st_mode=stat.S_IFSOCK|0o666
        with self.assertRaisesRegex(RuntimeError,"SOCKET"):m.check_socket(info,999)
@unittest.skipUnless(sys.platform=="linux" and getattr(os,"geteuid",lambda:-1)()==0,"Linux root file permissions")
class LinuxCliTests(unittest.TestCase):
    def test_private_profile_and_foreign_credentials_refused(self):
        with tempfile.TemporaryDirectory(dir=Path.home()) as directory:
            files=m.RuntimeFiles(POLICY["host"],boot.trusted,Path(directory)/"cli")
            files.prepare_cli()
            files.verify_cli()
            path=files.cli_dir/"config.json"
            self.assertEqual(path.stat().st_mode&0o777,0o600)
            path.write_text('{"auths":{"other":{}}}')
            with self.assertRaisesRegex(RuntimeError,"FOREIGN_DOCKER_CLI"):files.verify_cli()
if __name__=="__main__":unittest.main()