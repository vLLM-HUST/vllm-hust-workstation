"""Bind approved immutable loopback routers to Web releases. Never start or stop a router."""
from hashlib import sha256
import json
from pathlib import Path
import re

FILES = ("gnd_router.py", "model_context.py", "ws_discovery.py")


def digest(path):
    if path.is_symlink() or not path.is_file():
        raise ValueError("expected a regular file")
    return sha256(path.read_bytes()).hexdigest()


def identity(source, folder):
    if folder.is_symlink() or {p.name for p in folder.iterdir()} != set(FILES):
        raise ValueError("unexpected router installation")
    return dict(source=digest(source), artifacts={name:digest(folder/name) for name in FILES})


def select(table, candidate):
    seen = set()
    matches = []
    if not isinstance(table, list) or not table:
        raise ValueError("no approved routes")
    for row in table:
        if (set(row) != {"source","artifacts","port","deployment","config_sha256"}
                or type(row["port"]) is not int or row["port"] not in {18186,18196,18197,18198}
                or not re.fullmatch("[a-z][a-z0-9-]{1,61}[a-z0-9]",row["deployment"])
                or set(row["artifacts"]) != set(FILES)
                or not all(re.fullmatch("[0-9a-f]{64}",x) for x in
                           [row["source"],row["config_sha256"],*row["artifacts"].values()])
                or row["port"] in seen or row["deployment"] in seen):
            raise ValueError("invalid or ambiguous router registration")
        seen.update((row["port"],row["deployment"]))
        if candidate == {"source":row["source"], "artifacts":row["artifacts"]}:
            matches.append(row)
    if len(matches) != 1:
        raise ValueError("unapproved or ambiguous dedicated router build")
    return matches[0]


def validate(row, observed):
    if not isinstance(observed, dict) or observed.get("owns") is not True:
        raise ValueError("listener ownership unconfirmed")
    if observed != dict(source=row["source"], artifacts=row["artifacts"],
                         config_sha256=row["config_sha256"], owns=True):
        raise ValueError("router source, configuration or listener changed")


def candidate_pair(work, ops, source):
    built = identity(source,work/"router")
    registry = ops/"router-bindings.json"
    if registry.exists():
        row=select(json.loads(registry.read_bytes()),built)
        return row
    # Installations without an approved pair table retain the original byte lock.
    if any(digest(ops/"router"/name) != built["artifacts"][name] for name in FILES):
        raise ValueError("dedicated router changed without approval")
    return None


# Read immutable mounted artifacts and the listener owned by PID 1. The only
# parameter passed into the pod is a previously validated numeric port.
INSPECT = """
import hashlib,json,os,pathlib,sys
from pathlib import Path
port=int(sys.argv[1])
fds={os.readlink(p) for p in Path('/proc/1/fd').iterdir() if p.is_symlink()}
owners=[a[9] for a in (line.split() for line in open('/proc/net/tcp'))
        if a[1]=='0100007F:%04X'%port and a[3]=='0A']
def digest(path):
    p=Path(path)
    if p.is_symlink() or not p.is_file():raise ValueError('invalid file')
    if p.resolve() != p or not (os.statvfs(p).f_flag & os.ST_RDONLY):
        raise ValueError('router artifact must be on a read-only mount')
    return hashlib.sha256(p.read_bytes()).hexdigest()
base=Path('/candidate/router')
root='/root/.local/share/'
routes=next(x.split(b"=",1)[1].decode() for x in Path("/proc/1/environ").read_bytes().split(bytes([0]))
            if x.startswith(b"SAGE_ROUTER_ROUTES_CONFIG="))
if routes not in (str(base/"routes.json"),root+"workstation/config/routes.json"):
    raise ValueError("unexpected active routes file")
print(json.dumps(dict(owns=len(owners)==1 and 'socket:['+owners[0]+']' in fds,
    source=digest(root+'gennova-business/ws-rc13/src/sage_control_plane/codex_router.py'),
    config_sha256=digest(routes),
    artifacts={f:digest(base/f) for f in ('gnd_router.py','model_context.py','ws_discovery.py')})))
"""


def check_live(row, kubectl):
    if row is not None:
        select([row], dict(source=row["source"],artifacts=row["artifacts"]))
        observed=kubectl("exec","deploy/"+row["deployment"],"--","python3","-B","-c",INSPECT,str(row["port"]))
        validate(row,json.loads(observed))
