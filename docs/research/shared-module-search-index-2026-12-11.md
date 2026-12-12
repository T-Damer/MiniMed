# Shared module search index — 2026-12-11

The shared FTS5 routing index covers 839 released SQLite pack versions whose
decoded hashes match the preview catalog. It stores the exact searchable terms of each pack
and its SHA-256. It uses `fts5vocab` because some packed databases no longer retain their
normalized search text. The builder reads the packs without modifying them. It needs no model,
network, private input, or device-side rebuild.

| Coverage | Indexed packs |
| --- | ---: |
| Clinical recommendations and summaries | 775 |
| Medication sources | 33 |
| Reference sources | 13 |
| Regulatory sources | 1 |
| Tools | 17 |
| Total | 839 out of 866 with a required index in the preview catalog |

The 27 unmeasured catalog entries are clinical delta releases. The core and the separate
terminology catalog were outside this run. Routing only removes installed packs whose exact
decoded checksums are covered. A new, changed, or uncovered pack remains eligible for each
query. Offline retrieval starts from the active installed pack set.

## Cost

- The index is **18.11 MiB decoded** and **7.49 MiB with Zstandard -19**. Separate delivery can
  use the content channel without increasing the APK. Replacing the whole index on update would
  transfer a similar amount. Per-pack indexes and independently downloadable sources still work
  with it. Build, FTS integrity check and compaction took 30.6 s on the Mac.
- The signed Android candidate is **422.17 MiB**. It contains **73.87 MiB** of compressed offline
  core, which expands to **429.23 MiB**, and **8.49 MiB** of compressed routing index.
- The existing on-disk `chunks_fts_*` tables of the same packs take **1,101.1 MiB** (1.08 GiB).
  This gives the scale of positional FTS data for a global chunk index. A merged index can compress
  differently. The [fragment experiment](#fragment-index) measures the merged footprint.

## Lookup fan-out

SQLite 3.50.4. For 47 FTS expressions, including 26 branches produced by the current lexical
planner with the core aliases, we compared the candidate set to an independent `MATCH` on every
original pack. The candidate set retained every matching pack. A warm supported lookup took a median of
0.25–2.07 ms per expression on the Mac (40 repeats per expression, including coverage checks).
That time measures routing only.

| Current planner query | Packs searched by each branch before | Candidate packs after |
| --- | ---: | ---: |
| Исперидон | 839 | 33, 33 |
| Респередон | 839 | 33, 33 |
| Шизофриния | 839 | 52, 807, 2 |
| Фибриляция предсердий | 839 | 608 |
| Диазепам судорожный припадок | 839 | 173, 778 |
| Шизофрения лечение | 839 | 812, 801 |
| Липополисахарид | 839 | 27 |

The isolated typed typo expressions for «Исперидон» and «Респередон» have zero candidate packs.
The actual plan includes aliases, so both of its branches already match some packs. The narrow
«шизофрения AND лечение» test narrows to 45 modules, but the current lookup uses broader OR
branches shown above. Those broad branches keep most of their fan-out. The router relaxes a phrase
to its component terms, so it may allow extra
packs; their existing FTS still requires the original positions and columns. Unsupported
expressions fall through in full.

## Android integration

Android opens the bundled router in its native SQLite runtime and filters active mounts per
unscoped lexical branch. Coverage is keyed by decoded SHA-256. Updated and uncovered modules
remain eligible, as do all modules when the router is missing, invalid, or cannot represent a
query. The original module stores still rank and hydrate excerpts with their source anchors.
Already document-scoped branches skip routing.

The local Android release command stages the gzip discovery core pinned by
`core-download.ts` along with `output/module-search-routing.db`. APK verification now requires
both compressed assets and the router's decoded checksum. A fresh Android installation verifies
and streams the bundled core to app-private storage. Existing installations reuse their verified
copy, and the bundled package remains usable offline. Optional full module texts still install
separately. Core and router assets add 82.35 MiB to the APK payload, including 8.49 MiB for the
gzip router. Android keeps the 18.11 MiB decoded router on disk once it is used.

## Xiaomi 14 replay

The timings use the WebView search form and the existing installed modules. The baseline was
`0.6.175-sqlite.4`. Instrumented builds let the replay observe the first result and the settled
result list. The repeat used a different query order after an initial series with intermittent
search errors. The repeat found the intended entry for all four spelling cases. These are single
observations for each query, with different cache and module-open costs between runs.

| Query | First result before → after | Complete results before → after |
| --- | ---: | ---: |
| Исперидон | 1.03 → 15.83 s | 17.01 → 15.90 s |
| Респередон | 0.38 → 2.16 s | 17.13 → 10.15 s |
| Шизофриния | 3.01 → 0.86 s | 35.46 → 31.36 s |
| Фибриляция предсердий | 0.17 → 0.40 s | 13.04 → 8.59 s |

The first series also measured «Рисперидон» at 7.83 s to complete results, down from 10.30 s, with
the same visible results and 841 → 51 module-rank requests. The repeat saw 1,682 → 102 requests for
each risperidone typo. The failed first-series queries were excluded from the timing comparison.
«Диазепам судорожный припадок» completed in 38.67 s on retry versus 16.45 s on the baseline.
Typical router calls took 4–41 ms. A broad branch for «Шизофриния» still selected 807 covered packs,
and the replay opened 618 distinct module files. Reducing broad query fan-out and module opens is
the next latency target. A shared chunk postings store would also need a separate size measurement
and relevance replay because global BM25 and top-k can change the results.

With no default network route, the app opened and found «Рисперидон» through its search form with
no download prompt. A separate probe streamed the exact embedded gzip into a new file, verified
its digest and SQLite integrity, and opened its 20,002 documents in 5.07 s. This exercised the
fresh extraction path without resetting personal data. HyperOS rejected the temporary alternate
package, so the complete fresh-install onboarding flow could not be measured on this phone.
The signed `0.6.175-shared.1` candidate installed in place with its existing package and app data.

## Broad queries and clinical sections, shared.2

The same Xiaomi 14 ran each series once through the WebView form, with one medication warm-up
and saved answers bypassed for the synthetic queries. Each column uses the same query order.
Times include UI work. Pack and OS caches can differ. The timed builds were instrumented.
The signed build also guards the aspect prefix to keep «течение» distinct from «лечение».

| Query | First visible, shared.1 → shared.2 (s) | Settled, shared.1 → shared.2 (s) | Pack rank calls |
| --- | ---: | ---: | ---: |
| Шизофриния | 35.13 → 0.17 | 35.22 → 19.74 | 1831 → 394 |
| Лечение шизофрении | 7.45 → 2.10 | 20.26 → 2.13 | 2491 → 4 |
| Диагностика болезни Лайма | 3.00 → 0.32 | 11.09 → 0.33 | 3144 → 2 |
| Лечение шизофринии | 4.35 → 0.51 | 18.83 → 0.52 | 2461 → 5 |
| Диагностика болезнии Лайма | 6.58 → 0.10 | 19.51 → 0.10 | 2402 → 2 |
| Фибриляция предсердий | 0.25 → 0.22 | 25.98 → 1.59 | 1246 → 198 |

The four aspect queries activated «Разбор». The first returned hits were treatment in both
451_3 and 674_3, or diagnostics in 566_2. This is a narrower result set than the baseline.
The ordinary spelling queries retained the expected title. The ordered document ID hash for
«Шизофриния» matched and distinct opened files fell from 637 to 110. The atrial fibrillation
list differed (18 to 19 IDs). Early title cards and warm-pack ordering can affect the list.
The remaining latency is concentrated in the broad full-text pass for the first misspelling.

## Fragment index

On 12 December the positional FTS5 build took 171.75 s for 793,722 searchable fragments
from the same 839 decoded hashes. The build reconstructs tokens by column and position from
the original FTS vocabulary. Each row encodes the pack number in its upper 32 bits and the
original FTS rowid in its lower 32 bits. The pack number resolves to a decoded SHA-256.
No excerpt bodies or per-row length table are stored alongside the postings.

The resulting file is 494,624,768 bytes (471.71 MiB). The Android staging script produced
217,345,018 bytes (207.28 MiB) of gzip. Zstandard -15 produced 192.30 MiB separately.
Replacing the existing 8.49 MiB gzip payload in the 422.17 MiB APK would bring it to about
620.96 MiB. Keeping the APK and the unpacked copy would cost an additional 652.39 MiB.
The default Android build still stages v1. The v2 reader compiled but has no phone timings.

For each of 47 expressions the ordered fragment addresses had identical SHA-256 digests
across the merged and original searches. A two-prefix AND for schizophrenia and treatment
selected 27 packs instead of 45. A title restriction selected 5 instead of 29. The broad
OR spelling branch still matched 807 packs. On the Mac that branch returned its first 20
unranked addresses in 16.71 ms and the complete matching pack set in 45.85 ms (medians of
10 warm runs). Android currently requests the latter, then ranks and reads original packs.
Global ranking needs its own relevance evaluation before restricting reads to the top matches.

## Reproduction

Build an index of local released pack artifacts with the pinned ingest environment:

```bash
uv run --project tools/ingest python -m localmed_ingest.module_search_routing \
  --output output/module-search-routing.db <pack.db.zst> <pack.db.gz> <pack.db>
uv run --project tools/ingest python -m localmed_ingest.chunk_search_index \
  --output output/module-search-chunks.db <pack.db.zst> <pack.db.gz> <pack.db>
python3 scripts/stage-android-search-assets.py output/module-search-chunks.db .local/android-search-assets
```

Full measurement and replay inputs are in the ignored `playwright/global-index/` directory.
