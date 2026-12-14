"""Seed the initial Web release pointer offline, without enabling the public listener."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re


def seed(root, port):
    if port not in (3017, 3018, 3019):
        raise ValueError("Unexpected slot")
    control = root / "control"
    if (control / "enabled").exists() or (control / "state.json").exists():
        raise FileExistsError("Existing switch state")
    slot = root / f"slot{port}"
    if (slot / ".slot").read_text().strip() != str(port):
        raise ValueError("Unexpected slot marker")
    app = slot / "standalone"
    meta = json.loads((app / "BUILD_SOURCE.json").read_bytes())
    build = (app / ".next/BUILD_ID").read_text().strip()
    browser = meta["browser"]
    if not re.fullmatch(r"layout-[0-9a-f]+\.js", browser):
        raise ValueError("Invalid browser asset")
    digest = hashlib.sha256((app / ".next/static/chunks/app" / browser).read_bytes()).hexdigest()
    if (build != meta["build_id"] or digest != meta["browser_sha256"]
            or not re.fullmatch(r"[\w-]{4,80}", build)
            or not re.fullmatch(r"[0-9a-f]{40}", meta["base_commit"])):
        raise ValueError("Release manifest mismatch")
    active = dict(port=port, sha=meta["base_commit"], build=build, browser=browser, digest=digest)
    with (control / "state.json").open("x") as f:
        json.dump(dict(active=active, previous=None, until=0, bad=None), f)
        f.flush()
        os.fsync(f.fileno())


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path, help="Worker ws-auto directory")
    parser.add_argument("port", type=int)
    args = parser.parse_args()
    seed(args.root, args.port)
