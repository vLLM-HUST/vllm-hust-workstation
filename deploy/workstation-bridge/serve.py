"""Start the Workstation-only ASGI process after the previous listener exits."""
import errno
import os
from pathlib import Path
import socket
import sys
import time


def main():
    if len(sys.argv) != 2:
        raise SystemExit("Usage: python serve.py <prepared-router-directory>")
    release = Path(sys.argv[1]).resolve(strict=True)
    for module in ("gnd_router.py", "model_context.py", "ws_discovery.py"):
        if not (release / module).is_file():
            raise FileNotFoundError(release / module)
    for name in ("SAGE_ROUTER_KEY_CONFIG", "SAGE_ROUTER_ROUTES_CONFIG",
                 "SAGE_ROUTER_TRAFFIC_DB", "SAGE_ROUTER_TRAFFIC_SNAPSHOT"):
        if not os.environ.get(name):
            raise SystemExit("Missing " + name)
    port = int(os.environ.get("WORKSTATION_ROUTER_PORT", "18186"))
    if port not in (18186, 18196, 18197, 18198):
        raise SystemExit("Unapproved loopback port")
    os.umask(0o077)
    os.environ.setdefault("SAGE_LLM_REQUEST_TIMEOUT_SECONDS", "-1")
    os.environ["PYTHONPATH"] = os.pathsep.join(filter(None, [str(release), os.getenv("PYTHONPATH")]))
    os.chdir(release)
    with socket.socket() as listener:
        listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        print("prepared", flush=True)
        deadline = time.monotonic() + 900
        while True:
            try:
                listener.bind(("127.0.0.1", port))
                break
            except OSError as exc:
                if exc.errno != errno.EADDRINUSE or time.monotonic() >= deadline:
                    raise
                time.sleep(0.03)
        listener.listen(512)
        listener.set_inheritable(True)
        marker = os.getenv("WORKSTATION_ROUTER_STARTED_FILE")
        if marker:
            Path(marker).touch(exist_ok=False)
        print("handover-started", flush=True)
        os.execv(sys.executable, [sys.executable, "-m", "uvicorn", "gnd_router:app",
                                  "--fd", str(listener.fileno()), "--no-access-log"])


if __name__ == "__main__":
    main()
