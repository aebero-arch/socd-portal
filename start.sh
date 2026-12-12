#!/usr/bin/env bash
# SOCD Portal startup script for macOS and Linux (the Mac version of start.bat).
# Sets up Python and Node dependencies if needed, starts the API on port 8000
# in the background, and starts the website on port 3000. Ctrl+C stops both.
set -euo pipefail

cd "$(dirname "$0")"

echo "=========================================="
echo "      STARTING SOCD PORTAL SERVERS"
echo "=========================================="

if [ ! -f ".env.local" ]; then
  echo "Missing .env.local. Copy .env.local.example to .env.local and fill it in."
  exit 1
fi

# 1. Python virtual environment
if [ ! -d ".venv" ]; then
  echo "[1/4] Creating Python virtual environment..."
  python3 -m venv .venv
fi

echo "[2/4] Checking Python dependencies..."
.venv/bin/python -m pip install -q --upgrade pip
.venv/bin/python -m pip install -q -r backend/requirements.txt

# 2. Node dependencies
if [ ! -d "node_modules" ]; then
  echo "[3/4] Installing Node dependencies..."
  npm install
else
  echo "[3/4] Node dependencies already installed."
fi

echo "[4/4] Starting servers..."

# Start FastAPI in the background and stop it when this script exits.
echo "Starting FastAPI backend on http://127.0.0.1:8000 ..."
(cd backend && exec ../.venv/bin/uvicorn main:app --host 127.0.0.1 --port 8000 --reload) &
BACKEND_PID=$!
trap 'echo; echo "Stopping backend..."; kill "$BACKEND_PID" 2>/dev/null || true' EXIT INT TERM

echo "Starting Next.js frontend..."
echo "The portal will be available at http://localhost:3000"
npm run dev
