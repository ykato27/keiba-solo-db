#!/bin/bash
# Workers Builds の「Deploy command」。更新の処理を動かし、必要なときだけ公開する（keiba/cloud.py）。
# 公開するのは、GitHubの品質チェック（.github/workflows/test.yml）に通った版だけ。通っていない版が main に入ったときは、
# 最後に通った版で毎日の更新を続け、最後に失敗として終わる。
set -euo pipefail
export KEIBA_BEGUN="$(date +%s)"  # 1回20分の上限までの残りを、夜の学習（keiba/study.py）が数える
cd "$(dirname "$0")/.."
# まだ1つも印がないときに使う版。この仕組みを入れる直前に公開していたもの
FIRST="${KEIBA_FIRST:-386a342f5b1c3b44f262e3e69874b0713345f1c1}"
ORIGIN="${KEIBA_ORIGIN:-https://github.com/ykato27/keiba-solo-db.git}"

mark() { git ls-remote "$ORIGIN" "refs/$1/main" | cut -f1; } # checked は通った版、failed は通らなかった版

# 品質チェックの印を待つ。印は、main に入ってから4分ほどで付く。Cloudflareの1回は20分までで、更新に最長12分かかるので、待つのは7分まで
passed() {
  local until=$((SECONDS + ${KEIBA_WAIT:-420})) tip
  while true; do
    if [ "$(mark checked || true)" = "$1" ]; then return 0; fi
    if [ "$(mark failed || true)" = "$1" ]; then echo "この版は品質チェックに通らなかった"; return 1; fi
    tip="$(git ls-remote "$ORIGIN" refs/heads/main | cut -f1 || true)"
    if [ -n "$tip" ] && [ "$tip" != "$1" ]; then echo "もっと新しい版が main に入った"; newer=1; return 1; fi
    if [ "$SECONDS" -ge "$until" ]; then echo "品質チェックの結果が届かない"; return 1; fi
    sleep "${KEIBA_PAUSE:-15}"
  done
}

# 最後に通った版を取る。FIRST を使うのは、印がないと確かめられたときだけ。通信の失敗なら、やり直してもだめなら止まる
fallback() {
  local seen
  if git fetch -q --depth 1 "$ORIGIN" refs/checked/main; then return 0; fi
  seen="$(git ls-remote "$ORIGIN" refs/checked/main)"
  if [ -z "$seen" ]; then git fetch -q --depth 1 "$ORIGIN" "$FIRST"; return; fi
  sleep "${KEIBA_PAUSE:-15}"
  git fetch -q --depth 1 "$ORIGIN" refs/checked/main
}

# 途中で別の版に入れ替えるので、全体を関数にして、先に読み終える
main() {
  if [ "${WORKERS_CI_BRANCH:-main}" != main ]; then echo "main 以外のブランチは公開しない"; exit 0; fi
  if [[ ! "${WORKERS_CI_COMMIT_SHA:-}" =~ ^[0-9a-f]{40}$ ]] && [[ "$(TZ=Asia/Tokyo date +%H)" =~ ^0[1-4]$ ]]; then export KEIBA_WAIT="${KEIBA_WAIT:-0}"; fi # 夜の合図の回は、印を待たずに学習の時間に使う
  export TZ=Asia/Tokyo KEIBA_WORKERS=2 KEIBA_DATA_DIR="${KEIBA_DATA_DIR:-/tmp/keiba-data}"
  # 時刻の合図で動く回は、Cloudflareが版の番号の代わりに「main」を渡す。コードが変わったかを見分けられるよう、番号はGitから読む
  export WORKERS_CI_COMMIT_SHA="$(git rev-parse HEAD 2>/dev/null || echo "${WORKERS_CI_COMMIT_SHA:-}")"
  local held="" status=0 newer=""
  if [ "${KEIBA_STEP:-run}" = run ] && [ "${KEIBA_GATE:-on}" != off ] && ! passed "$WORKERS_CI_COMMIT_SHA"; then # 急ぐときは、ビルドの変数 KEIBA_GATE を off にすると待たずに公開する
    fallback
    held="$WORKERS_CI_COMMIT_SHA"
    git checkout -q --detach FETCH_HEAD
    export WORKERS_CI_COMMIT_SHA="$(git rev-parse HEAD)"
    echo "最後に通った版 ${WORKERS_CI_COMMIT_SHA:0:7} で続ける"
  fi
  mkdir -p "$KEIBA_DATA_DIR"
  # Cloudflareの自動の準備は、使わない torch まで入れて4分以上かかるので切ってある（SKIP_DEPENDENCY_INSTALL）。必要なものだけをここで入れる
  if [ -n "$held" ] || [ ! -d node_modules/wrangler ]; then npm ci --ignore-scripts --no-audit --no-fund; fi # 公開の鍵がある所なので、部品が入れるときに動かす処理は止める
  command -v uv > /dev/null || pip install -q uv==0.14.0 # 版を決めておく。上げるときは .github/workflows/test.yml もそろえる
  uv run --frozen --no-default-groups python -u -m keiba.cloud "${KEIBA_STEP:-run}" || status=$?  # ビルドの変数 KEIBA_STEP を check にすると予行になる
  if [ -n "$held" ] && [ -z "$newer" ]; then echo "新しい版 ${held:0:7} は公開していない。GitHubの品質チェックを確かめる"; exit 1; fi
  exit "$status"
}
main
