#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$PWD/runtime/bin:$PATH"
command -v node >/dev/null || { echo "Install Node.js 22+ first."; exit 1; }
mkdir -p runtime/bin runtime/models runtime/logs runtime/mongo runtime/prometheus
if ! command -v uv >/dev/null; then
  echo "Install uv first: https://docs.astral.sh/uv/getting-started/installation/"
  exit 1
fi
export UV_PYTHON_INSTALL_DIR="$PWD/runtime/python"
uv python install 3.12
uv venv --seed --python 3.12 .venv
uv pip install --python .venv/bin/python -r requirements.lock
npm ci
if [ ! -f .env ]; then
 cp .env.example .env
 .venv/bin/python -c 'from pathlib import Path; import secrets; p=Path(".env"); p.write_text(p.read_text().replace("replace-with-a-long-random-local-secret",secrets.token_urlsafe(40)))'
fi
echo "Base dependencies ready. Run scripts/install-local-services.sh for MongoDB and Prometheus."
