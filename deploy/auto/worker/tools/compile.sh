set -euo pipefail
umask 077
export PATH=/node/bin:$PATH HOME=/work/home NEXT_TELEMETRY_DISABLED=1 PYTHONDONTWRITEBYTECODE=1 CI=1 CIRCLE_NODE_TOTAL=4
mkdir -p "$HOME"
cd /work/build
trap 'echo "failed at $LINENO"' ERR
node -v
node /work/package/bin/npm-cli.js -v
echo "test"
python3 -B deploy/workstation-bridge/prepare.py /src/sage_control_plane/codex_router.py /work/router
for file in gnd_router.py model_context.py ws_discovery.py; do
    cmp /work/router/$file /ops/router/$file || { echo 'Dedicated router code changed, incompatible with running gateway';exit 1; }
done
node node_modules/eslint/bin/eslint.js . --max-warnings=0 >/work/lint.log 2>&1
node node_modules/vitest/vitest.mjs run --maxWorkers=3 >/work/test.log 2>&1
echo "types"
node node_modules/typescript/bin/tsc --noEmit --incremental false >/work/types.log 2>&1
echo "build"
node node_modules/next/dist/bin/next build >/work/build.log 2>&1
echo "standalone"
cp -a .next/static .next/standalone/.next/
if test -d public; then cp -a public .next/standalone/; fi
cp quickstart.sh .next/standalone/
node scripts/check_standalone.mjs >/work/startup.log 2>&1
python3 -B /ops/pack.py "$1"
echo "passed"
