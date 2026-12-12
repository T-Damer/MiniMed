#!/usr/bin/env bash
# Builds only the owned typo kernel with pinned ScriptC in a network-disabled Linux ARM64 container.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
assets="$root/scripts/scriptc-android"
generated="$root/.local/scriptc/android"
output="$generated/jniLibs/arm64-v8a"
image="minimed-scriptc-benchmark:0.5.2"
kernel="$root/packages/search-lexical/src/word-typo-kernel.ts"
sdk="${ANDROID_HOME:-/opt/homebrew/share/android-commandlinetools}"
ndk="$sdk/ndk/27.3.13750724/toolchains/llvm/prebuilt"
case "$(uname -s)" in
  Darwin) host=darwin-x86_64 ;;
  Linux) host=linux-x86_64 ;;
  *) echo "Unsupported Android NDK host." >&2; exit 1 ;;
esac
clang="$ndk/$host/bin/aarch64-linux-android26-clang"
test -x "$clang" || { echo "Android NDK 27.3.13750724 is required." >&2; exit 1; }
scratch="$(mktemp -d "${TMPDIR:-/tmp}/minimed-scriptc.XXXXXXXX")"
trap 'rm -rf "$scratch"' EXIT
mkdir -p "$scratch"/{input,toolchain,runtime,zig,out}
chmod 777 "$scratch/out"

compiler_sha=6adabe43ced38b5ba0e59756eb52229930a1e994c924de7ca50950bb5ea55cdf
runtime_integrity='qFgCb9+imfjlc6TvmeK2Q4B02/vyldfw9ER7XY5tD7vc/y2Ql9c/An2r6pkhnUYYd1YnhCwWrpdMQJkKd0SPrg=='
zig_sha=958ed7d1e00d0ea76590d27666efbf7a932281b3d7ba0c6b01b0ff26498f667f
compiler_url=https://github.com/vercel-labs/scriptc/releases/download/v0.5.2/scriptc-0.5.2-linux-arm64-gnu.tar.gz
runtime_url=https://registry.npmjs.org/@scriptc/runtime-android-arm64/-/runtime-android-arm64-0.5.2.tgz
zig_url=https://ziglang.org/download/0.15.2/zig-aarch64-linux-0.15.2.tar.xz

fingerprint="$(cat "$kernel" "$assets"/{entry.ts.in,profile.json,tsconfig.json.in,bridge.c,Dockerfile} "$0" | shasum -a 256 | cut -d ' ' -f 1)"
if [ -s "$output/libminimed-spelling.so" ] && [ -f "$output/source.sha256" ] &&
  [ -s "$generated/assets/licenses/scriptc/LICENSE" ] &&
  [ "$(cat "$output/source.sha256")" = "$fingerprint" ]; then
  echo "ScriptC Android spelling library is current."
  exit 0
fi

if ! docker image inspect --format '{{.Os}}/{{.Architecture}}' "$image" 2>/dev/null | grep -qx 'linux/arm64'; then
  printf 'Build the ARM64 toolchain image first:\n  docker build --platform linux/arm64 -t %s %q\n' "$image" "$assets" >&2
  exit 1
fi

curl --fail --silent --show-error --location --retry 2 "$compiler_url" -o "$scratch/compiler.tar.gz"
curl --fail --silent --show-error --location --retry 2 "$runtime_url" -o "$scratch/runtime.tgz"
curl --fail --silent --show-error --location --retry 2 "$zig_url" -o "$scratch/zig.tar.xz"
printf '%s  %s\n%s  %s\n' "$compiler_sha" "$scratch/compiler.tar.gz" "$zig_sha" "$scratch/zig.tar.xz" | shasum -a 256 --check -
test "$(openssl dgst -sha512 -binary "$scratch/runtime.tgz" | openssl base64 -A)" = "$runtime_integrity"
tar -xzf "$scratch/compiler.tar.gz" -C "$scratch/toolchain"
tar -xzf "$scratch/runtime.tgz" -C "$scratch/runtime" --strip-components=1
tar -xJf "$scratch/zig.tar.xz" -C "$scratch/zig" --strip-components=1
cat "$kernel" "$assets/entry.ts.in" > "$scratch/input/kernel.ts"
cp "$assets/profile.json" "$scratch/input/"
cp "$assets/tsconfig.json.in" "$scratch/input/tsconfig.json"

# A plain Linux userspace; Zig and ScriptC are provided by the checksum-verified mounts.
docker run --rm --pull=never --platform linux/arm64 --network none --cap-drop ALL \
  --security-opt no-new-privileges --user 65534:65534 --pids-limit 256 --memory 4g --cpus 2 \
  --read-only --tmpfs /tmp:rw,exec,size=2g,mode=1777 \
  --mount "type=bind,source=$scratch/toolchain,target=/opt/scriptc,readonly" \
  --mount "type=bind,source=$scratch/runtime,target=/opt/runtime,readonly" \
  --mount "type=bind,source=$scratch/zig,target=/opt/zig,readonly" \
  --mount "type=bind,source=$scratch/input,target=/input,readonly" \
  --mount "type=bind,source=$scratch/out,target=/out" \
  --entrypoint sh "$image" -eu -c '
    export HOME=/tmp CI=1 PATH=/opt/zig:$PATH
    export SCRIPTC_TARGET=aarch64-linux-android SCRIPTC_RUNTIME_PACK=/opt/runtime
    mkdir /tmp/work
    cp /input/* /tmp/work/
    cd /tmp/work
    /opt/scriptc/bin/scriptc build --lib --profile profile.json -o /out/minimed.lib.a
  '
"$clang" -shared -fPIC -O2 -fvisibility=hidden -Wl,-z,max-page-size=16384 -Wl,--no-undefined \
  -Wl,--exclude-libs,ALL -Wl,--strip-debug "$assets/bridge.c" "$scratch/out/minimed.lib.a" \
  -llog -ldl -lm -o "$scratch/libminimed-spelling.so"
license_dir="$generated/assets/licenses/scriptc"
mkdir -p "$output" "$license_dir"
cp "$scratch/runtime/LICENSE" "$license_dir/"
for notice in "$scratch/runtime"/NOTICE* "$scratch/runtime"/THIRD_PARTY*; do
  if [ -f "$notice" ]; then cp "$notice" "$license_dir/"; fi
done
mv "$scratch/libminimed-spelling.so" "$output/libminimed-spelling.so"
printf '%s\n' "$fingerprint" > "$output/source.sha256"
echo "Built ScriptC Android spelling library."
