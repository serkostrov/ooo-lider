#!/usr/bin/env bash
set -euo pipefail

: "${LIDER_IMAGE:?Set LIDER_IMAGE to a locally built image}"
export LIDER_IMAGE
export LIDER_BIND_ADDRESS=127.0.0.1
export LIDER_PORT=0

cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.."
compose=(docker compose --file compose.prod.yaml --project-name "lider-smoke-$$")
"${compose[@]}" config --quiet

workdir=$(mktemp -d)

cleanup() {
  local status=$?
  if (( status != 0 )); then
    "${compose[@]}" logs --no-color || true
  fi
  "${compose[@]}" down || true
  rm -r -- "$workdir"
}
trap cleanup EXIT

"${compose[@]}" up -d --no-build --pull never --wait --wait-timeout 45
base_url="http://$("${compose[@]}" port frontend 8080)"
request=(curl --noproxy '*' --max-time 10 --silent --show-error)

"${request[@]}" --fail "$base_url/" -o "$workdir/index.html"
for route in /login /objects/example/edit; do
  "${request[@]}" --fail -D "$workdir/headers" "$base_url$route" -o "$workdir/route.html"
  cmp "$workdir/index.html" "$workdir/route.html"
  grep -qi '^Cache-Control: no-cache' "$workdir/headers"
done

asset=$(sed -nE 's#.*<script[^>]* src="(/assets/[^"]+\.js)".*#\1#p' "$workdir/index.html")
test -n "$asset"
"${request[@]}" --fail -D "$workdir/headers" "$base_url$asset" -o /dev/null
grep -qiE '^Content-Type: (application|text)/javascript' "$workdir/headers"
grep -qi '^Cache-Control: public, max-age=31536000, immutable' "$workdir/headers"
test "$("${request[@]}" -o /dev/null -w '%{http_code}' "$base_url/assets/missing.js")" = 404
"${request[@]}" --fail "$base_url/templates/technadzor.xlsx" -o /dev/null
