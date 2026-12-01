"""Tests for Migration 012 compact pack compaction and consolidation."""

from __future__ import annotations

import base64
import json
import sqlite3
from contextlib import closing
from pathlib import Path

from localmed_ingest.compact_pack import compact_packs
from localmed_ingest.sqlite_builder import schema_sql


def _make_sample_pack(path: Path, doc_id: str, title: str, clinical_body: str) -> None:
    png_1x1 = base64.b64encode(
        b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
        b"\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc\xf8\xff\xff?"
        b"\x00\x05\xfe\x02\xfeA\xe2\x1b\x85\x00\x00\x00\x00IEND\xaeB`\x82"
    ).decode("ascii")
    ver_id = f"{doc_id}@v1"
    biblio_body = "Иванов И.И. Статья про экзотическийтерминбиблиографии 2020;1:10-12."
    full_body = f"{clinical_body} ![Схема](data:image/png;base64,{png_1x1})"
    with closing(sqlite3.connect(path)) as conn:
        conn.executescript(schema_sql(include_indexes=True))
        conn.execute(
            "INSERT INTO content_packs VALUES (?, '1.0.0', 2, ?, ?, '2026-12-01T00:00:00Z', 1)",
            (f"pack.{doc_id}", title, "sha256:" + "a" * 64),
        )
        conn.execute(
            "INSERT INTO documents VALUES "
            "(?, ?, ?, ?, 'clinical-recommendation', 'active', '[\"therapy\"]', '{}', ?)",
            (doc_id, f"pack.{doc_id}", title, title, ver_id),
        )
        conn.execute(
            "INSERT INTO document_versions VALUES "
            "(?, ?, '2026', '2026-01-01', NULL, ?, '2026-12-01T00:00:00Z')",
            (ver_id, doc_id, "sha256:" + "b" * 64),
        )
        conn.execute(
            "INSERT INTO sections VALUES "
            "(?, ?, NULL, '3. Лечение', 'лечение', 'treatment', 1, 0, 1, 1, ?, '[\"3. Лечение\"]')",
            (f"{doc_id}.s1", ver_id, f"{doc_id}-s1"),
        )
        conn.execute(
            "INSERT INTO sections VALUES "
            "(?, ?, NULL, 'Список литературы', 'список литературы', 'references', "
            "1, 1, 2, 2, ?, '[\"Список литературы\"]')",
            (f"{doc_id}.s2", ver_id, f"{doc_id}-s2"),
        )
        conn.execute(
            "INSERT INTO chunks VALUES (?, ?, ?, 0, ?, ?, 1, 1, 0, 100, NULL, ?, ?, ?)",
            (
                f"{doc_id}.c1",
                ver_id,
                f"{doc_id}.s1",
                full_body,
                clinical_body.lower(),
                f"{doc_id}.c2",
                f"{doc_id}-c1",
                json.dumps({"sourceSpans": [{"rawPath": "/tmp/foo"}], "kind": "clinical"}),
            ),
        )
        conn.execute(
            "INSERT INTO chunks VALUES (?, ?, ?, 1, ?, ?, 2, 2, 0, 80, ?, NULL, ?, '{}')",
            (
                f"{doc_id}.c2",
                ver_id,
                f"{doc_id}.s2",
                biblio_body,
                biblio_body.lower(),
                f"{doc_id}.c1",
                f"{doc_id}-c2",
            ),
        )
        conn.commit()


def test_compact_packs_consolidates_compresses_dedups_media_and_filters_biblio(
    tmp_path: Path,
) -> None:
    p1 = tmp_path / "kr1.db"
    p2 = tmp_path / "kr2.db"
    out = tmp_path / "compact.db"
    briefings = tmp_path / "kr-briefings.json"

    _make_sample_pack(
        p1,
        "kr.rf.100_1",
        "Внебольничная пневмония",
        "Назначают амоксициллин 500 мг 3 раза в сутки. " * 20,
    )
    _make_sample_pack(
        p2,
        "kr.rf.200_1",
        "Хроническая сердечная недостаточность",
        "Базисная терапия включает ингибиторы АПФ и бета-блокаторы. " * 20,
    )
    briefings.write_text(
        json.dumps(
            {
                "schemaVersion": 1,
                "briefings": [
                    {
                        "krId": "kr.rf.100_1",
                        "sourceSha256": "c" * 64,
                        "definition": "Острое инфекционное заболевание лёгких.",
                    }
                ],
            },
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )

    report = compact_packs(
        [p1, p2],
        out,
        pack_id="minimed.clinical.compact",
        media_mode="none",
        exclude_nonclinical_fts=True,
        briefings_json=briefings,
    )

    assert report.input_files == 2
    assert report.documents == 2
    assert report.chunks == 4
    assert report.chunks_indexed_in_fts == 2
    assert report.chunks_excluded_from_fts == 2
    assert report.media_occurrences == 2
    assert report.media_unique_assets == 1
    assert report.briefings_embedded == 1
    assert report.compressed_text_bytes < report.raw_text_bytes

    with closing(sqlite3.connect(out)) as conn:
        # Inline chunk text is emptied; spans and blocks hold compressed text.
        non_empty = conn.execute(
            "SELECT COUNT(*) FROM chunks WHERE original_text <> '' OR normalized_text <> ''"
        ).fetchone()[0]
        assert non_empty == 0
        # Clinical term is searchable via FTS5, bibliography term is excluded from FTS5.
        clinical_hits = conn.execute(
            "SELECT COUNT(*) FROM chunks_fts WHERE chunks_fts MATCH 'амоксициллин'"
        ).fetchone()[0]
        biblio_hits = conn.execute(
            "SELECT COUNT(*) FROM chunks_fts "
            "WHERE chunks_fts MATCH 'экзотическийтерминбиблиографии'"
        ).fetchone()[0]
        assert clinical_hits == 1
        assert biblio_hits == 0
        # sourceSpans bloat stripped while keeping clinical metadata.
        meta = json.loads(
            conn.execute("SELECT metadata_json FROM chunks WHERE id = 'kr.rf.100_1.c1'").fetchone()[
                0
            ]
        )
        assert "sourceSpans" not in meta
        assert meta["kind"] == "clinical"
        # Briefing embedded with exact source_sha256.
        brief_sha = conn.execute(
            "SELECT source_sha256 FROM document_briefings WHERE document_id = 'kr.rf.100_1'"
        ).fetchone()[0]
        assert brief_sha == "c" * 64
