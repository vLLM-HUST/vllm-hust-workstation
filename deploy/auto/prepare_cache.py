"""Stage the locked dependency cache before the first isolated build."""
import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]


def populate(tools, checkout):
    lock = json.loads((ROOT / "deploy/instance-control-source-lock.json").read_bytes())
    rev = lock["sourceSha"]
    if not re.fullmatch("[0-9a-f]{40}", rev):
        raise ValueError("Invalid source commit")
    if (tools / "dependency").exists() or (tools / "dep.json").exists():
        raise FileExistsError("Only populate a fresh worker bundle")
    with tempfile.TemporaryDirectory(dir=tools) as tmp:
        cache = Path(tmp) / "dependency"
        blobs = {}
        for name in sorted(set(lock["files"]) | {"config/extension-catalog-v1.json"}):
            p = PurePosixPath(name)
            if p.is_absolute() or ".." in p.parts or "\\" in name or ":" in name:
                raise ValueError(name)
            data = subprocess.check_output(["git", "-C", str(checkout), "cat-file", "blob", rev + ":" + name])
            if name in lock["files"] and hashlib.sha256(data).hexdigest() != lock["files"][name]:
                raise ValueError("Source lock mismatch for " + name)
            target = cache / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)
            digest = hashlib.sha1(b"blob %d\0" % len(data) + data).hexdigest()
            blobs[name] = dict(mode="100644", sha=digest)
        cache.rename(tools / "dependency")
        (tools / "dep.json").write_bytes(json.dumps(blobs, sort_keys=True).encode())
        (tools / "dep.sha").write_bytes((rev + "\n").encode())


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("tools", type=Path)
    parser.add_argument("--checkout", type=Path, default=ROOT / "deps/vllm-hust-dev-hub")
    args = parser.parse_args()
    populate(args.tools, args.checkout)
