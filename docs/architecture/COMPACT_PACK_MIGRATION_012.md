# Compact Pack Storage & Thin Briefings (Migration 012)

> Date: 2026-12-01
> Schema migration: [012_compact_text_and_media.sql](../../schema/sql/012_compact_text_and_media.sql)

## Goals

1. **Preserve verbatim clinical text without truncation**, while removing build-time/technical duplication from client databases (`chunks.normalized_text`, `chunks_fts_content`, per-chunk repeated `sourceSpans`, duplicated ЕСКЛП `smnnNodes`, and inline `base64` PNGs).
2. **Keep downloaded databases compressed on disk until read:** full-text search («По всему») queries the FTS5 inverted index directly (`word -> rowid`, BM25 ranking without touching text bodies); `zstd`-compressed document blocks decompress only for top-N search snippets (~10–20 chunks, <2 ms) or the single opened document (~0.1–0.5 ms).
3. **Ship thin first-screen briefings + exact SHA-256 document versioning** (`document_briefings.source_sha256`, `chunk_text_spans.text_sha256`, `document_versions.source_checksum`) so first-frame open is instant and incremental source refreshes detect changed documents deterministically.
4. **Consolidate module proliferation:** moving from ~790 individual SQLite files + 15 large ЕСКЛП packs down to a few compact domain packs cuts concurrent SQLite-WASM workers from 4–18 to 1–3, keeping RAM inside the 512 MiB / 288 MiB `MemoryBudget`.

## Measured Image Compression (Official КР Corpus, 2026-12-01)

Scanned **1,259** official clinical recommendation JSONs in `data/raw/official-clinical-documents`:
- **5,891** inline `data:image/*;base64,...` occurrences (**4,954** unique images).
- Sampled **261** representative unique images (33.91 MB) across all size buckets with Pillow 13 (`webp` + `avif`):

| Representation | Total Size | Share of base64 | Savings |
| --- | ---: | ---: | ---: |
| Inline base64 data URLs (current) | **955.74 MB** | 100.0% | — |
| Deduplicated raw PNG/JPEG | 653.14 MB | 68.3% | −302.6 MB |
| Binary WebP lossless (bit-identical) | 306.97 MB | 32.1% | −648.8 MB (3.1×) |
| Binary WebP `q=85` | 190.57 MB | 19.9% | −765.2 MB (5.0×) |
| Binary WebP `q=80` | 170.63 MB | 17.9% | −785.1 MB (5.6×) |
| Binary AVIF `q=65` | **111.67 MB** | **11.7%** | **−844.1 MB (8.6×)** |

**Recommended client format:** deduplicated `media_assets` table keyed by content `sha256`, using **WebP lossless** (or `q=85`) for sharp clinical flowcharts/algorithms/ECG diagrams (instant decode, zero ringing on fine lines) and **AVIF `q=65`** (or WebP `q=80`) for photographic/atlas figures, loaded lazily on scroll via `document_media_refs`.

## New Tables (`012_compact_text_and_media.sql`)

| Table | Purpose |
| --- | --- |
| `pack_compression_dictionaries` | Stores one trained ~110 KB `zstd` dictionary per pack (`id`, `algorithm`, `sha256`, `dictionary`). |
| `chunk_text_blocks` | One or more `zstd`-compressed UTF-8 text blocks per `document_version_id` with `sha256` and `uncompressed_bytes`. |
| `chunk_text_spans` | Maps `chunk_id -> (block_id, byte_offset, byte_length, text_sha256)` for O(1) slice extraction. |
| `media_assets` | Content-addressed binary `image/webp` / `image/avif` blobs keyed by `sha256`. |
| `document_media_refs` | Maps `(document_version_id, asset_key) -> media_sha256`. |
| `document_briefings` | Compact JSON first-screen briefing per document keyed by `source_sha256` + `schema_version`. |

## Measured 50-КР Pilot Benchmark (2026-12-01)

Consolidated a stratified sample of **50 real Clinical Recommendation packs** from `data/build/release-clinical/clinical-*.db` (covering min 436 KiB → median 2.08 MiB → max 7.57 MiB across all 723 packs) via `localmed_ingest.compact_pack.compact_packs` (CLI: `medbase compact-pack`):

| Metric | 50 Separate Legacy Packs | 1 Consolidated Migration `012` Pack | Delta |
| --- | ---: | ---: | ---: |
| File count | 50 `.db` files | **1 `.db` file** | −98% open handles |
| Total SQLite size on disk | **116.78 MiB** | **28.02 MiB** (`fts_prefix=""`, `page_size=4096`) | **4.17× smaller** |
| Verbatim medical text (10,818 chunks, 7.11M chars) | 11.46 MiB raw UTF-8 (+ 11.46 MiB `normalized_text`) | **2.31 MiB** (`zstd -12` blocks, lossless SHA-256 verified) | **4.97× smaller** (text) |
| Legacy `feature-hash` embeddings | 5.95 MiB | **0 MiB** (dropped; real neural/E5 embeddings preserved) | −5.95 MiB |
| First-screen briefings (`document_briefings`) | separate JSON | **47/50 embedded** (`0.55 MiB`, keyed by `source_sha256`) | instant 0.05 ms/doc |
| Non-clinical sections excluded from FTS5 | 0 | **149 chunks** (verbatim text preserved, search spam removed) | cleaner ranking |
| Build time (all 50 packs) | — | **2.23 s** | — |

### Runtime Latency in JS `SqliteMedicalStore` (SQLite WASM + pure-JS `fzstd`)

Measured directly on the real 28.02 MiB consolidated 50-КР pack in Bun (`SqliteMedicalStore.createFromBytes` + `initialize`):
- **Open & initialize 50-doc pack:** `47.2 ms`
- **Cold full-document open (`getChunksByDocument` + `fzstd` decompress):** `p50 = 4.62 ms`, `p95 = 10.86 ms` (`0 / 10,818` empty chunks)
- **Briefing lookup (`getDocumentBriefing`):** `0.05 ms / doc`
- **Full-text search (`store.search`, 10 real Russian clinical queries including `антикоагулянт*` and `глюкокортикоид*`, 15 hits hydrated across documents):** `p50 = 15.56 ms`, `p95 = 20.05 ms` (`0 / 150` empty hits)
- **Prefix index trade-off:** dropping FTS5 `prefix='3'` saved **3.40 MiB** (`31.42 MiB → 28.02 MiB`) and was *faster* even on `*` prefix queries because the smaller FTS5 b-tree stays hot in SQLite page cache.

## Rollout Order

1. **Migration `012` (done, additive):** Schema generated via `bun run schema:generate`; zero breakage to existing packs and readers.
2. **Pack compactor (`tools/ingest/src/localmed_ingest/compact_pack.py` + `medbase compact-pack` CLI, done):** Consolidates 1..N SQLite packs into a Migration `012` pack (`chunk_text_blocks` + `chunk_text_spans` with RFC 8878 `zstd`, deduplicated WebP/AVIF `media_assets`, external-content FTS5 excluding bibliography/working-group/UUR-UDD boilerplate, slimmed `sourceSpans`, dropped legacy `feature-hash` embeddings, embedded `document_briefings` with `source_sha256`, `PRAGMA quick_check` + SHA-256 round-trip verification).
3. **Reader (`packages/storage-sqlite/src/compact-text.ts` + `SqliteMedicalStore`, done):** Transparently decompresses `chunk_text_blocks` via pure-JS `fzstd` with bounded 4-block LRU cache + batch-safe multi-document hydration, plus `getMediaAsset(sha256)` and `getDocumentBriefing(documentId)`. Native `LocalMedDatabasePlugin` fallback and UI lazy `minimed-media://` renderer come next.
4. **Republish consolidated packs (next):** Merge the 723 clinical recommendation packs (~3.6 GB → ~860 MB across 5–8 specialty packs) and 15 ЕСКЛП packs into compact domain packs with verified SHA-256 document version hashes.
