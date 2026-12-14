from pathlib import Path
import sys,hashlib,re,json,shutil
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
root=Path('.next/standalone')
assert not root.is_symlink() and not list(root.glob('.env*'))
for p in root.rglob('*'):
    if p.is_symlink(): assert root.resolve() in p.resolve(strict=True).parents
html=(root/'.next/server/app/index.html').read_text()
browser=re.findall(r'chunks/app/(layout-[0-9a-f]+\.js)',html)[0]
build=(root/'.next/BUILD_ID').read_text().strip()
assert build in html and '推理栈' not in html and '深度思考：已关闭' in html
info=dict(base_commit=sys.argv[1],build_id=build,browser=browser,
          browser_sha256=sha(root/'.next/static/chunks/app'/browser),
          source_tar_sha256=sha(Path('/work/source.tgz')),lock_sha256=sha(Path('package-lock.json')),
          router_sha256={p.name:sha(p) for p in Path('/work/router').glob('*.py')},
          static=[str(p.relative_to(root/'.next/static')) for p in (root/'.next/static').rglob('*') if p.is_file()])
(root/'BUILD_SOURCE.json').write_text(json.dumps(info,indent=2)+'\n')
shutil.copytree(root,Path('/work/standalone'),symlinks=True)
print('build',build,info['browser_sha256'])
