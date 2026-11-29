#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [ -f runtime/dev.pid ]; then
 pid="$(cat runtime/dev.pid)"
 if ps -p "$pid" -o command= | grep -q 'scripts/dev.sh'; then kill -TERM "$pid"; else echo "Stale PID file; no unrelated process was stopped."; fi
else echo "No project process recorded."; fi
