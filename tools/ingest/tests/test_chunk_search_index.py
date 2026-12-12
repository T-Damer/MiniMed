from __future__ import annotations

import gzip
import sqlite3
from contextlib import closing
from pathlib import Path

import pytest

from localmed_ingest.chunk_search_index import build_chunk_search_index
from localmed_ingest.edition_manifest import sha256_file


def _pack(path: Path, title: str, body: str, detail: str = "full") -> Path:
    with closing(sqlite3.connect(path)) as db:
        db.execute(
            "CREATE VIRTUAL TABLE chunks_fts USING fts5("
            "chunk_id UNINDEXED, title, section_path, normalized_text, content='', "
            f"detail={detail}, tokenize='unicode61 remove_diacritics 2')"
        )
        db.executemany(
            "INSERT INTO chunks_fts(rowid,title,section_path,normalized_text) VALUES (?,?,?,?)",
            [(5, title, "Обзор", body), (97, "", "Глава", "недостаточность")],
        )
        db.commit()
    return path


def test_positional_index_preserves_fragment_identity_and_column_order(tmp_path: Path) -> None:
    a = _pack(tmp_path / "a.db", "Сердечная недостаточность", "класс класс первый")
    b = _pack(tmp_path / "b.db", "Сердечная", "класс первый класс")
    archive = tmp_path / "a.db.gz"
    archive.write_bytes(gzip.compress(a.read_bytes()))
    dest = tmp_path / "index.db"
    assert build_chunk_search_index([archive, a, b], dest) == 4
    with closing(sqlite3.connect(dest)) as db:

        def hits(expression: str) -> set[tuple[str, int]]:
            return set(
                db.execute(
                    "SELECT sha256, fragments.rowid & 4294967295 FROM fragments "
                    "JOIN pack ON pack.id=(fragments.rowid >> 32) WHERE fragments MATCH ?",
                    (expression,),
                )
            )

        assert hits('title:"сердечная недост"*') == {(sha256_file(a), 5)}
        assert hits('"сердечная" AND "недостаточность"') == {(sha256_file(a), 5)}
        assert hits('"класс класс"') == {(sha256_file(a), 5)}
        assert hits('"первый класс"') == {(sha256_file(b), 5)}
        assert hits('section_path:"глава"') == {(sha256_file(a), 97), (sha256_file(b), 97)}
        assert db.execute(
            "SELECT sha256 FROM pack WHERE id IN "
            "(SELECT DISTINCT rowid >> 32 FROM fragments WHERE fragments MATCH ?)",
            ('"класс класс"',),
        ).fetchall() == [(sha256_file(a),)]
    with pytest.raises(FileExistsError):
        build_chunk_search_index([b], dest)


def test_positions_required(tmp_path: Path) -> None:
    dest = tmp_path / "index.db"
    with pytest.raises(ValueError, match="positions"):
        build_chunk_search_index([_pack(tmp_path / "source.db", "раздел", "текст", "none")], dest)
    assert not dest.exists()
