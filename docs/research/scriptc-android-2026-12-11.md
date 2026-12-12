# ScriptC typo correction on Android — 2026-12-11

## Decision

Qualify one optional Android acceleration path: the weighted edit-distance walk over the
normalized name vocabulary. It uses the same TypeScript kernel as web/iOS. SQLite, name
selection, ranking, visible correction, and document resolution stay where they are.
Exact names, known prefixes, codes and other tokens excluded by the original correction
policy do not use the native bridge. Android API <26 and builds without the library keep
TypeScript. Nothing is fetched at runtime.

The first correction for a vocabulary uses TypeScript and schedules native setup during
idle time. The native worker keeps one vocabulary; a changed vocabulary or a second
WebView can evict it, in which case TypeScript answers while the new one is being warmed.
Native receives only the normalized words eligible for correction and a packed name
vocabulary; neither the request nor results are logged. Invalid responses fall back to
TypeScript. We did not port the DOM, Solid, SQL, semantic inference, or the RapidFuzz
Wasm kernel: they are outside this measured gain.

## Measurement

Xiaomi 14 / Android 17 / WebView 158.0.8127.92. In the debuggable **MiniMed** candidate,
the actual Capacitor → dedicated Java worker → JNI path ran the same 50,002-name public
vocabulary and 45 timing queries as the TypeScript kernel inside the same WebView. Order
alternated by query and round after a full warmup; five rounds, 225 samples per runtime.

| Metric | WebView TypeScript | ScriptC including the bridge |
| --- | ---: | ---: |
| Mean | 138.5 ms | 68.4 ms |
| Median | 157.1 ms | 73.9 ms |
| p95 | 224.2 ms | 106.0 ms |

All 225 timed pairs and 350 eligible differential cases matched exactly. Native cold
probe, vocabulary generation/transfer/validation and the first correction took 342 ms
together in this run, hence the idle setup decision. A second comparison used the Xiaomi's
mounted 37,876-name vocabulary without moving it off the device. Across 40 timed pairs
(eight queries, five rounds, after one warm-up round), the TypeScript median was 128.3 ms
and p95 was 172.0 ms, vs 64.2 ms and 83.9 ms with ScriptC and its bridge. All 48 pairs,
including warm-up, matched.

The `0.6.175-scriptc.2` instrumented product smoke bypassed persisted results only for the
test queries. It verified that «исперидон» got a usable answer on TypeScript without
waiting for setup. With the native vocabulary ready, «респередон» and «шизофрния»
returned matching results through the bridge; exact «рисперидон» made no bridge call.
The drug reader opened and Android Back returned to search. One bridge call in the
full-flow smoke took 676 ms; the paired kernel benchmarks do not establish a whole-search
gain, and the cause of this single outlier is unconfirmed.

On the Mac the baseline for 132 actual corpus queries was 331.7 ms p50 / 580.9 ms p95;
time attributed to SQLite was about 47%. The core-only real-corpus quality benchmark
remained within tolerance. Browser correction, its application in the input, and the
drug-class fallback passed the three focused Chromium tests.

## Rebuild the optional library

Use the pinned project Android SDK/NDK, and [ScriptC 0.5.2](https://github.com/vercel-labs/scriptc/releases/tag/v0.5.2).
The image is a build-only ARM64 Linux userspace; do not install or run third-party
ScriptC build/download helpers. From the repository root:

```sh
docker build --platform linux/arm64 -t minimed-scriptc-benchmark:0.5.2 scripts/scriptc-android
bash scripts/prepare-scriptc-android.sh
```

Preparation verifies the compiler, Android runtime pack and Zig checksums; copies only
the pure kernel and entry/profiles into the read-only, network-disabled, unprivileged
compiler container; then links the local Android shared library with the pinned NDK.
It neither mounts the app/database nor passes credentials. The resulting library and
Apache-licensed runtime notice are ignored local build inputs. Normal Gradle tasks
do not need those inputs. For an opt-in signed Android build, follow the usual build
and signing procedure and add `-PminimedScriptC=true` to `assembleRelease`. The
default public release command does not enable the experiment.

The signed, non-debug `0.6.175-scriptc.2` (package `gg.minimed.app`, version code 191)
was installed over the previous app on the Xiaomi without clearing data. The benchmark
build is not a public release.

The ScriptC ELF LOAD segments are aligned to 16 KiB. This does not qualify the entire APK
for 16 KiB: Android showed its compatibility warning on launch after installation.
The report included alignment failures in pre-existing llama/ggml libraries; the warning
was dismissed without changing device preferences.
