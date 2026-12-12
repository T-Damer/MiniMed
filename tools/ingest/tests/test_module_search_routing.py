from __future__ import annotations

import gzip
import sqlite3
from contextlib import closing
from pathlib import Path

import pytest

from localmed_ingest.edition_manifest import sha256_file
from localmed_ingest.module_search_routing import (
    build_module_search_index,
    candidate_checksums,
    routing_expression,
)


def _pack(
    path: Path, *rows: tuple[str, str], tokenizer: str = "unicode61 remove_diacritics 2"
) -> Path:
    with closing(sqlite3.connect(path)) as db:
        # In released compact packs the searchable token positions remain in FTS after the text
        # backing the index is gone. A contentless fixture exercises the same vocab scan.
        db.execute(
            "CREATE VIRTUAL TABLE chunks_fts USING fts5("
            f"title, body, content='', tokenize='{tokenizer}', prefix='2 3')"
        )
        db.executemany("INSERT INTO chunks_fts(title, body) VALUES (?,?)", rows)
        db.commit()
    return path


def test_router_keeps_real_hits_and_unknown_versions(tmp_path: Path) -> None:
    drug = _pack(tmp_path / "drug.db", ("Рисперидон", "Дозировка и применение"))
    terms_in_different_chunks = _pack(
        tmp_path / "reference.db", ("Сердечная", "Кардиология"), ("", "Недостаточность")
    )
    phrase = _pack(tmp_path / "kr.db", ("Сердечная недостаточность", "Диагностика"))
    updated = _pack(tmp_path / "updated.db", ("Рисперидон", "Обновлённая редакция"))
    installed = frozenset(
        sha256_file(path) for path in (drug, phrase, terms_in_different_chunks, updated)
    )
    archive = tmp_path / "drug.db.gz"
    archive.write_bytes(gzip.compress(drug.read_bytes()))
    index = tmp_path / "router.db"
    assert build_module_search_index([archive, drug, phrase, terms_in_different_chunks], index) == 3

    missing = sha256_file(updated)
    with closing(sqlite3.connect(index)) as db:
        assert candidate_checksums(db, '"исперидон"*', installed) == {missing}
        assert candidate_checksums(db, '"рисперидон"*', installed) == {
            sha256_file(drug),
            missing,
        }
        assert (
            candidate_checksums(db, 'title : ("сердечная недостаточ"* OR "применение")', installed)
            == installed
        )
        assert candidate_checksums(db, '"рисперидон"*', frozenset({sha256_file(phrase)})) == set()
        assert candidate_checksums(db, '"рисперидон" NOT "схема"', installed) == installed


@pytest.mark.parametrize(
    "query",
    [
        '"ЭКГ" NOT "ПВ"',
        'NEAR("ЭКГ" "ПВ")',
        '"ЭКГ" "ПВ"',
        'normalized_text : "ЭКГ"',
        '"025-1/у"',
        '"ЭКГ" OR',
        'title : ("ЭКГ"',
    ],
)
def test_parser_keeps_unsupported_expressions_on_original_path(query: str) -> None:
    assert routing_expression(query) is None


def test_build_rejects_an_incompatible_tokenizer_without_publishing(tmp_path: Path) -> None:
    valid = _pack(tmp_path / "a.db", ("Шизофрения", "Лечение"))
    invalid = _pack(
        tmp_path / "b.db", ("Шизофрения", "Лечение"), tokenizer="unicode61 remove_diacritics 0"
    )
    index = tmp_path / "router.db"
    with pytest.raises(ValueError, match="Unsupported chunks_fts"):
        build_module_search_index([valid, invalid], index)
    assert not index.exists()
