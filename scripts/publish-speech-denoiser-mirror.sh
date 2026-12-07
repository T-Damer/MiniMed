#!/usr/bin/env bash
# Publishes the on-device Fast-DPDFNet speech denoiser model (Apache-2.0, derived from
# Ceva-IP/DPDFNet via suyash-singh101/fast-dpdfnet) to its own `datasets/<tag>` mirror branch as
# a plain git blob, which raw.githubusercontent.com serves with browser CORS. The app pins the
# exact byte size and SHA-256 in apps/app/src/features/asr/speech-denoiser-model.ts and
# apps/app/android/app/src/main/java/dev/localmed/search/LocalMedTranscriberPlugin.kt.
#
#   scripts/publish-speech-denoiser-mirror.sh \
#     --tag speech-denoiser-dpdfnet-2026.12.07 \
#     --model ~/models/suyash-singh101/fast-dpdfnet/dpdfnet_baseline_t1_qint8.onnx [--dry-run]
#
# Layout on the branch: models/speech-denoiser/dpdfnet_baseline_t1_qint8.onnx + README.md.
set -euo pipefail

TAG="" MODEL_PATH="" DRY_RUN=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --tag) TAG="${2:?}"; shift 2 ;;
    --model) MODEL_PATH="${2:?}"; shift 2 ;;
    --dry-run) DRY_RUN=1; shift ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done

[[ "$TAG" =~ ^speech-denoiser-dpdfnet-[0-9.]+$ && -f "$MODEL_PATH" ]] || {
  echo "usage: $0 --tag speech-denoiser-dpdfnet-YYYY.MM.DD --model FILE [--dry-run]" >&2
  exit 2
}

FILE_NAME="$(basename "$MODEL_PATH")"
SIZE_BYTES="$(stat -f%z "$MODEL_PATH" 2>/dev/null || stat -c%s "$MODEL_PATH")"
SHA256="$(shasum -a 256 "$MODEL_PATH" | awk '{print $1}')"

REPO="${GITHUB_REPOSITORY:-T-Damer/MiniMed}"
BRANCH="datasets/${TAG}"
REMOTE="https://github.com/${REPO}.git"

if git ls-remote --exit-code --heads "$REMOTE" "$BRANCH" >/dev/null 2>&1; then
  echo "$BRANCH already exists; publish a new tag instead" >&2
  exit 1
fi

echo "  models/speech-denoiser/${FILE_NAME} (${SIZE_BYTES} bytes, sha256=${SHA256})"
echo "-> $BRANCH:models/speech-denoiser/"
[[ "$DRY_RUN" -eq 1 ]] && exit 0

WORKDIR="$(mktemp -d "${TMPDIR:-/tmp}/minimed-speech-denoiser.XXXXXX")"
trap 'rm -rf "$WORKDIR"' EXIT
git -C "$WORKDIR" init -q
git -C "$WORKDIR" checkout -q -b "$BRANCH"
git -C "$WORKDIR" remote add origin "$REMOTE"
mkdir -p "$WORKDIR/models/speech-denoiser"
cp "$MODEL_PATH" "$WORKDIR/models/speech-denoiser/${FILE_NAME}"
cat > "$WORKDIR/README.md" <<EOF
# MiniMed speech denoiser (Fast-DPDFNet)

On-device single-speaker speech enhancement model for personal voice dictation in MiniMed.
Optimised from [Ceva-IP/DPDFNet](https://github.com/ceva-ip/DPDFNet) (\`dpdfnet_baseline.onnx\`,
Apache-2.0) using [suyash-singh101/fast-dpdfnet](https://github.com/suyash-singh101/fast-dpdfnet)
(Apache-2.0, \`optimize --model baseline\`).

| File | Size (bytes) | SHA-256 |
|---|---|---|
| \`models/speech-denoiser/${FILE_NAME}\` | ${SIZE_BYTES} | \`${SHA256}\` |

- Sample rate: 16 kHz mono (\`n_fft=320\`, \`hop_length=160\`, Vorbis window).
- Drop-in compatible with \`sherpa-onnx\` \`OfflineSpeechDenoiserDpdfNetModelConfig\` (Android) and
  \`onnxruntime-web\` (Web/PWA).
- License: Apache License 2.0 (Ceva, Inc. & suyash-singh101).
EOF

git -C "$WORKDIR" add .
git -C "$WORKDIR" -c user.name="$(git config user.name)" -c user.email="$(git config user.email)" \
  commit -q -m "Fast-DPDFNet speech denoiser ${TAG}"
git -C "$WORKDIR" push -q origin "$BRANCH"
echo "published $BRANCH"
