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
        for change in ({"owns":False},{"owns":1},{"config_sha256":"c"*64},{"source":"0"*64}):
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

    def test_busy_slot_cannot_be_removed_and_retry_checks_again(self):
        import sys
        from types import ModuleType
        from unittest.mock import Mock, patch
        backend=HERE/"controller/backend.py"
        fake=ModuleType("jobs")
        pair=ModuleType("pair")
        pair.check_live=pair.select=Mock()
        with patch.dict(sys.modules, {"jobs":fake,"pair":pair}):
            api=runpy.run_path(str(backend))
        retire=api["retire"]
        def check(condition,message):
            if not condition:raise RuntimeError(message)
        def get(*args,**kw):
            if args[:2]==("get","deploy"):return json.dumps({"metadata":{"labels":{"ok":1}}})
            return ""
        k=Mock(side_effect=get)
        guard=Mock(side_effect=[RuntimeError("busy"),""])
        retire.__globals__.update(slots=(3017,3018,3019),json=json,check=check,k=k,execgate=guard,
             labels=lambda name:{"ok":1},state=lambda:dict(active=dict(port=3017),previous=dict(port=3018)))
        for slot in (3017,3018,3019):
            with self.assertRaises(RuntimeError):
                retire(slot)
        self.assertFalse(any(call.args[0]=="delete" for call in k.call_args_list))
        retire(3019)
        self.assertEqual(guard.call_count,2)
        self.assertEqual([call.args[2] for call in k.call_args_list if call.args[0]=="delete"],["ws-auto-web-3019"])

    def test_live_check_enforces_read_only_files(self):
        import os
        from types import SimpleNamespace
        from unittest.mock import patch
        if not hasattr(os, "statvfs"):
            self.skipTest("Linux mount flags")
        scope = {"os":os, "Path":Path}
        code = self.api["INSPECT"]
        exec("import hashlib\n"+code[code.index("def digest"):code.index("base=Path")],scope)
        with patch.object(os,"statvfs",return_value=SimpleNamespace(f_flag=0)):
            with self.assertRaises(ValueError):
                scope["digest"](self.src.resolve())
        with patch.object(os,"statvfs",return_value=SimpleNamespace(f_flag=os.ST_RDONLY)):
            self.assertEqual(scope["digest"](self.src.resolve()),self.a["source"])
