"""No service credentials or cluster access."""
from pathlib import Path
import runpy
import unittest
import tempfile
import json

HERE = Path(__file__).resolve().parents[2]/"deploy/auto"
PAIR = HERE/"controller/pair.py"


class WebPair(unittest.TestCase):
    def setUp(self):
        self.api = runpy.run_path(str(PAIR))
        self.root = tempfile.TemporaryDirectory()
        self.addCleanup(self.root.cleanup)
        self.dir = Path(self.root.name)
        self.src = self.dir/"source"
        self.src.write_bytes(b"locked")
        self.out = self.dir/"built"
        self.out.mkdir()
        for name in self.api["FILES"]:
            (self.out/name).write_text("a")
        self.a = self.api["identity"](self.src,self.out)
        self.row = dict(**self.a, port=18186, deployment="router-v1", config_sha256="a"*64)
        self.table = [self.row]

    def test_same_release_and_unknown_artifact(self):
        pick=self.api["select"]
        self.assertEqual(pick(self.table,self.a),self.row)
        for change in ({"port":3001},{"config_sha256":"unknown"},{"deployment":"bad/name"}):
            with self.assertRaises(ValueError):
                pick([dict(self.row,**change)],self.a)
        (self.out/"model_context.py").write_text("b")
        b = self.api["identity"](self.src,self.out)
        with self.assertRaises(ValueError):
            pick(self.table,b)
        row2 = dict(**b,port=18196,deployment="router-v2",config_sha256="b"*64)
        self.assertEqual(pick([self.row,row2],b),row2)
        with self.assertRaises(ValueError):
            pick([self.row,dict(row2,port=self.row["port"])],b)
        self.src.write_bytes(b"changed")
        with self.assertRaises(ValueError):
            pick([self.row,row2],self.api["identity"](self.src,self.out))

    def test_receipt_binds_config_and_owner(self):
        validate=self.api["validate"]
        validate(self.row,dict(**self.a,config_sha256="a"*64,owns=True))
        for change in ({"owns":False},{"config_sha256":"c"*64},{"source":"0"*64}):
            observed=dict(**self.a,config_sha256="a"*64,owns=True)
            observed.update(change)
            with self.assertRaises(ValueError):
                validate(self.row,observed)

    def test_release_record_roundtrip(self):
        active=dict(port=3017,sha="a"*40,router=self.row)
        self.assertEqual(json.loads(json.dumps(active))["router"],self.row)

    def test_default_byte_lock_and_separately_approved_change(self):
        candidate=self.api["candidate_pair"]
        self.out.rename(self.dir/"router")
        self.out=self.dir/"router"
        ops=self.dir/"ops"
        (ops/"router").mkdir(parents=True)
        for name in self.api["FILES"]:
            (ops/"router"/name).write_text("a")
        self.assertIsNone(candidate(self.dir,ops,self.src))
        (self.out/"ws_discovery.py").write_text("reviewed")
        with self.assertRaises(ValueError):
            candidate(self.dir,ops,self.src)
        b=self.api["identity"](self.src,self.out)
        row=dict(**b,port=18196,deployment="router-v2",config_sha256="c"*64)
        (ops/"router-bindings.json").write_text(json.dumps([self.row,row]))
        self.assertEqual(candidate(self.dir,ops,self.src),row)
        self.assertEqual((ops/"router/ws_discovery.py").read_text(),"a")
