#!/usr/bin/env bash
# Detached launcher for the local GLM-OCR VLM repair & validation daemon (<4 GiB RAM).
# Runs alongside Inkling 2 Mini on Apple Silicon Metal (port 18085), continuously
# repairing flagged OCR/table docs from data/build/drug-properties-inkling/flaws.jsonl.
#
# Usage:
#   bash scripts/vlm-ocr-repair.sh start [--limit N] [--dpi 180]
#   bash scripts/vlm-ocr-repair.sh status
#   bash scripts/vlm-ocr-repair.sh stop
#   bash scripts/vlm-ocr-repair.sh log
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT_DIR="${ROOT}/data/build/grls-vlm-ocr"
PID_FILE="${OUT_DIR}/runner.pid"
LOG_FILE="${OUT_DIR}/run.log"
STOP_FILE="${OUT_DIR}/STOP"

cmd="${1:-status}"
shift || true

case "${cmd}" in
  start)
    mkdir -p "${OUT_DIR}"
    rm -f "${STOP_FILE}"
    if [[ -f "${PID_FILE}" ]] && kill -0 "$(cat "${PID_FILE}")" 2>/dev/null; then
      echo "GLM-OCR repair already running (pid $(cat "${PID_FILE}"))."
      exit 0
    fi
    python3 - "${ROOT}" "${LOG_FILE}" "${PID_FILE}" "$@" <<'PY'
import os, subprocess, sys
root, log_file, pid_file, *extra = sys.argv[1:]
cmd = [
    "uv", "run", "--project", "tools/ingest",
    "python", "scripts/vlm-ocr-repair.py",
    "--from-flaws", "--watch", "--retry-rejected",
    *extra,
]
with open(log_file, "ab") as log_fh:
    proc = subprocess.Popen(
        cmd,
        cwd=root,
        stdin=subprocess.DEVNULL,
        stdout=log_fh,
        stderr=log_fh,
        start_new_session=True,
    )
with open(pid_file, "w") as pf:
    pf.write(f"{proc.pid}\n")
print(f"Started GLM-OCR repair daemon (pid {proc.pid}). Log: {log_file}")
PY
    ;;
  status)
    if [[ -f "${PID_FILE}" ]] && kill -0 "$(cat "${PID_FILE}")" 2>/dev/null; then
      echo "RUNNING (pid $(cat "${PID_FILE}"))"
      ps -o pid,rss,state,command -p "$(cat "${PID_FILE}")" || true
      pgrep -fl "apple-vision-ocr|Qwen3VL-4B-Instruct" || true
    else
      echo "STOPPED"
    fi
    if [[ -f "${OUT_DIR}/progress.json" ]]; then
      cat "${OUT_DIR}/progress.json"
    fi
    ;;
  stop)
    touch "${STOP_FILE}"
    if [[ -f "${PID_FILE}" ]] && kill -0 "$(cat "${PID_FILE}")" 2>/dev/null; then
      kill -TERM "$(cat "${PID_FILE}")" || true
      echo "Sent SIGTERM to pid $(cat "${PID_FILE}")"
    else
      echo "Not running."
    fi
    ;;
  log)
    tail -n 60 "${LOG_FILE}" 2>/dev/null || echo "No log yet."
    ;;
  *)
    echo "Usage: $0 {start|status|stop|log} [extra args...]" >&2
    exit 1
    ;;
esac
