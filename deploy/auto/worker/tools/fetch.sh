set -euo pipefail
umask 077
export NODE_OPTIONS=--dns-result-order=ipv4first PATH=/node/bin:$PATH HOME=/work/home NEXT_TELEMETRY_DISABLED=1 PYTHONDONTWRITEBYTECODE=1 CI=1
mkdir -p "$HOME"
cd /work
python3 -B /ops/source.py "$1" "$2"
mkdir -p "$HOME"
cd /work/build
trap 'echo "install failed at $LINENO"; tail -4 /work/ci.log' ERR
node -v
node /work/package/bin/npm-cli.js -v
echo "install"
node /work/package/bin/npm-cli.js ci --ignore-scripts --no-audit --no-fund --prefer-offline --fetch-retries=2 --fetch-retry-mintimeout=2000 --fetch-timeout=65000 --registry=https://registry.npmjs.org >/work/ci.log 2>&1
echo installed
