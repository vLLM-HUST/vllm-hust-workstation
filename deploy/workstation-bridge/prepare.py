"""Build the dedicated Workstation router from a pinned sage-control-plane source."""
import argparse
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

HERE = Path(__file__).resolve().parent
BASE = "fd03843ce2a815050b2c8edf0a3e0fd6b414f3f21e170f3e7c2a0eeef46f7524"
ROUTER = "67091f8cbffe277a169afdc568b5f77da631c3be02edc6ad1042e0a63cea7a65"


def build(source: Path, destination: Path) -> None:
    data = source.read_bytes()
    if hashlib.sha256(data).hexdigest() != BASE:
        raise ValueError("Unexpected codex_router.py. Review the control-plane version and patch.")
    if destination.exists():
        raise FileExistsError(destination)
    with tempfile.TemporaryDirectory(dir=destination.parent.resolve()) as tmp:
        target = Path(tmp) / "router"
        target.mkdir()
        output = target / "gnd_router.py"
        output.write_bytes(data)
        subprocess.run(
            ["git", "-c", "core.autocrlf=false", "apply", "--no-index", str(HERE / "gnd_router.patch")],
            cwd=target, check=True, env={**os.environ, "GIT_CEILING_DIRECTORIES": tmp},
        )
        if hashlib.sha256(output.read_bytes()).hexdigest() != ROUTER:
            raise ValueError("Unexpected Workstation router hash")
        for module in ("model_context.py", "ws_discovery.py"):
            shutil.copyfile(HERE / module, target / module)
        for module in target.glob("*.py"):
            compile(module.read_bytes(), str(module), "exec")
        target.rename(destination)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="sage_control_plane/codex_router.py")
    parser.add_argument("destination", type=Path, help="new release directory, must not exist")
    args = parser.parse_args()
    build(args.source, args.destination)
