# SQLite search on Xiaomi 14 — 2026-12-11

Android search reuses the shelf workers across all passes of an active search. The normal idle
timer resumes after the last overlapping search settles. Large deferred packs keep their existing
LRU limit, and the worker-memory change uses the existing SQLite stores and pack format.

The native SQLite adapter now bounds external-content FTS lookups by the candidate document
chunk rowids for up to 64 candidate documents. It keeps the exact document ID filter to exclude
other documents inside the range. Both SQL variants returned identical ordered chunk IDs and
scores. The medians below come from 20 alternating runs per case over the bundled core. The
Xiaomi timings include the Capacitor bridge, including the extra lookup for the rowid bounds.

| Scoped prefix query | SQLite on Mac | SQLite and bridge on Xiaomi |
| --- | ---: | ---: |
| Рисперидон | 0.578 → 0.506 ms | 7.50 → 6.00 ms |
| Шизофрения | 0.181 → 0.145 ms | 5.20 → 6.55 ms |
| Парацетамол | 2.886 → 0.356 ms | 15.45 → 4.30 ms |

## Phone replay

The same Xiaomi 14 installation (Android 17, WebView 158.0.8127.92) and its mounted packs were
exercised with two signed, debuggable instrumented builds. Both included optional ScriptC
spelling. The harness submitted queries through the search form and bypassed saved results only
for the benchmark workload. First result includes instant title matches. Full result means the
first settled render after the core search completed. Each query had one run per build. The
overall medians exclude the paracetamol warm-up.

| Query | First result | Full result |
| --- | ---: | ---: |
| Парацетамол (warm-up) | 0.30 → 0.06 s | 50.91 → 41.50 s |
| Рисперидон | 29.76 → 21.36 s | 29.83 → 21.43 s |
| Шизофрения лечение | 10.56 → 8.31 s | 31.26 → 27.11 s |
| ЭКГ | 17.44 → 14.18 s | 17.45 → 14.20 s |
| Диазепам судорожный припадок | 69.74 → 58.60 s | 69.74 → 58.61 s |
| Исперидон | 6.51 → 7.29 s | 90.18 → 55.33 s |
| Респередон | 6.26 → 4.85 s | 94.73 → 46.61 s |
| Аугментин | 0.031 → 0.031 s | 41.37 → 21.65 s |
| Артериальная гипертензия | 0.048 → 0.044 s | 42.45 → 28.04 s |
| **Median (8 queries)** | **8.53 → 7.80 s** | **41.91 → 27.57 s** |

In the baseline typo runs there were over 3,600 worker open messages for 841 distinct named
shelf files and the separate deferred-store protocol. The candidate sent 215 and 190 open
messages respectively. The typo queries still requested 3,364
and 2,523 small-pack FTS rank calls, so the broad search still has substantial work.

The visible result snapshots matched for three of nine runs, including warm-up. Counts or
order varied in the other six. The candidate's completed responses for the sampled typo and
drug queries included the expected risperidone, Augmentin, and diazepam titles. The snapshots
include instant title cards, so this replay does not isolate final ranking equivalence.

## APK page size

Six llama.cpp/ggml shared libraries had 4 KiB ELF segment alignment. The Android build now
passes 16 KiB ELF alignment flags to the local CMake targets. In the signed candidate, all 14
ARM64 libraries have at least 16 KiB alignment and `zipalign -c -P 16 -v 4` succeeds. The signed
non-debug `0.6.175-sqlite.1` (version code 191) was installed in place. Two cold launches on the
Xiaomi opened the app without the startup warnings or an available WebView debugger. The phone
kernel reports 4 KiB pages, so runtime testing on a 16 KiB kernel is still outstanding.
[Android page-size requirements](https://developer.android.com/guide/practices/page-sizes)

## Document-scoped search and excerpts

A second profile of `0.6.175-sqlite.1` on the same Xiaomi showed the paracetamol warm-up first
rendering at 61 ms and settling at 38.62 s. That query requested 1,683 logical small-module rank
calls, 809 shelf section reads and 23 OPFS section reads. Exact identity lookup sent 30 OPFS
requests. The phone disconnected during that run and the candidate replay resumed after reconnection.

In `0.6.175-sqlite.2`, searches with document IDs target their mounted indexes. Excerpts use the
same document ownership and still resolve full-text siblings when an initial result came from a
summary. Exact-name lookups skip large deferred indexes with a cached empty list of names.
Combined drug-and-situation queries first search the identified drug documents for evidence.

The isolated Mac benchmark used native SQLite through Bun and 160 existing guideline indexes.
The workload ran eight identical document-scoped searches with a section read each, in 20
alternating baseline and candidate repetitions after warm-up. Ordered chunk IDs, rank scores and
section anchors matched in every run.

| Measure | Before | After |
| --- | ---: | ---: |
| Median elapsed for eight queries and reads | 89.24 ms | 6.80 ms |
| Search calls per batch | 1,280 | 8 |
| Section calls to locate the owning module per batch | 1,251 | 0 |
| Section content reads per batch | 8 | 8 |

### End-to-end replay on Xiaomi

The same search form replayed the eight queries in the same order on `0.6.175-sqlite.2`, after the
paracetamol warm-up. Both builds used a debuggable APK with ScriptC and bypassed saved search
results. Each query ran once per build. The comparison uses the previous `.1` replay above.

| Query | First result | Full result |
| --- | ---: | ---: |
| Рисперидон | 21.36 → 12.22 s | 21.43 → 12.33 s |
| Шизофрения лечение | 8.31 → 6.20 s | 27.11 → 21.46 s |
| ЭКГ | 14.18 → 7.07 s | 14.20 → 7.09 s |
| Диазепам судорожный припадок | 58.60 → 15.41 s | 58.61 → 15.41 s |
| Исперидон | 7.29 → 1.51 s | 55.33 → 33.16 s |
| Респередон | 4.85 → 0.83 s | 46.61 → 28.96 s |
| Аугментин | 0.031 → 0.032 s | 21.65 → 13.93 s |
| Артериальная гипертензия | 0.044 → 0.037 s | 28.04 → 17.82 s |
| **Median** | **7.80 → 3.86 s** | **27.57 → 16.62 s** |

Full results were faster across all eight queries. The visible result snapshots matched for
two of the eight queries and the warm-up. Six differed in count or order. The snapshots include
instant title cards, so final ranking quality is unverified by this comparison.

Against the `.1` warm-up captured with the same worker instrumentation, the `.2` warm-up
settled in 24.08 s versus 38.62 s and the 30 OPFS identity lookups fell to zero. The 809 shelf
section reads persisted in that warm-up. The two typo queries still issued 3,364 and 2,523
small-module FTS rank calls respectively.

The signed non-debug `0.6.175-sqlite.2` was installed in place after the replay. Its APK passed
16 KiB ELF and ZIP alignment checks. Both cold launches opened MiniMed without a startup warning
or an available WebView debugger. The phone's kernel uses 4 KiB pages.

## Spelling candidates and drug overviews

`0.6.175-sqlite.3` first checks single-word medication spelling alternatives against the mounted
documents identified by their names. An alternative with no scoped hits gets the broad search.
The typed query and a confirmed correction can still search the full corpus. Drug overview cards
carry the known document ID into the section read so that finding the same chunk does not require
probing unrelated modules.

The same eight-query replay reduced median time to full results from 16.62 to 15.74 s.
“Исперидон” settled in 19.27 s instead of 33.16 s, and “Респередон” in 18.60 s instead of
28.96 s. Their small-module FTS rank calls fell from 3,364 and 2,523 to 1,682 each.
The profile recorded 809 small-module section lookups for each typo on `.2` and none on `.3`.
Both typos showed risperidone and retained their previous visible result counts and order.

The median time to first result rose from 3.86 to 4.34 s. Both medication typos took longer
to show a first result. The profile showed the provisional name match waiting for FTS inside
the scoped indexes. The notification shade was open during the `.3` warm-up, which is excluded
from the comparison.

In `0.6.175-sqlite.4`, the provisional spelling card reads the known document directly on both
the prepared and warmed catalog paths. The full search still validates the correction against
the typed terms and searches for all matches after confirmation. A provisional exact-name read
with unavailable content falls through to the regular search path.

### First visible and full results on Xiaomi

The debuggable `.4` build used the same ScriptC configuration, query order and cache bypass
as `.2`. Each query ran once per build after the paracetamol warm-up. The table excludes the
warm-up, which settled in 24.08 s on `.2` and 28.85 s on `.4`.

| Query | First result, `.2` → `.4` | Full results, `.2` → `.4` |
| --- | ---: | ---: |
| Рисперидон | 12.22 → 10.24 s | 12.33 → 10.30 s |
| Шизофрения лечение | 6.20 → 7.04 s | 21.46 → 22.64 s |
| ЭКГ | 7.07 → 7.29 s | 7.09 → 7.31 s |
| Диазепам судорожный припадок | 15.41 → 16.44 s | 15.41 → 16.45 s |
| Исперидон | 1.51 → 1.03 s | 33.16 → 17.01 s |
| Респередон | 0.83 → 0.38 s | 28.96 → 17.13 s |
| Аугментин | 0.032 → 0.036 s | 13.93 → 9.98 s |
| Артериальная гипертензия | 0.037 → 0.043 s | 17.82 → 18.54 s |
| **Median** | **3.86 → 4.03 s** | **16.62 → 16.73 s** |

Both misspelled drug names show risperidone. Their visible result count and order match `.2`.
Six of the eight result snapshots match; the Augmentin and hypertension snapshots differ in
count or order. The timing run measures visible document groups, including instant title
cards. It does not evaluate relevance. The replay shows a latency improvement for the two
misspelled drug names; it does not establish a corpus-wide speed-up.

Two additional misspellings were replayed on `.3` and `.4`. Both builds showed the expected
corrected terms.

| Query | First result, `.3` → `.4` | Full results, `.3` → `.4` |
| --- | ---: | ---: |
| Шизофриния | 0.80 → 3.01 s | 51.21 → 35.46 s |
| Фибриляция предсердий | 0.24 → 0.17 s | 13.65 → 13.04 s |

The “Шизофриния” run still issued 4,206 small-module FTS rank calls and kept the same visible
result count and order. “Фибриляция предсердий” kept the same count with a different order.

The signed non-debug `.4` APK passed 16 KiB ZIP and ELF alignment checks and installed in place.
Two cold launches opened the main activity without a startup warning or a WebView debugger.
The timing results above come from the instrumented APK. The signed APK was checked for
installation and startup. Repository lint, type checking, unit, diary and Python suites,
the corpus benchmark, native source checks and the app build passed.
