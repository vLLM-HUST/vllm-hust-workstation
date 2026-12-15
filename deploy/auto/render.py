"""Render the trusted Workstation publisher into a fresh offline staging directory."""
import argparse
import json
import os
from pathlib import Path
import re
import tempfile

HERE = Path(__file__).resolve().parent
FILES = (
    "controller/pair.py", "controller/backend.py", "controller/jobs.py.in", "controller/publish.py",
    "controller/template.json.in", "controller/workstation-main-9470.service.in",
    "controller/workstation-main-9470.timer", "worker/control/gate.py",
    "worker/tools/assets.py", "worker/tools/compile.sh", "worker/tools/fetch.sh",
    "worker/tools/pack.py", "worker/tools/source.py", "worker/tools/verify.py",
)
PATH_KEYS = ("CONTROLLER_DIR", "SITE_ROOT", "KUBECONFIG")


def validate(site):
    if set(site) != {*PATH_KEYS, "NODE", "IMAGE", "NAMESPACE"}:
        raise ValueError("Expected the six keys in site.example.json")
    for key in PATH_KEYS:
        if not re.fullmatch(r"(?:/[A-Za-z0-9_][A-Za-z0-9_.-]*)+", site[key]):
            raise ValueError(key)
    for key in ("NODE", "NAMESPACE"):
        labels = site[key].split(".")
        if (key == "NAMESPACE" and len(labels) != 1) or len(site[key]) > 253:
            raise ValueError(key)
        if any(not re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", s) for s in labels):
            raise ValueError(key)
    if not re.fullmatch(r"[a-z0-9][a-z0-9._:/-]+@sha256:[0-9a-f]{64}", site["IMAGE"]):
        raise ValueError("Pin IMAGE by sha256 digest")


def render(site, destination):
    validate(site)
    if destination.exists():
        raise FileExistsError(destination)
    with tempfile.TemporaryDirectory(dir=destination.parent) as tmp:
        out = Path(tmp) / "rendered"
        for name in FILES:
            text = (HERE / name).read_text(encoding="utf-8")
            if name.endswith(".in"):
                text = re.sub(r"@([A-Z_]+)@", lambda m: site[m[1]], text)
                name = name[:-3]
            target = out / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(text.encode())
        (out/"worker/tools/pair.py").write_bytes((out/"controller/pair.py").read_bytes())
        for folder in ("controller", "worker/control"):
            (out / folder / "probe.py").write_bytes((HERE / "probe.py").read_bytes())
        for port in (3017, 3018, 3019):
            slot = out / "worker" / f"slot{port}"
            slot.mkdir()
            (slot / ".slot").write_bytes(f"{port}\n".encode())
        # A cold build fetches the locked submodule. An optional cache can replace this marker.
        (out / "worker/tools/dep.sha").write_bytes(b"unseeded\n")
        json.loads((out / "controller/template.json").read_bytes())
        for path in out.rglob("*.py"):
            compile(path.read_bytes(), str(path), "exec")
        out.rename(destination)


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("site", type=Path)
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    render(json.loads(args.site.read_bytes()), args.destination)
