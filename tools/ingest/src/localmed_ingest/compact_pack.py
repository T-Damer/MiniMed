"""Migration 012 compact pack builder & consolidator.

Transforms one or more finished MiniMed SQLite packs into a single compact SQLite pack using the
tables introduced in ``schema/sql/012_compact_text_and_media.sql``:

* Extracts inline ``data:image/*;base64,...`` payloads into deduplicated binary ``media_assets``
  (optionally transcoded to WebP or AVIF when Pillow is available) and replaces them with
  ``minimed-media://<sha256>`` references.
* Strips runtime-unused technical metadata from ``chunks`` (``previous_chunk_id``,
  ``next_chunk_id``, repeated per-chunk ``sourceSpans``), preserving document-level provenance in
  ``document_versions.source_checksum``.
* Rebuilds ``chunks_fts`` as an external-content FTS5 index (default ``prefix = '3'``) while
  excluding non-clinical bibliography / working-group / UUR-UDD methodology boilerplate sections
  from FTS5 so full-text search is both smaller and more accurate, then empties
  ``chunks.normalized_text``.
* Concatenates each ``document_version_id``'s chunks into a single UTF-8 block, compresses it with
  standard RFC 8878 ``zstd`` (readable directly in JS via ``fzstd`` without external dictionaries),
  writes ``chunk_text_blocks`` + ``chunk_text_spans`` with per-block and per-chunk SHA-256 digests,
  and empties ``chunks.original_text``.
* Optionally embeds thin first-screen ``document_briefings`` keyed by ``source_sha256``.
"""

from __future__ import annotations

import base64
import hashlib
import io
import json
import re
import shutil
import sqlite3
import subprocess
from contextlib import closing
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any, Literal

from .sqlite_builder import SEARCH_TEXT_EMPTIED, SEARCH_TEXT_STATE_KEY, repository_root

MediaTranscodeMode = Literal["none", "webp", "avif"]

_DATA_URL_RE = re.compile(
    r"data:image/(png|jpeg|jpg|gif|webp);base64,([A-Za-z0-9+/=\s]+)",
    re.IGNORECASE,
)

# Sections whose verbatim text remains 100% readable in chunk_text_blocks, but is excluded from
# FTS5 indexing so bibliography author names and boilerplate UUR/UDD methodology scales do not
# bloat the search index or pollute clinical search rankings.
_NON_CLINICAL_FTS_SECTION_RE = re.compile(
    r"(?:^|\s)(?:"
    r"список\s+литератур\w*"
    r"|литература"
    r"|приложение\s+[аa]1\b.*состав\s+рабочей\s+группы"
    r"|состав\s+рабочей\s+группы"
    r"|приложение\s+[аa]2\b.*методологи\w*"
    r"|методология\s+разработки\s+клинических\s+рекомендаций"
    r"|целевая\s+аудитория\s+данных\s+клинических\s+рекомендаций"
    r")",
    re.IGNORECASE,
)

_MIME_FOR_EXT = {
    "png": "image/png",
    "jpg": "image/jpeg",
    "jpeg": "image/jpeg",
    "gif": "image/png",
    "webp": "image/webp",
}


@dataclass(frozen=True)
class CompactPackReport:
    input_files: int
    input_bytes: int
    output_bytes: int
    compression_ratio: float
    documents: int
    sections: int
    chunks: int
    chunks_indexed_in_fts: int
    chunks_excluded_from_fts: int
    text_blocks: int
    raw_text_bytes: int
    compressed_text_bytes: int
    media_occurrences: int
    media_unique_assets: int
    media_raw_base64_bytes: int
    media_stored_bytes: int
    media_mode: MediaTranscodeMode
    briefings_embedded: int
    table_bytes: dict[str, int]


def _zstd_compress(data: bytes, level: int = 12) -> bytes:
    if not data:
        return b""
    zstd_bin = shutil.which("zstd")
    if zstd_bin is None:
        raise RuntimeError("zstd binary not found on PATH; cannot compress compact pack blocks.")
    proc = subprocess.run(
        [zstd_bin, f"-{level}", "-q", "--no-check", "-c"],
        input=data,
        capture_output=True,
        check=True,
    )
    return proc.stdout


def _zstd_decompress(data: bytes) -> bytes:
    if not data:
        return b""
    zstd_bin = shutil.which("zstd")
    if zstd_bin is None:
        raise RuntimeError("zstd binary not found on PATH; cannot verify compact pack blocks.")
    proc = subprocess.run(
        [zstd_bin, "-d", "-q", "-c"],
        input=data,
        capture_output=True,
        check=True,
    )
    return proc.stdout


def _transcode_image(
    raw_bytes: bytes,
    source_ext: str,
    mode: MediaTranscodeMode,
) -> tuple[bytes, str, int | None, int | None]:
    fallback_mime = _MIME_FOR_EXT.get(source_ext.lower(), "image/png")
    if mode == "none":
        return raw_bytes, fallback_mime, None, None
    try:
        from PIL import Image  # type: ignore[import-not-found]
    except ImportError:
        return raw_bytes, fallback_mime, None, None

    try:
        image = Image.open(io.BytesIO(raw_bytes))
        image.load()
        width, height = image.size
        buf = io.BytesIO()
        if mode == "avif":
            converted = image.convert("RGBA" if "A" in image.getbands() else "RGB")
            converted.save(buf, format="AVIF", quality=65)
            out_bytes = buf.getvalue()
            if len(out_bytes) < len(raw_bytes):
                return out_bytes, "image/avif", width, height
            return raw_bytes, fallback_mime, width, height
        # mode == "webp"
        image.save(buf, format="WEBP", quality=85, method=4)
        out_bytes = buf.getvalue()
        if len(out_bytes) < len(raw_bytes):
            return out_bytes, "image/webp", width, height
        return raw_bytes, fallback_mime, width, height
    except Exception:
        return raw_bytes, fallback_mime, None, None


def _slim_source_spans(raw_spans: object) -> list[dict[str, object]] | None:
    if not isinstance(raw_spans, list):
        return None
    slimmed: list[dict[str, object]] = []
    has_layout_hint = False
    for item in raw_spans:
        if not isinstance(item, dict):
            slimmed.append({})
            continue
        entry: dict[str, object] = {}
        left = item.get("left")
        kind = item.get("kind")
        if isinstance(left, (int, float)):
            entry["left"] = left
            has_layout_hint = True
        if isinstance(kind, str) and kind:
            entry["kind"] = kind
            has_layout_hint = True
        slimmed.append(entry)
    return slimmed if has_layout_hint else None


def _strip_chunk_metadata_bloat(metadata_json: str) -> str:
    if not metadata_json or metadata_json == "{}":
        return "{}"
    try:
        parsed = json.loads(metadata_json)
    except json.JSONDecodeError:
        return metadata_json
    if not isinstance(parsed, dict):
        return metadata_json
    changed = False
    for key in ("locator", "localOrder", "sourcePartOffset"):
        if key in parsed:
            del parsed[key]
            changed = True
    if "sourceSpans" in parsed:
        slimmed = _slim_source_spans(parsed["sourceSpans"])
        if slimmed is None:
            del parsed["sourceSpans"]
            changed = True
        elif slimmed != parsed["sourceSpans"]:
            parsed["sourceSpans"] = slimmed
            changed = True
    if not changed:
        return metadata_json
    return json.dumps(parsed, ensure_ascii=False, separators=(",", ":"))


def _is_non_clinical_fts_section(section_title: str, path_json: str) -> bool:
    return bool(
        _NON_CLINICAL_FTS_SECTION_RE.search(section_title)
        or _NON_CLINICAL_FTS_SECTION_RE.search(path_json)
    )


def _apply_full_schema(connection: sqlite3.Connection) -> None:
    sql_dir = repository_root() / "schema/sql"
    for path in sorted(sql_dir.glob("[0-9]*_*.sql")):
        connection.executescript(path.read_text(encoding="utf-8"))


def _copy_inputs(
    target: sqlite3.Connection,
    input_paths: list[Path],
    pack_id_override: str | None,
    *,
    drop_feature_hash_embeddings: bool = True,
) -> None:
    if pack_id_override is not None:
        target.execute(
            """INSERT OR IGNORE INTO content_packs(
                 id, version, schema_version, title, checksum, installed_at, enabled
               ) VALUES (?, '0.12.0', 2, ?, 'sha256:' || ?, '2026-12-01T00:00:00Z', 1)""",
            (pack_id_override, pack_id_override, "0" * 64),
        )

    for idx, src_path in enumerate(input_paths):
        alias = f"src_{idx}"
        target.execute(f"ATTACH DATABASE ? AS {alias}", (str(src_path),))
        try:
            if pack_id_override is None:
                target.execute(
                    f"""INSERT OR IGNORE INTO content_packs
                        SELECT id, version, schema_version, title, checksum, installed_at, enabled
                        FROM {alias}.content_packs"""
                )
                pack_expr = "content_pack_id"
            else:
                pack_expr = f"'{pack_id_override}'"

            target.execute(
                f"""INSERT OR IGNORE INTO documents(
                      id, content_pack_id, title, short_title, source_type, status,
                      specialty_json, metadata_json, current_version_id
                    )
                    SELECT id, {pack_expr}, title, short_title, source_type, status,
                           specialty_json, metadata_json, current_version_id
                    FROM {alias}.documents"""
            )
            target.execute(
                f"""INSERT OR IGNORE INTO document_versions
                    SELECT id, document_id, version_label, effective_from, effective_to,
                           source_checksum, extracted_at
                    FROM {alias}.document_versions"""
            )
            target.execute(
                f"""INSERT OR IGNORE INTO sections
                    SELECT id, document_version_id, parent_section_id, title, normalized_title,
                           section_type, depth, order_index, page_start, page_end, anchor, path_json
                    FROM {alias}.sections"""
            )
            target.execute(
                f"""INSERT OR IGNORE INTO chunks
                    SELECT id, document_version_id, section_id, order_index, original_text,
                           normalized_text, page_start, page_end, char_start, char_end,
                           NULL, NULL, anchor, metadata_json
                    FROM {alias}.chunks"""
            )
            target.execute(
                f"""INSERT OR IGNORE INTO aliases
                    SELECT id, canonical_term, alias, category, weight
                    FROM {alias}.aliases"""
            )
            has_profiles = target.execute(
                f"SELECT EXISTS("
                f"SELECT 1 FROM {alias}.sqlite_master "
                f"WHERE type='table' AND name='embedding_profiles')"
            ).fetchone()[0]
            if has_profiles:
                where_clause = (
                    "WHERE generator <> 'feature-hash'" if drop_feature_hash_embeddings else ""
                )
                target.execute(
                    f"""INSERT OR IGNORE INTO embedding_profiles
                        SELECT id, dimensions, vector_format, normalization, generator,
                               generator_version, fingerprint, metadata_json
                        FROM {alias}.embedding_profiles
                        {where_clause}"""
                )
                if drop_feature_hash_embeddings:
                    target.execute(
                        f"""INSERT OR IGNORE INTO chunk_embeddings
                            SELECT ce.profile_id, ce.chunk_id, ce.vector, ce.vector_norm
                            FROM {alias}.chunk_embeddings ce
                            JOIN {alias}.embedding_profiles ep ON ep.id = ce.profile_id
                            WHERE ep.generator <> 'feature-hash'"""
                    )
                else:
                    target.execute(
                        f"""INSERT OR IGNORE INTO chunk_embeddings
                            SELECT profile_id, chunk_id, vector, vector_norm
                            FROM {alias}.chunk_embeddings"""
                    )
        finally:
            target.commit()
            target.execute(f"DETACH DATABASE {alias}")


def _rebuild_compact_fts(
    target: sqlite3.Connection,
    *,
    fts_prefix: str,
    exclude_nonclinical_fts: bool,
) -> tuple[int, int]:
    target.execute("DROP TABLE IF EXISTS chunks_fts")
    target.execute("DROP VIEW IF EXISTS chunks_fts_source")
    target.execute(
        """CREATE VIEW chunks_fts_source AS
        SELECT c.rowid AS rowid,
               c.id AS chunk_id,
               dv.document_id AS document_id,
               c.document_version_id AS document_version_id,
               c.section_id AS section_id,
               c.anchor AS anchor,
               d.title AS title,
               replace(replace(trim(s.path_json, '[]'), '","', ' '), '"', '') AS section_path,
               c.normalized_text || CASE
                 WHEN json_array_length(c.metadata_json, '$.terminologySearchNames') > 0
                 THEN ' ' || replace(replace(trim(
                   json_extract(c.metadata_json, '$.terminologySearchNames'), '[]'
                 ), '","', ' '), '"', '')
                 ELSE '' END AS normalized_text
        FROM chunks c
        JOIN document_versions dv ON dv.id = c.document_version_id
        JOIN documents d ON d.id = dv.document_id
        JOIN sections s ON s.id = c.section_id
        WHERE json_extract(d.metadata_json, '$.definitionReference') IS NOT 1"""
    )
    prefix_clause = f", prefix = '{fts_prefix}'" if fts_prefix else ""
    target.execute(
        f"""CREATE VIRTUAL TABLE chunks_fts USING fts5(
          chunk_id UNINDEXED,
          document_id UNINDEXED,
          document_version_id UNINDEXED,
          section_id UNINDEXED,
          anchor UNINDEXED,
          title,
          section_path,
          normalized_text,
          content = 'chunks_fts_source',
          content_rowid = 'rowid',
          tokenize = 'unicode61 remove_diacritics 2'{prefix_clause}
        )"""
    )

    indexed = 0
    excluded = 0
    rows = target.execute(
        """SELECT c.rowid, c.id, dv.document_id, c.document_version_id, c.section_id, c.anchor,
                  d.title, s.title, s.path_json, c.normalized_text, c.metadata_json,
                  json_extract(d.metadata_json, '$.definitionReference')
           FROM chunks c
           JOIN document_versions dv ON dv.id = c.document_version_id
           JOIN documents d ON d.id = dv.document_id
           JOIN sections s ON s.id = c.section_id"""
    ).fetchall()

    fts_rows: list[tuple[Any, ...]] = []
    for (
        rowid,
        chunk_id,
        doc_id,
        ver_id,
        sec_id,
        anchor,
        doc_title,
        sec_title,
        path_json,
        norm_text,
        meta_json,
        is_defref,
    ) in rows:
        if is_defref == 1:
            continue
        if exclude_nonclinical_fts and _is_non_clinical_fts_section(sec_title, path_json):
            excluded += 1
            continue
        sec_path = path_json.strip("[]").replace('","', " ").replace('"', "")
        indexed_text = norm_text
        try:
            meta = json.loads(meta_json) if meta_json and meta_json != "{}" else {}
            names = meta.get("terminologySearchNames") if isinstance(meta, dict) else None
            if isinstance(names, list) and names:
                indexed_text = f"{norm_text} {' '.join(str(n) for n in names)}"
        except json.JSONDecodeError:
            pass
        fts_rows.append(
            (rowid, chunk_id, doc_id, ver_id, sec_id, anchor, doc_title, sec_path, indexed_text)
        )
        indexed += 1

    target.executemany(
        """INSERT INTO chunks_fts(
             rowid, chunk_id, document_id, document_version_id, section_id, anchor,
             title, section_path, normalized_text
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        fts_rows,
    )
    target.execute("INSERT INTO chunks_fts(chunks_fts) VALUES ('optimize')")
    return indexed, excluded


def _embed_briefings(target: sqlite3.Connection, briefings_json: Path) -> int:
    raw = json.loads(briefings_json.read_text(encoding="utf-8"))
    items = raw.get("briefings", []) if isinstance(raw, dict) else []
    if not isinstance(items, list):
        return 0
    doc_versions = {
        str(row[0]): (str(row[1]), str(row[2]))
        for row in target.execute(
            "SELECT d.id, d.current_version_id, dv.source_checksum "
            "FROM documents d JOIN document_versions dv ON dv.id = d.current_version_id"
        ).fetchall()
    }
    schema_version = int(raw.get("schemaVersion", 1)) if isinstance(raw, dict) else 1
    rows: list[tuple[str, str, str, int, str]] = []
    for item in items:
        if not isinstance(item, dict):
            continue
        kr_id = item.get("krId")
        if not isinstance(kr_id, str) or kr_id not in doc_versions:
            continue
        version_id, fallback_checksum = doc_versions[kr_id]
        source_sha = item.get("sourceSha256")
        if not isinstance(source_sha, str) or len(source_sha) != 64:
            cleaned = fallback_checksum.removeprefix("sha256:")
            source_sha = (
                cleaned if len(cleaned) == 64 else hashlib.sha256(kr_id.encode()).hexdigest()
            )
        rows.append(
            (
                kr_id,
                version_id,
                source_sha,
                schema_version,
                json.dumps(item, ensure_ascii=False, separators=(",", ":")),
            )
        )
    target.executemany(
        """INSERT OR REPLACE INTO document_briefings(
             document_id, document_version_id, source_sha256, schema_version, payload_json
           ) VALUES (?, ?, ?, ?, ?)""",
        rows,
    )
    return len(rows)


def _measure_table_bytes(connection: sqlite3.Connection) -> dict[str, int]:
    try:
        rows = connection.execute(
            "SELECT name, SUM(pgsize) FROM dbstat GROUP BY name ORDER BY SUM(pgsize) DESC"
        ).fetchall()
        return {str(name): int(size) for name, size in rows}
    except sqlite3.OperationalError:
        return {}


def compact_packs(
    input_paths: list[Path],
    output_path: Path,
    *,
    pack_id: str | None = None,
    media_mode: MediaTranscodeMode = "webp",
    exclude_nonclinical_fts: bool = True,
    fts_prefix: str = "",
    zstd_level: int = 12,
    drop_feature_hash_embeddings: bool = True,
    briefings_json: Path | None = None,
) -> CompactPackReport:
    if not input_paths:
        raise ValueError("At least one input SQLite pack is required.")

    input_bytes = sum(path.stat().st_size for path in input_paths)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    temp_path = output_path.with_suffix(".compact.tmp.db")
    if temp_path.exists():
        temp_path.unlink()

    with closing(sqlite3.connect(temp_path)) as conn:
        conn.execute("PRAGMA page_size = 4096")
        conn.execute("PRAGMA journal_mode = OFF")
        conn.execute("PRAGMA synchronous = OFF")
        conn.execute("PRAGMA temp_store = MEMORY")
        _apply_full_schema(conn)
        _copy_inputs(
            conn,
            input_paths,
            pack_id,
            drop_feature_hash_embeddings=drop_feature_hash_embeddings,
        )

        # 1. Extract and deduplicate inline base64 images + clean chunk metadata bloat.
        media_cache: dict[str, tuple[str, int | None, int | None, bytes]] = {}
        media_occurrences = 0
        media_raw_b64_bytes = 0
        doc_media_refs: set[tuple[str, str, str]] = set()

        chunks_by_version: dict[str, list[tuple[str, str, str]]] = {}
        for chunk_id, ver_id, orig_text, meta_json in conn.execute(
            "SELECT id, document_version_id, original_text, metadata_json "
            "FROM chunks ORDER BY document_version_id, order_index"
        ).fetchall():
            ver_key = str(ver_id)
            text_str = str(orig_text)

            def _replace_data_url(match: re.Match[str], ver_key_bound: str = ver_key) -> str:
                nonlocal media_occurrences, media_raw_b64_bytes
                media_occurrences += 1
                media_raw_b64_bytes += len(match.group(0))
                ext = match.group(1).lower()
                b64_clean = re.sub(r"\s+", "", match.group(2))
                try:
                    raw_img = base64.b64decode(b64_clean)
                except Exception:
                    return match.group(0)
                raw_sha = hashlib.sha256(raw_img).hexdigest()
                if raw_sha not in media_cache:
                    stored_bytes, mime, w, h = _transcode_image(raw_img, ext, media_mode)
                    media_cache[raw_sha] = (mime, w, h, stored_bytes)
                doc_media_refs.add((ver_key_bound, raw_sha, raw_sha))
                return f"minimed-media://{raw_sha}"

            rewritten = _DATA_URL_RE.sub(_replace_data_url, text_str)
            cleaned_meta = _strip_chunk_metadata_bloat(str(meta_json))
            chunks_by_version.setdefault(ver_key, []).append(
                (str(chunk_id), rewritten, cleaned_meta)
            )

        if media_cache:
            conn.executemany(
                """INSERT OR IGNORE INTO media_assets(
                     sha256, mime_type, width, height, byte_length, payload
                   ) VALUES (?, ?, ?, ?, ?, ?)""",
                [
                    (sha, mime, w, h, len(payload), payload)
                    for sha, (mime, w, h, payload) in media_cache.items()
                ],
            )
            conn.executemany(
                """INSERT OR IGNORE INTO document_media_refs(
                     document_version_id, asset_key, media_sha256
                   ) VALUES (?, ?, ?)""",
                list(doc_media_refs),
            )

        # Update cleaned chunk metadata before rebuilding FTS (keeps terminologySearchNames).
        conn.executemany(
            "UPDATE chunks SET metadata_json = ? WHERE id = ?",
            [
                (cleaned_meta, chunk_id)
                for group in chunks_by_version.values()
                for chunk_id, _, cleaned_meta in group
            ],
        )

        # 2. Rebuild external-content FTS5 (excluding bibliography / UUR-UDD boilerplate).
        indexed_fts, excluded_fts = _rebuild_compact_fts(
            conn,
            fts_prefix=fts_prefix,
            exclude_nonclinical_fts=exclude_nonclinical_fts,
        )

        # 3. Compress per-document text blocks with zstd and record exact spans + SHA-256 digests.
        raw_text_bytes = 0
        compressed_text_bytes = 0
        span_rows: list[tuple[str, int, int, int, str]] = []
        block_rows: list[tuple[int, str, None, str, int, str, bytes]] = []
        sample_checks: list[tuple[str, int, int, int, str]] = []

        for block_id, (ver_key, group) in enumerate(chunks_by_version.items(), start=1):
            buf = bytearray()
            for chunk_id, text_str, _ in group:
                encoded = text_str.encode("utf-8")
                offset = len(buf)
                buf.extend(encoded)
                text_sha = hashlib.sha256(encoded).hexdigest()
                span_rows.append((chunk_id, block_id, offset, len(encoded), text_sha))
                if len(sample_checks) < 25:
                    sample_checks.append((chunk_id, block_id, offset, len(encoded), text_sha))

            raw_bytes = bytes(buf)
            raw_text_bytes += len(raw_bytes)
            block_sha = hashlib.sha256(raw_bytes).hexdigest()
            compressed = _zstd_compress(raw_bytes, level=zstd_level)
            if len(compressed) < len(raw_bytes):
                codec = "zstd"
                payload = compressed
            else:
                codec = "raw"
                payload = raw_bytes
            compressed_text_bytes += len(payload)
            block_rows.append((block_id, ver_key, None, codec, len(raw_bytes), block_sha, payload))

        conn.executemany(
            """INSERT INTO chunk_text_blocks(
                 id, document_version_id, dictionary_id, codec, uncompressed_bytes, sha256, payload
               ) VALUES (?, ?, ?, ?, ?, ?, ?)""",
            block_rows,
        )
        conn.executemany(
            """INSERT INTO chunk_text_spans(
                 chunk_id, block_id, byte_offset, byte_length, text_sha256
               ) VALUES (?, ?, ?, ?, ?)""",
            span_rows,
        )

        # 4. Empty inline original_text and normalized_text on chunks; mark state in app_metadata.
        conn.execute("UPDATE chunks SET original_text = '', normalized_text = ''")
        conn.execute(
            "INSERT OR REPLACE INTO app_metadata(key, value) VALUES (?, ?)",
            (SEARCH_TEXT_STATE_KEY, SEARCH_TEXT_EMPTIED),
        )
        conn.execute(
            "INSERT OR REPLACE INTO app_metadata(key, value) "
            "VALUES ('compact_text_layout', '012-zstd-blocks')"
        )

        briefings_embedded = _embed_briefings(conn, briefings_json) if briefings_json else 0

        # 5. Compact database file and verify integrity + sample round-trip hashes.
        conn.commit()
        conn.execute("VACUUM")
        conn.execute("PRAGMA optimize")

        quick = conn.execute("PRAGMA quick_check").fetchone()
        if quick is None or quick[0] != "ok":
            raise RuntimeError(f"Compact pack quick_check failed: {quick}")

        checked_blocks: dict[int, bytes] = {}
        for chunk_id, b_id, offset, length, expected_sha in sample_checks:
            if b_id not in checked_blocks:
                row = conn.execute(
                    "SELECT codec, payload FROM chunk_text_blocks WHERE id = ?", (b_id,)
                ).fetchone()
                assert row is not None
                checked_blocks[b_id] = (
                    _zstd_decompress(bytes(row[1])) if row[0] == "zstd" else bytes(row[1])
                )
            actual_slice = checked_blocks[b_id][offset : offset + length]
            actual_sha = hashlib.sha256(actual_slice).hexdigest()
            if actual_sha != expected_sha:
                raise RuntimeError(f"Round-trip checksum mismatch for chunk {chunk_id}.")

        documents_count = int(conn.execute("SELECT COUNT(*) FROM documents").fetchone()[0])
        sections_count = int(conn.execute("SELECT COUNT(*) FROM sections").fetchone()[0])
        chunks_count = int(conn.execute("SELECT COUNT(*) FROM chunks").fetchone()[0])
        table_bytes = _measure_table_bytes(conn)

    temp_path.replace(output_path)
    output_bytes = output_path.stat().st_size
    media_stored_bytes = sum(len(payload) for _, _, _, payload in media_cache.values())
    return CompactPackReport(
        input_files=len(input_paths),
        input_bytes=input_bytes,
        output_bytes=output_bytes,
        compression_ratio=round(input_bytes / max(1, output_bytes), 2),
        documents=documents_count,
        sections=sections_count,
        chunks=chunks_count,
        chunks_indexed_in_fts=indexed_fts,
        chunks_excluded_from_fts=excluded_fts,
        text_blocks=len(block_rows),
        raw_text_bytes=raw_text_bytes,
        compressed_text_bytes=compressed_text_bytes,
        media_occurrences=media_occurrences,
        media_unique_assets=len(media_cache),
        media_raw_base64_bytes=media_raw_b64_bytes,
        media_stored_bytes=media_stored_bytes,
        media_mode=media_mode,
        briefings_embedded=briefings_embedded,
        table_bytes=table_bytes,
    )


def report_to_json(report: CompactPackReport) -> str:
    return json.dumps(asdict(report), ensure_ascii=False, indent=2) + "\n"
