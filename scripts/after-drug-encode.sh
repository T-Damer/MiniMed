#!/usr/bin/env bash
# Waits for the currently running encode-all-drugs.ts PID to finish, runs deterministic
# post-cleaning (dedup + route=subcutaneous fix + antidote noise cleanup + unit-aware verifier),
# upgrades all remaining v1/v2/error Tier 1 records with the improved v3 schema, and cleans once more.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

WAIT_PID="${1:-}"
OUT_DIR="${2:-$ROOT/data/build/drug-properties-inkling}"
STOP_FILE="$OUT_DIR/STOP"

echo "[after-drug-encode] Started at $(date -u +%Y-%m-%dT%H:%M:%SZ) | wait_pid=${WAIT_PID:-none} | out=$OUT_DIR"

if [ -n "$WAIT_PID" ]; then
  while kill -0 "$WAIT_PID" 2>/dev/null; do
    sleep 30
  done
  echo "[after-drug-encode] PID $WAIT_PID exited at $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  # Brief grace period for llama-server children to release ports 18082/18083.
  sleep 10
fi

if [ -f "$STOP_FILE" ]; then
  echo "[after-drug-encode] STOP file detected at $STOP_FILE — aborting follow-up job."
  exit 0
fi

echo "[after-drug-encode] Step 1/3: Running deterministic post-cleaner..."
bun scripts/postclean-drug-properties.ts --dir "$OUT_DIR"

if [ -f "$STOP_FILE" ]; then
  echo "[after-drug-encode] STOP file detected before --upgrade-v1 — exiting."
  exit 0
fi

echo "[after-drug-encode] Step 2/3: Launching --upgrade-v1 for remaining v1/v2/error records..."
bun scripts/encode-all-drugs.ts \
  --out "$OUT_DIR" \
  --mode atomic \
  --workers 2 \
  --budget-gib 16 \
  --draft-max 3 \
  --upgrade-v1

if [ -f "$STOP_FILE" ]; then
  echo "[after-drug-encode] STOP file detected after --upgrade-v1 — skipping final dedup."
  exit 0
fi

echo "[after-drug-encode] Step 3/3: Running final deterministic post-cleaner & dedup..."
bun scripts/postclean-drug-properties.ts --dir "$OUT_DIR"
echo "[after-drug-encode] All steps completed at $(date -u +%Y-%m-%dT%H:%M:%SZ)"
