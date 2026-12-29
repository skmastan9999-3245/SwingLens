#!/bin/sh
set -eu
cd "$(dirname "$0")/runner"
[ -x .venv/bin/python ] || python3 -m venv .venv
.venv/bin/python -c 'import fastapi,uvicorn' 2>/dev/null || .venv/bin/python -m pip install -r requirements.txt
exec .venv/bin/python launch.py "$@"
