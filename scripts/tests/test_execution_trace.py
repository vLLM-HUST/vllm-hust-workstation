import importlib.util
import json
import sqlite3
import tempfile
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location("execution_trace", Path(__file__).parents[1]/"execution_trace.py")
trace = importlib.util.module_from_spec(spec)
spec.loader.exec_module(trace)


class ExecutionTrace(unittest.TestCase):
    def test_independent_replicas_and_invalidation(self):
        key = "0"*32
        for model in ("qwen4", "sage", "intern", "deepseek"):
            for replica in ("1"*64, "2"*64):
                live = dict(model=model, replica=replica, epoch="e"*64, engine="c"*64,
                            weights="f"*64, release="d"*64, observed=99)
                event = dict(live, trace=key, attempt=2, reported=model, finished=98)
                route = dict(trace=key, requested=model, selected=model, attempt=2, status=200)
                self.assertEqual(trace.match(route, event, live, 100), "matched")
                for change in ({"epoch":"a"*64}, {"engine":"b"*64}, {"replica":"0"*64},
                               {"weights":"a"*64}, {"release":"x"}, {"observed":0}, {"observed":120}):
                    self.assertNotEqual(trace.match(route, event, dict(live, **change), 100), "matched")
                for change in ({"attempt":1}, {"trace":"3"*32}, {"reported":"wrong"},
                               {"finished":101}, {"finished":-1000}):
                    self.assertNotEqual(trace.match(route, dict(event, **change), live, 100), "matched")
                self.assertEqual(trace.match(route, None, live, 100), "pending")
                self.assertEqual(trace.match(route, event, None, 100), "pending")

    def test_terminal_span_and_retry_identity(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)/"test.db"
            key = "1"*32
            db = sqlite3.connect(path)
            db.executescript("""
              CREATE TABLE request_events(trace_id,method,path,requested_model,model_id,status,error_kind,backend_id);
              CREATE TABLE trace_spans(id INTEGER PRIMARY KEY,trace_id,span_name,attributes_json);
            """)
            db.execute("INSERT INTO request_events VALUES (?,'POST','/v1/responses','m','m',200,NULL,'b')",(key,))
            def sample(*attrs):
                db.execute("DELETE FROM trace_spans")
                for a in attrs:
                    kind = "upstream.headers" if "attempt" in a else "upstream.stream"
                    db.execute("INSERT INTO trace_spans VALUES (NULL,?,?,?)",(key,kind,json.dumps(a)))
                db.commit()
                return trace.lookup(path,key)
            failed = dict(attempt=0,backend_id="a",status=503)
            last = dict(attempt=1,backend_id="b",status=200)
            done = dict(result="complete")
            try:
                self.assertEqual(sample(failed,last,done)["attempt"],1)
                self.assertEqual(sample(dict(last,attempt=0),done)["attempt"],0)
                for case in [(failed,last),(failed,last,dict(result="upstream_stream_error")),
                             (failed,last,done,done),(last,done),(failed,dict(last,backend_id="a"),done),
                             (dict(failed,status=200),last,done),(failed,dict(last,attempt=True),done)]:
                    self.assertIsNone(sample(*case))
                db.execute("UPDATE request_events SET error_kind='upstream_stream_error'")
                self.assertIsNone(sample(failed,last,done))
            finally:
                db.close()
