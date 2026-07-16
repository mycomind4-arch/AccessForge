#!/usr/bin/env bash
set -Eeuo pipefail

api_pid=""
web_pid=""

stop_children() {
  trap - EXIT INT TERM
  if [[ -n "$api_pid" ]]; then kill -TERM "$api_pid" 2>/dev/null || true; fi
  if [[ -n "$web_pid" ]]; then kill -TERM "$web_pid" 2>/dev/null || true; fi
  wait "$api_pid" "$web_pid" 2>/dev/null || true
}

trap stop_children EXIT INT TERM

(
  cd /app/apps/api
  export PORT=5103
  exec node --import tsx src/index.ts
) &
api_pid=$!

(
  cd /app/apps/web
  export PORT=5102
  exec node .output/server/index.mjs
) &
web_pid=$!

wait -n "$api_pid" "$web_pid"
exit_code=$?
stop_children
exit "$exit_code"
