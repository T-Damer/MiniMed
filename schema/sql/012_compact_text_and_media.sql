-- 012_compact_text_and_media.sql
-- Additive compact storage tables for:
--   1. Trained zstd dictionaries + per-document/block compressed original_text (zero runtime
--      duplication of normalized_text, FTS5 inverted index answers full-text search without
--      decompressing untouched documents, decompression runs only on top-N snippets or the
--      single opened document).
--   2. Deduplicated binary WebP/AVIF media assets replacing inline base64 data URLs (~80-88%
--      smaller on clinical recommendation figures).
--   3. Thin first-screen document briefings keyed by exact source SHA-256 checksums for fast
--      first-frame open and deterministic source versioning.
--
-- Backward-compatible: existing packs without rows in these tables continue to read chunks.original_text
-- and chunks_fts unchanged.

CREATE TABLE IF NOT EXISTS pack_compression_dictionaries (
  id TEXT PRIMARY KEY,
  algorithm TEXT NOT NULL CHECK (algorithm IN ('zstd')),
  sha256 TEXT NOT NULL CHECK (length(sha256) = 64),
  byte_length INTEGER NOT NULL CHECK (byte_length > 0),
  dictionary BLOB NOT NULL
);

CREATE TABLE IF NOT EXISTS chunk_text_blocks (
  id INTEGER PRIMARY KEY,
  document_version_id TEXT NOT NULL,
  dictionary_id TEXT REFERENCES pack_compression_dictionaries(id),
  codec TEXT NOT NULL CHECK (codec IN ('zstd', 'raw')),
  uncompressed_bytes INTEGER NOT NULL CHECK (uncompressed_bytes >= 0),
  sha256 TEXT NOT NULL CHECK (length(sha256) = 64),
  payload BLOB NOT NULL,
  FOREIGN KEY (document_version_id) REFERENCES document_versions(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_chunk_text_blocks_version
  ON chunk_text_blocks(document_version_id);

CREATE TABLE IF NOT EXISTS chunk_text_spans (
  chunk_id TEXT PRIMARY KEY REFERENCES chunks(id) ON DELETE CASCADE,
  block_id INTEGER NOT NULL REFERENCES chunk_text_blocks(id) ON DELETE CASCADE,
  byte_offset INTEGER NOT NULL CHECK (byte_offset >= 0),
  byte_length INTEGER NOT NULL CHECK (byte_length >= 0),
  text_sha256 TEXT NOT NULL CHECK (length(text_sha256) = 64)
) WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS idx_chunk_text_spans_block
  ON chunk_text_spans(block_id);

CREATE TABLE IF NOT EXISTS media_assets (
  sha256 TEXT PRIMARY KEY CHECK (length(sha256) = 64),
  mime_type TEXT NOT NULL CHECK (
    mime_type IN ('image/webp', 'image/avif', 'image/png', 'image/jpeg', 'image/svg+xml')
  ),
  width INTEGER CHECK (width IS NULL OR width > 0),
  height INTEGER CHECK (height IS NULL OR height > 0),
  byte_length INTEGER NOT NULL CHECK (byte_length > 0),
  payload BLOB NOT NULL
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS document_media_refs (
  document_version_id TEXT NOT NULL REFERENCES document_versions(id) ON DELETE CASCADE,
  asset_key TEXT NOT NULL,
  media_sha256 TEXT NOT NULL REFERENCES media_assets(sha256),
  PRIMARY KEY (document_version_id, asset_key)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS document_briefings (
  document_id TEXT PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE,
  document_version_id TEXT NOT NULL REFERENCES document_versions(id) ON DELETE CASCADE,
  source_sha256 TEXT NOT NULL CHECK (length(source_sha256) = 64),
  schema_version INTEGER NOT NULL CHECK (schema_version >= 1),
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json))
) WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS idx_document_briefings_source_sha
  ON document_briefings(source_sha256);
