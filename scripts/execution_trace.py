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
        rows = db.execute("""SELECT requested_model,model_id,status FROM request_events
            WHERE trace_id=? and method='POST' and path='/v1/responses' LIMIT 2""", (trace,)).fetchall()
        if len(rows) != 1:
            return None
        span = db.execute("""SELECT json_extract(attributes_json, '$.attempt') FROM trace_spans
            WHERE trace_id=? and span_name='upstream.headers' ORDER BY id DESC LIMIT 1""", (trace,)).fetchone()
        requested, selected, status = rows[0]
        return dict(trace=trace, requested=requested, selected=selected, status=status,
                    attempt=span[0] if span else None)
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
