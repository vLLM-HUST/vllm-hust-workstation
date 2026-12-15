"""Produce a new Web pod template with dedicated, read-only Mod directories."""
import argparse
from copy import deepcopy
import json
from pathlib import Path, PurePosixPath


def configure(original):
    spec = deepcopy(original)
    web, = spec["containers"]
    state, = [m for m in web["volumeMounts"] if m["mountPath"] == "/root/.local/share/workstation/state"]
    source, = [v["hostPath"]["path"] for v in spec["volumes"] if v["name"] == state["name"]]
    base = PurePosixPath(source)
    if not base.is_absolute() or ".." in base.parts or base.parts[-3:] != ("app","workstation","state"):
        raise ValueError("unexpected state location")
    env = web.setdefault("env", [])
    if any(row["name"].startswith("WORKSTATION_MOD_") for row in env):
        raise ValueError("existing Mod configuration must be reviewed")
    env.append(dict(name="WORKSTATION_MOD_ACCESS", value="read-only"))
    for name, key in [("mod-library","WORKSTATION_MOD_DIR"), ("mod-runtime","WORKSTATION_MOD_RUNTIME_DIR")]:
        host = base.parent / name
        mount = PurePosixPath("/var/lib/workstation") / name
        for v in spec["volumes"]:
            path = v.get("hostPath", {}).get("path")
            if v["name"] == name or (path and (host == PurePosixPath(path) or host in PurePosixPath(path).parents or PurePosixPath(path) in host.parents)):
                raise ValueError("overlapping volume")
        for m in web["volumeMounts"]:
            path = PurePosixPath(m["mountPath"])
            if mount == path or mount in path.parents or path in mount.parents:
                raise ValueError("overlapping mount")
        spec["volumes"].append(dict(name=name,hostPath=dict(path=str(host),type="Directory")))
        web["volumeMounts"].append(dict(name=name,mountPath=str(mount),readOnly=True))
        env.append(dict(name=key,value=str(mount)))
    return spec


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("template", type=Path)
    args = parser.parse_args()
    print(json.dumps(configure(json.loads(args.template.read_bytes())),indent=2))
