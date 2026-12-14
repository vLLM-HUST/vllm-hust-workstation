"""Fetch the exact public release into an unused, exclusively mounted slot."""
import os, subprocess, tarfile, json, hashlib, shutil, re, sys, stat
from pathlib import Path
repo = "vLLM-HUST/vllm-hust-workstation"
dep = "vLLM-HUST/vllm-hust-dev-hub"
sha = sys.argv[1]
assert re.fullmatch("[0-9a-f]{40}",sha)
os.umask(0o077)
os.chdir("/work")
def download(url):
    return subprocess.check_output(["curl","--proto","=https","--proto-redir","=https",
        "-fsSL","--max-time","100","--retry","2","--max-filesize","41943040",url],timeout=320)
def git_tree(project,rev):
    data=json.loads(download("https://api.github.com/repos/"+project+"/git/trees/"+rev+"?recursive=1"))
    assert not data["truncated"] and data["sha"]==rev
    return {r["path"]:r for r in data["tree"] if r["type"]!="tree"}
def matches(data,row):
    return hashlib.sha1(b"blob %d\0"%len(data)+data).hexdigest()==row["sha"]
def write(p,data,row):
    assert not p.is_absolute() and ".." not in p.parts and row["mode"] in ("100644","100755")
    assert matches(data,row),p
    p.parent.mkdir(parents=True,exist_ok=True)
    with p.open("xb") as f:f.write(data)
    p.chmod(int(row["mode"],8)&0o777)
assert Path("/work").is_mount() or os.path.ismount("/work") or Path("/work/.slot").is_file()
assert Path(".slot").read_text().strip()==sys.argv[2]
tree=git_tree(repo,sha)
payload=download("https://codeload.github.com/"+repo+"/tar.gz/"+sha)
for entry in ("build","package","standalone","router","source.tgz","home","test.log","build.log","types.log","ci.log","startup.log","lint.log","fixture.log"):
    p=Path(entry)
    if p.is_symlink() or p.is_file(): p.unlink()
    elif p.is_dir(): shutil.rmtree(p)
assert shutil.disk_usage(".").free > 15*1024**3
Path("source.tgz").write_bytes(payload)
seen=set()
with tarfile.open("source.tgz") as a:
    for f in a:
        if f.isdir(): continue
        assert f.isfile()
        path=f.name.split("/",1)[1]
        assert path not in seen and path in tree
        seen.add(path)
        write(Path("build",path),a.extractfile(f).read(),tree[path])
assert seen=={p for p,r in tree.items() if r["type"]=="blob"}
module="deps/vllm-hust-dev-hub"
pin=tree[module]["sha"]
lock=json.load(open("build/deploy/instance-control-source-lock.json"))
assert pin==lock["sourceSha"]
# Reuse only checked files of the locked submodule; otherwise get its pinned tree.
base=Path("/ops/dependency")
if pin==Path("/ops/dep.sha").read_text().strip():
    files=json.load(open("/ops/dep.json"))
    for path in set(lock["files"])|{"config/extension-catalog-v1.json"}:
        data=(base/path).read_bytes()
        write(Path("build",module,path),data,files[path])
else:
    files=git_tree(dep,pin)
    for path in set(lock["files"])|{"config/extension-catalog-v1.json"}:
        assert ".." not in Path(path).parts and not Path(path).is_absolute()
        data=download("https://raw.githubusercontent.com/"+dep+"/"+pin+"/"+path)
        write(Path("build",module,path),data,files[path])
for path,digest in lock["files"].items():
    assert hashlib.sha256(Path("build",module,path).read_bytes()).hexdigest()==digest
assert not Path("build/.npmrc").exists()
assert not any(p.name!=".env.example" for p in Path("build").glob(".env*"))
for k,v in json.load(open("build/package-lock.json"))["packages"].items():
    if not k:continue
    assert v.get("resolved","https://registry.npmjs.org/").startswith("https://registry.npmjs.org/") and v["integrity"].startswith("sha512-")
shutil.copyfile("/ops/brand.env","build/.env.production")
assert hashlib.sha256(Path("/ops/npm.tgz").read_bytes()).hexdigest()=="4bfba8a0c823024d1926ec9d97a37a00eb60fd2adf44b3d34a686fc32e8f51e4"
subprocess.run(["tar","-xzf","/ops/npm.tgz"],check=True)
print("Verified",sha,len(seen),"Git blobs, submodule",pin,flush=True)
