"""Offline publisher tests. No credentials, network or Kubernetes required."""
import hashlib
import json
import os
from pathlib import Path
import runpy
import shutil
import subprocess
import tempfile
import unittest

HERE = Path(__file__).resolve().parents[2] / "deploy/auto"
render = runpy.run_path(str(HERE / "render.py"))["render"]
seed = runpy.run_path(str(HERE / "seed.py"))["seed"]


class AutoPublishTest(unittest.TestCase):
    def test_public_probe_retries_only_timeouts(self):
        from unittest.mock import MagicMock, patch
        from urllib.error import URLError
        get = runpy.run_path(str(HERE / "probe.py"))["get"]
        with patch("urllib.request.build_opener") as build:
            call = build.return_value.open
            response = MagicMock()
            body = response.__enter__.return_value
            body.status = 200
            body.read.return_value = b"ok"
            call.side_effect = [URLError(TimeoutError()), TimeoutError(), response]
            self.assertEqual(get("https://example.org", "/"), b"ok")
            for error, count in [(TimeoutError(), 3), (URLError("certificate"), 1)]:
                call.reset_mock()
                call.side_effect = error
                with self.assertRaises(type(error)):
                    get("https://example.org", "/")
                self.assertEqual(call.call_count, count)
            body.status = 503
            call.side_effect = [response]
            with self.assertRaises(RuntimeError):
                get("https://example.org", "/")

    def test_context_change_requires_exact_operator_approval(self):
        compare = runpy.run_path(str(HERE / "probe.py"))["compare"]
        old, new = {"sha":"a"}, {"sha":"b","router":{"port":18196}}
        def profile(size, output=16384):
            return (["model"], {"model":[size,output,False,False]}, False)
        before, after = profile(32768), profile(1048576)
        policy = self.destination.parent / "context-change.json"
        compare(new,old,before,before,policy)
        with self.assertRaises(RuntimeError):
            compare(new,old,after,before,policy)
        policy.write_text(json.dumps({"from":"a","to":"b","contexts":{"model":[32768,1048576]}}))
        compare(new,old,after,before,policy)
        policy.write_text(json.dumps({"from":"a","to":"b","outputs":{"model":[16384,393216]}}))
        compare(new,old,profile(1048576,393216),after,policy)
        with self.assertRaises(RuntimeError):
            compare(new,old,profile(1048576,65536),after,policy)
        policy.write_text(json.dumps({"from":"a","to":"b","contexts":{"model":[32768,1048576]}}))
        for target in (profile(65536),profile(8192),profile(1048576,8192)):
            with self.assertRaises(RuntimeError):
                compare(new,old,target,before,policy)
        with self.assertRaises(RuntimeError):
            compare(dict(new,sha="c"),old,after,before,policy)

    def test_thinking_approval_is_bound_to_one_model_build_pair(self):
        compare = runpy.run_path(str(HERE / "probe.py"))["compare"]
        model = "DeepSeek-V4.1-Flash-1214-W8A8"
        router = {"port":18186}
        old = dict(sha="a"*40,build="first",router=router)
        new = dict(sha="b"*40,build="second",router=router)
        policy = self.destination.parent / "context-change.json"
        grant = policy.with_name("native-thinking-change.json")
        def profile(thinking, vision=False, output=1024, name=model):
            return ([name], {name:[32768,output,thinking,vision]}, False)
        before,after = profile(False),profile(True)
        with self.assertRaises(RuntimeError):
            compare(new,old,after,before,policy)
        grant.write_text(json.dumps({"from":old["sha"],"to":new["sha"],"model":model,
                                     "fromBuild":"first","toBuild":"second"}))
        compare(new,old,after,before,policy)
        for item in (dict(new,sha="c"*40), dict(new,build="other"), dict(new,router={"port":18196})):
            with self.assertRaises(RuntimeError):
                compare(item,old,after,before,policy)
        for a,b in [(before,after),(profile(True,True),before),(profile(True,output=4096),before),
                    (profile(True,name="other"),profile(False,name="other"))]:
            with self.assertRaises(RuntimeError):
                compare(new,old,a,b,policy)
        grant.unlink()
        with self.assertRaises(RuntimeError):
            compare(new,old,after,before,policy)

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.destination = Path(tmp.name) / "bundle"
        self.site = json.loads((HERE / "site.example.json").read_bytes())

    def test_render(self):
        render(self.site, self.destination)
        c = self.destination / "controller"
        w = self.destination / "worker"
        self.assertEqual((c / "probe.py").read_bytes(), (w / "control/probe.py").read_bytes())
        spec = json.loads((c / "template.json").read_bytes())
        self.assertFalse(spec["automountServiceAccountToken"])
        self.assertEqual(spec["containers"][0]["image"], self.site["IMAGE"])
        self.assertEqual(spec["nodeSelector"]["kubernetes.io/hostname"], self.site["NODE"])
        self.assertEqual(spec["volumes"][0]["hostPath"]["path"],
                         self.site["SITE_ROOT"] + "/ws-auto/slot3017/standalone")
        self.assertIn("OnUnitInactiveSec=3min", (c / "workstation-main-9470.timer").read_text())
        self.assertFalse((w / "control/enabled").exists())
        self.assertFalse((w / "control/state.json").exists())
        for p in w.glob("tools/*.sh"):
            if os.name == "posix" and shutil.which("bash"):
                subprocess.run(["bash", "-n", str(p)], check=True)
        with self.assertRaises(FileExistsError):
            render(self.site, self.destination)

    def test_read_only_mod_volumes(self):
        render(self.site, self.destination)
        configure = runpy.run_path(str(HERE/"mod_storage.py"))["configure"]
        spec = json.loads((self.destination/"controller/template.json").read_bytes())
        result = configure(spec)
        web = result["containers"][0]
        self.assertEqual(web["command"],spec["containers"][0]["command"])
        self.assertEqual([m["readOnly"] for m in web["volumeMounts"][-2:]], [True,True])
        self.assertEqual(web["env"][0],dict(name="WORKSTATION_MOD_ACCESS",value="read-only"))
        self.assertEqual([v["hostPath"]["path"] for v in result["volumes"][-2:]],
                         [self.site["SITE_ROOT"]+"/app/workstation/"+n for n in ("mod-library","mod-runtime")])
        with self.assertRaises(ValueError):
            configure(result)
        spec["volumes"][1]["hostPath"]["path"] = self.site["SITE_ROOT"]+"/app/workstation/mod-library/nested"
        with self.assertRaises(ValueError):
            configure(spec)

    def test_reject_injection_or_mutable_image(self):
        for key, value in [("NAMESPACE", "test\nnew"), ("KUBECONFIG", "/tmp/../test"),
                           ("IMAGE", "registry.invalid/app:latest"), ("NODE", "$(cmd)")]:
            with self.subTest(key=key), self.assertRaises(ValueError):
                render({**self.site, key: value}, self.destination)
        self.assertFalse(self.destination.exists())

    def test_seed_checks_assets_and_never_replaces_state(self):
        render(self.site, self.destination)
        w = self.destination / "worker"
        app = w / "slot3017/standalone"
        asset = app / ".next/static/chunks/app/layout-1234.js"
        asset.parent.mkdir(parents=True)
        asset.write_bytes(b"broken")
        (app / ".next/BUILD_ID").write_text("test-build")
        manifest = dict(browser=asset.name, browser_sha256=hashlib.sha256(b"good").hexdigest(),
                        base_commit="a" * 40, build_id="test-build")
        (app / "BUILD_SOURCE.json").write_text(json.dumps(manifest))
        with self.assertRaises(ValueError):
            seed(w, 3017)
        asset.write_bytes(b"good")
        seed(w, 3017)
        state = json.loads((w / "control/state.json").read_bytes())
        self.assertEqual(state["active"]["build"], "test-build")
        self.assertFalse((w / "control/enabled").exists())
        with self.assertRaises(FileExistsError):
            seed(w, 3017)

    @unittest.skipUnless(os.name == "posix", "Linux controller")
    def test_rollback_quarantines_failed_revision(self):
        render(self.site, self.destination)
        worker = self.destination / "worker"
        module = runpy.run_path(str(worker / "control/gate.py"))
        mutate = module["mutate"]
        base = worker / "control"
        state = base / "state.json"
        mutate.__globals__.update(base=base, state=state)
        old = dict(port=3017, sha="a" * 40)
        new = dict(port=3018, sha="b" * 40)
        state.write_text(json.dumps(dict(active=old, previous=None, until=0, bad=None)))
        mutate("stage", old, new)
        with self.assertRaises(RuntimeError):
            mutate("accept", old)
        mutate("rollback", new)
        result = json.loads(state.read_bytes())
        self.assertEqual(result["active"], old)
        self.assertEqual(result["bad"], new["sha"])
        self.assertFalse(result["until"])
