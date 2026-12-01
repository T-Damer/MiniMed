#!/usr/bin/env bash
# Detached launcher for local Inkling 2 Mini КР classifier-extractor (port 18084).
# Uses start_new_session=True so the daemon survives parent shell exit cleanly.
# Usage:
#   bash scripts/encode-all-kr.sh start [--limit N]
#   bash scripts/encode-all-kr.sh status
#   bash scripts/encode-all-kr.sh stop
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT_DIR="${ROOT}/data/build/kr-encoded"
PID_FILE="${OUT_DIR}/runner.pid"
LOG_FILE="${OUT_DIR}/runner.log"
STOP_FILE="${OUT_DIR}/STOP"

cmd="${1:-status}"
shift || true

case "${cmd}" in
  start)
    mkdir -p "${OUT_DIR}"
    rm -f "${STOP_FILE}"
    if [[ -f "${PID_FILE}" ]] && kill -0 "$(cat "${PID_FILE}")" 2>/dev/null; then
      echo "encode-all-kr already running (pid $(cat "${PID_FILE}"))."
      exit 0
    fi
    python3 - "${ROOT}" "${LOG_FILE}" "${PID_FILE}" "$@" <<'PY'
import os, subprocess, sys
root, log_file, pid_file, *extra = sys.argv[1:]
env = {k: v for k, v in os.environ.items() if k.lower() not in ("http_proxy", "https_proxy", "all_proxy")}
cmd = ["bun", os.path.join(root, "scripts/encode-all-kr.ts"), *extra]
with open(log_file, "ab") as log_fh:
    proc = subprocess.Popen(
        cmd,
        cwd=root,
        env=env,
        stdin=subprocess.DEVNULL,
        stdout=log_fh,
        stderr=log_fh,
        start_new_session=True,
    )
with open(pid_file, "w") as pf:
    pf.write(f"{proc.pid}\n")
print(f"Started encode-all-kr daemon (pid {proc.pid}). Log: {log_file}")
PY
    ;;
  status)
    if [[ -f "${PID_FILE}" ]] && kill -0 "$(cat "${PID_FILE}")" 2>/dev/null; then
      echo "RUNNING (pid $(cat "${PID_FILE}"))"
    else
      echo "STOPPED"
    fi
    if [[ -f "${OUT_DIR}/progress.json" ]]; then
      cat "${OUT_DIR}/progress.json"
    fi
    ;;
  stop)
    touch "${STOP_FILE}"
    echo "Created ${STOP_FILE}; runner will stop cleanly after current КР."
    ;;
  *)
    echo "Usage: $0 {start|status|stop} [extra args...]" >&2
    exit 1
    ;;
esac
