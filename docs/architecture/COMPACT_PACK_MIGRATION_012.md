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

## Rollout Order

1. **Migration `012` (done, additive):** Schema generated via `bun run schema:generate`; zero breakage to existing packs and readers.
2. **Pack builder (`tools/ingest`):** Add `--compress-text-zstd` (trains 110 KB dictionary per pack, writes `chunk_text_blocks` + `chunk_text_spans`, builds contentless `chunks_fts`, strips runtime `normalized_text` and repeated `sourceSpans`, extracts deduplicated WebP/AVIF into `media_assets`, populates `document_briefings`).
3. **Reader (`SqliteMedicalStore` + `LocalMedDatabasePlugin`):** Read from `chunk_text_blocks` + `chunk_text_spans` (falling back to `chunks.original_text` on legacy packs) and resolve `minimed-media://<sha256>` references lazily from `media_assets`.
4. **Republish consolidated packs:** Merge the 790 clinical recommendation packs and 15 ЕСКЛП packs into compact domain packs with verified SHA-256 document version hashes.
