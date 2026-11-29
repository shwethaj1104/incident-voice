#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p runtime/logs runtime/mongo runtime/prometheus
if [ -f runtime/dev.pid ] && kill -0 "$(cat runtime/dev.pid)" 2>/dev/null; then echo "Already running. Use scripts/stop.sh first."; exit 1; fi
[ -f .env ] || { echo "Copy .env.example to .env and configure it first."; exit 1; }
[ -x .venv/bin/python ] || { echo "Run scripts/setup.sh first."; exit 1; }
mongo_bin="$(command -v mongod || true)"; mongo_bin="${mongo_bin:-$PWD/runtime/bin/mongod}"
prom_bin="$(command -v prometheus || true)"; prom_bin="${prom_bin:-$PWD/runtime/bin/prometheus}"
[ -x "$mongo_bin" ] && [ -x "$prom_bin" ] || { echo "Run scripts/install-local-services.sh first."; exit 1; }
for port in 27017 9090 8000 8001 8002 5173 5174; do
 if lsof -tiTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then echo "Port $port is already in use. Stop that service or configure a separate environment."; exit 1; fi
done
echo $$ > runtime/dev.pid
pids=()
cleanup(){ trap - EXIT INT TERM; for pid in "${pids[@]}"; do kill "$pid" 2>/dev/null || true; done; wait || true; rm -f runtime/dev.pid runtime/children.pid; }
trap cleanup EXIT INT TERM
launch(){ "$@" & pids+=("$!"); printf '%s\n' "${pids[@]}" > runtime/children.pid; }
launch "$mongo_bin" --dbpath "$PWD/runtime/mongo" --bind_ip 127.0.0.1 --port 27017 --logpath "$PWD/runtime/logs/mongo.log"
for attempt in {1..30}; do
 if .venv/bin/python -c 'from pymongo import MongoClient; MongoClient("mongodb://127.0.0.1:27017",serverSelectionTimeoutMS=300).admin.command("ping")' 2>/dev/null; then break; fi
 sleep 1
done
launch "$prom_bin" --config.file="$PWD/config/prometheus/prometheus.yml" --storage.tsdb.path="$PWD/runtime/prometheus" --storage.tsdb.retention.time=2d --web.listen-address=127.0.0.1:9090 >runtime/logs/prometheus.log 2>&1
launch .venv/bin/python -m uvicorn apps.pulse_upstream.main:app --host 127.0.0.1 --port 8002 >runtime/logs/upstream.log 2>&1
launch .venv/bin/python -m uvicorn apps.pulse_api.main:app --host 127.0.0.1 --port 8001 >runtime/logs/pulse-server.log 2>&1
launch .venv/bin/python -m uvicorn apps.api.main:app --host 127.0.0.1 --port 8000 >runtime/logs/incident-server.log 2>&1
launch ./node_modules/.bin/vite --config apps/web/vite.config.ts >runtime/logs/web.log 2>&1
launch ./node_modules/.bin/vite --config apps/pulse_web/vite.config.ts >runtime/logs/metals-web.log 2>&1
echo "IncidentVoice: http://127.0.0.1:5173"
echo "Metals lab:    http://127.0.0.1:5174"
echo "Ctrl+C or scripts/stop.sh stops only this project's processes."
while true; do
 for pid in "${pids[@]}"; do kill -0 "$pid" 2>/dev/null || { echo "A project service stopped. Check runtime/logs."; exit 1; }; done
 sleep 2
done
