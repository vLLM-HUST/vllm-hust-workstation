"""Read-only operator correlation. Never grants permissions or reads prompt bodies.

The execution and live records MUST come from separate trusted, read-only
collector mounts, never the web request. "matched" means the records agree,
not that this tool authenticates their origin or authorizes a Mod.
"""
import argparse
import json
from pathlib import Path
import re
import sqlite3
import time


def match(route, event, live, now):
    if not all(isinstance(row, dict) for row in (route, event, live)):
        return "pending"
    if not re.fullmatch("[0-9a-f]{32}", str(route.get("trace", ""))):
        return "invalid"
    model = route.get("requested")
    if (route.get("status") != 200 or not isinstance(model, str) or not model
            or route.get("selected") != model or event.get("reported") != model
            or event.get("model") != model or live.get("model") != model
            or route["trace"] != event.get("trace")
            or type(event.get("attempt")) is not int or type(route.get("attempt")) is not int
            or route["attempt"] != event["attempt"] or route["attempt"] < 0):
        return "mismatch"
    observed, finished = live.get("observed"), event.get("finished")
    if (type(observed) not in (int, float) or type(finished) not in (int, float)
            or not now-30 <= observed <= now or not now-300 <= finished <= observed):
        return "stale"
    for key in ("replica", "epoch", "engine", "weights", "release"):
        value = live.get(key)
        if not isinstance(value, str) or not re.fullmatch("[0-9a-f]{64}", value):
            return "pending"
        if event.get(key) != value:
            return "mismatch"
    return "matched"


def lookup(path, trace):
    if not re.fullmatch("[a-f0-9]{32}", trace):
        raise ValueError("invalid trace")
    db = sqlite3.connect(Path(path).resolve().as_uri()+"?mode=ro", uri=True, timeout=1)
    try:
        db.execute("BEGIN")
        rows = db.execute("""SELECT requested_model,model_id,status,error_kind,backend_id FROM request_events
            WHERE trace_id=? and method='POST' and path='/v1/responses' LIMIT 2""", (trace,)).fetchall()
        if len(rows) != 1:
            return None
        requested, selected, status, error, backend = rows[0]
        # A 200 header can precede an interrupted stream. Require the final
        # successful attempt and its terminal span in the same ledger snapshot.
        spans = db.execute("""SELECT span_name,attributes_json FROM trace_spans
            WHERE trace_id=? AND span_name IN ('upstream.headers','upstream.stream')
            ORDER BY id LIMIT 66""", (trace,)).fetchall()
        if (error is not None or not backend or not 2 <= len(spans) <= 65
                or spans[-1][0] != 'upstream.stream'):
            return None
        if any(not isinstance(data, str) for _, data in spans):
            return None
        terminal = json.loads(spans[-1][1])
        if not isinstance(terminal, dict) or terminal.get("result") != "complete":
            return None
        for attempt, (kind, data) in enumerate(spans[:-1]):
            item = json.loads(data)
            if (kind != "upstream.headers" or not isinstance(item, dict)
                    or type(item.get("attempt")) is not int or item["attempt"] != attempt):
                return None
            code = item.get("status")
            if attempt == len(spans)-2:
                if code != 200 or item.get("backend_id") != backend or item.get("result") == "error":
                    return None
            elif not ((type(code) is int and 500 <= code <= 599) or
                      (code is None and item.get("result") == "error")):
                return None
        return dict(trace=trace, requested=requested, selected=selected, status=status,
                    attempt=len(spans)-2)
    finally:
        db.close()


def read_record(path):
    if path is None:
        return None
    with path.open("rb") as handle:
        data = handle.read(8193)
    if len(data) > 8192:
        return None
    return json.loads(data)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("trace")
    parser.add_argument("--traffic-db", required=True)
    parser.add_argument("--execution", type=Path)
    parser.add_argument("--live", type=Path)
    args = parser.parse_args()
    try:
        route = lookup(args.traffic_db, args.trace)
        result = match(route, read_record(args.execution), read_record(args.live), time.time())
        print(json.dumps(dict(route=route, comparison=result)))
        raise SystemExit(0 if result == "matched" else 1)
    except (OSError, ValueError, sqlite3.Error):
        print(json.dumps({"comparison":"unavailable"}))
        raise SystemExit(2)
