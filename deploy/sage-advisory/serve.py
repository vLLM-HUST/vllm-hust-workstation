"""Launch the audited, read-only SAGE contract on IPv4 loopback only."""
import hashlib
import json
from pathlib import Path
import sys

# RIDE-Lab/SAGE 7e74e8454935e4314671abc6921b9c29c798a7d8
FILES = {
    "src/sage/runtime/answer_advisory.py": "d21e02dd126fbc10d9a8175525e720ad9193239be36ac3ff07b3913c36603181",
    "src/sage/serving/advisory_server.py": "89eeccf51aeafd9d50c21cd7c0b78e1c96d3b2b2ef5981b92ee80b404a1de90a",
    "docs/advisory-kv-cache-contract.json": "70e0637ba60cc6cbee7784eafe2d09bacee16c8961cb15a3cfdace32fff5f669",
}


def run(root, port):
    for name, digest in FILES.items():
        if hashlib.sha256((root / name).read_bytes()).hexdigest() != digest:
            raise ValueError("unexpected SAGE artifact")
    sys.path.insert(0, str(root / "src"))
    from sage.serving.advisory_server import create_server

    catalog = json.loads((root / "docs/advisory-kv-cache-contract.json").read_bytes())
    server = create_server(catalog, port)

    class Handler(server.RequestHandlerClass):
        def do_HEAD(self):
            self.send_response(405 if self.path == "/audit" else 404)
            if self.path == "/audit":
                self.send_header("Allow", "POST")
            self.end_headers()

    server.RequestHandlerClass = Handler
    server.handle_error = lambda *_: None  # never print tracebacks for untrusted input
    server.serve_forever()


if __name__ == "__main__":
    run(Path(sys.argv[1]).resolve(), int(sys.argv[2]))
