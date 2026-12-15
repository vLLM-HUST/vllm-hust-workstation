"""Keep static assets used by tabs running the preceding release."""
import hashlib, json, shutil
from pathlib import Path
old=Path("/prior")
root=Path("/candidate/standalone")
prev=json.loads((old/"BUILD_SOURCE.json").read_text())
old=old/".next/static"
new=root/".next/static"
meta=json.loads((root/"BUILD_SOURCE.json").read_text())
names=prev.get("static") or [str(p.relative_to(old)) for p in old.rglob("*") if p.is_file()]
assert len(names)<5000 and not new.is_symlink() and root.resolve()==root
added=[]
for name in names:
    assert not Path(name).is_absolute() and ".." not in Path(name).parts
    src,dst=old/name,new/name
    assert old in src.resolve(strict=True).parents and new in dst.resolve().parents
    if dst.exists():
        if src.read_bytes()!=dst.read_bytes():
            raise ValueError("Static asset name collision: "+name)
    else:
        dst.parent.mkdir(parents=True,exist_ok=True)
        shutil.copyfile(src,dst)
        added.append(name)
meta["legacy_static"]=added
(root/"BUILD_SOURCE.json").write_text(json.dumps(meta,indent=2)+"\n")
print("legacy assets",len(added))

# Recheck after the untrusted build has exited. This job runs trusted operator
# code only, with the routing baseline and upstream mounted read-only.
from pair import candidate_pair
row=candidate_pair(Path("/candidate"), Path("/ops"), Path("/src/sage_control_plane/codex_router.py"))
if row and row["artifacts"] != meta["router_sha256"]:
    raise ValueError("changed router after packaging")
print("PAIR "+json.dumps(row,sort_keys=True))
