#!/bin/bash
# Workers Builds の「Deploy command」。更新の処理を動かし、必要なときだけ公開する（keiba/cloud.py）。
set -euo pipefail
cd "$(dirname "$0")/.."
if [ "${WORKERS_CI_BRANCH:-main}" != main ]; then echo "main 以外のブランチは公開しない"; exit 0; fi
export TZ=Asia/Tokyo KEIBA_WORKERS=2 KEIBA_DATA_DIR="${KEIBA_DATA_DIR:-/tmp/keiba-data}"
# 時刻の合図で動く回は、Cloudflareが版の番号の代わりに「main」を渡す。コードが変わったかを見分けられるよう、番号はGitから読む
export WORKERS_CI_COMMIT_SHA="$(git rev-parse HEAD 2>/dev/null || echo "${WORKERS_CI_COMMIT_SHA:-}")"
mkdir -p "$KEIBA_DATA_DIR"
# Cloudflareの自動の準備は、使わない torch まで入れて4分以上かかるので切ってある（SKIP_DEPENDENCY_INSTALL）。必要なものだけをここで入れる
[ -d node_modules/wrangler ] || npm ci --no-audit --no-fund
command -v uv > /dev/null || pip install -q uv
exec uv run --frozen --no-default-groups python -u -m keiba.cloud "${KEIBA_STEP:-run}"  # ビルドの変数 KEIBA_STEP を check にすると予行になる
