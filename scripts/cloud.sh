#!/bin/bash
# Workers Builds の「Deploy command」。更新の処理を動かし、必要なときだけ公開する（keiba/cloud.py）。
set -euo pipefail
cd "$(dirname "$0")/.."
if [ "${WORKERS_CI_BRANCH:-main}" != main ]; then echo "main 以外のブランチは公開しない"; exit 0; fi
export TZ=Asia/Tokyo KEIBA_WORKERS=2 KEIBA_DATA_DIR="${KEIBA_DATA_DIR:-/tmp/keiba-data}"
mkdir -p "$KEIBA_DATA_DIR"
command -v uv > /dev/null || pip install -q uv
exec uv run --frozen --no-default-groups python -u -m keiba.cloud run
