import copy,hashlib,importlib.util,unittest
from pathlib import Path
import test_host_toolchain as fixture
from test_chain_storage_initialize import m as initialization
spec=importlib.util.spec_from_file_location("runtime_guard",Path(__file__).with_name("runtime-storage-guard.py"))
guard=importlib.util.module_from_spec(spec)
spec.loader.exec_module(guard)
core=fixture.m
class RuntimeGuardTests(unittest.TestCase):
    def setUp(self):
        self.fixture=fixture.BootstrapTests()
        self.fixture.setUp()
        self.addCleanup(self.fixture.doCleanups)
        self.host=self.fixture.host
        self.host.versions=dict(core.POLICY["packages"])
        self.host.active,self.host.masked=True,False
        context={"policy":core.POLICY,"instanceId":fixture.INSTANCE,"dataVolumeId":fixture.VOLUME}
        self.journal={"status":"COMPLETE","context":copy.deepcopy(context),"fingerprint":hashlib.sha256(core.canonical(context).encode()).hexdigest()}
        self.evidence=guard.HostEvidence(core,initialization,base=self.fixture.bootstrap,get_identity=lambda:self.host.ident,read_provenance=lambda:self.fixture.provenance,read_journal=lambda:self.journal)
    def inspect(self):
        return self.evidence.accepted_host(fixture.INSTANCE,fixture.VOLUME)
    def test_running_docker_preserves_identity_checks(self):
        result=self.inspect()
        self.assertTrue(result["currentVerification"]["packagesAndExecutablesVerified"])
        self.assertFalse(any(Path(c[0]).name=="systemctl" for c in self.host.calls))
        with self.assertRaisesRegex(core.Refusal,"DOCKER_MUST_BE_STOPPED"):
            self.fixture.bootstrap.inspect(fixture.INSTANCE,fixture.VOLUME)
    def test_identity_provenance_and_package_drift_refused(self):
        cases=[(self.host.ident,k,"wrong") for k in self.host.ident]
        cases += [(self.fixture.provenance,"mintEnabled",True),(self.fixture.provenance,"mintEnabled",0),(self.fixture.provenance,"schemaVersion",True),(self.fixture.provenance,"sourceRevision","wrong")]
        cases += [(self.journal,"status","STARTED"),(self.journal,"fingerprint","wrong"),(self.journal,"context",{})]
        cases += [(self.host.versions,"docker","wrong"),(self.host.outputs,"/usr/bin/docker","wrong"),(self.host.owners,"/usr/bin/docker","wrong"),(self.host.hashes,"/usr/bin/docker","wrong")]
        for mapping,key,value in cases:
            with self.subTest(key=key,value=value):
                original=mapping[key]
                mapping[key]=value
                try:
                    with self.assertRaises(RuntimeError):
                        self.inspect()
                finally:
                    mapping[key]=original
    def test_package_transaction_and_integrity_guards_remain(self):
        self.host.package_active=True
        with self.assertRaisesRegex(core.Refusal,"PACKAGE_TRANSACTION_ACTIVE"):
            self.inspect()
        self.host.package_active=False
        self.host.bad_integrity.add("docker")
        with self.assertRaisesRegex(core.Refusal,"RPM_INTEGRITY"):
            self.inspect()
        self.host.bad_integrity.clear()
        self.host.paths["/etc/alternatives/node_modules"]["target"]="/wrong"
        with self.assertRaisesRegex(core.Refusal,"ALTERNATIVE_MISMATCH"):
            self.inspect()
if __name__=="__main__":
    unittest.main()