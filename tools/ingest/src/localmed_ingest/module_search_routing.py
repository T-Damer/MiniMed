"""Build and exercise a shared FTS5 module router from finished SQLite packs."""

from __future__ import annotations

import argparse
import gzip
import re
import shutil
import sqlite3
import subprocess
from collections.abc import Generator, Iterable
from contextlib import closing, contextmanager
from pathlib import Path
from tempfile import TemporaryDirectory

from localmed_ingest.edition_manifest import sha256_file

_SCHEMA_V1 = """
PRAGMA user_version = 1;
CREATE TABLE pack(id INTEGER PRIMARY KEY, sha256 TEXT NOT NULL UNIQUE);
CREATE VIRTUAL TABLE vocabulary USING fts5(
  tokens, content='', detail=none, columnsize=0,
  tokenize='unicode61 remove_diacritics 2', prefix='2 3'
);
"""
_TOKENIZER = re.compile(r"""\btokenize\s*=\s*(['"])unicode61 remove_diacritics 2\1""")
_WORD = "[a-zA-Zа-яА-ЯёЁ0-9]+"
_LITERAL = rf'"{_WORD}(?: {_WORD})*"\*?'
_LEXEME = re.compile(rf"{_LITERAL}|\btitle\s*:|\b(?:AND|OR)\b|[()]")


def routing_expression(fts_query: str) -> str | None:
    """Relax a positive FTS expression to pack-level term and prefix predicates."""
    parts: list[str] = []
    offset = 0
    depth = 0
    needs_operand = True
    column_filter = False
    for match in _LEXEME.finditer(fts_query):
        if fts_query[offset : match.start()].strip():
            return None
        offset = match.end()
        lexeme = match[0]
        if lexeme.endswith(":") and needs_operand and not column_filter:
            column_filter = True
            continue
        if lexeme == "(" and needs_operand:
            depth += 1
        elif lexeme == ")" and not needs_operand and depth:
            depth -= 1
        elif lexeme in {"AND", "OR"} and not needs_operand:
            needs_operand = True
        elif lexeme.startswith('"') and needs_operand:
            needs_operand = False
        else:
            return None
        column_filter = False
        if lexeme.startswith('"'):
            # Terms can be in different chunks/columns. Only the last word can be a prefix.
            words = lexeme.rstrip("*")[1:-1].split(" ")
            terms = [f'"{word}"' for word in words]
            if lexeme.endswith("*"):
                terms[-1] += "*"
            parts.append("(" + " AND ".join(terms) + ")")
        else:
            parts.append(lexeme)
    return (
        " ".join(parts)
        if not needs_operand and not depth and not fts_query[offset:].strip()
        else None
    )


def candidate_checksums(
    index: sqlite3.Connection, fts_query: str, installed: frozenset[str]
) -> frozenset[str]:
    """Unknown pack versions and unsupported queries keep their ordinary search."""
    query = routing_expression(fts_query)
    if query is None:
        return installed
    covered = {str(row[0]) for row in index.execute("SELECT sha256 FROM pack")}
    matches = {
        str(row[0])
        for row in index.execute(
            "SELECT pack.sha256 FROM vocabulary JOIN pack ON pack.id = vocabulary.rowid "
            "WHERE vocabulary MATCH ?",
            (query,),
        )
    }
    return installed.difference(covered).union(installed.intersection(matches))


@contextmanager
def _decoded_pack(path: Path, scratch: Path) -> Generator[Path]:
    if path.suffix == ".db":
        yield path
        return
    try:
        with scratch.open("wb") as target:
            if path.name.endswith(".db.zst"):
                subprocess.run(["zstd", "-qdc", str(path)], stdout=target, check=True)
            elif path.name.endswith(".db.gz"):
                with gzip.open(path, "rb") as source:
                    shutil.copyfileobj(source, target)
            else:
                raise ValueError(f"Expected a SQLite pack or its gzip/zstd archive: {path}")
        yield scratch
    finally:
        scratch.unlink(missing_ok=True)


def _add_pack(index: sqlite3.Connection, path: Path) -> bool:
    checksum = sha256_file(path)
    if index.execute("SELECT 1 FROM pack WHERE sha256 = ?", (checksum,)).fetchone():
        return False
    with closing(sqlite3.connect(path.as_uri() + "?mode=ro&immutable=1", uri=True)) as pack:
        schema = pack.execute("SELECT sql FROM sqlite_schema WHERE name = 'chunks_fts'").fetchone()
        if schema is None or not _TOKENIZER.search(str(schema[0])):
            raise ValueError(f"Unsupported chunks_fts tokenizer or missing table: {path.name}")
        # Compacted packs have discarded normalized_text. Use their indexed terms directly.
        pack.execute("CREATE VIRTUAL TABLE temp.terms USING fts5vocab('main', 'chunks_fts', 'row')")
        tokens = " ".join(str(row[0]) for row in pack.execute("SELECT term FROM temp.terms"))
    row = index.execute("INSERT INTO pack(sha256) VALUES (?) RETURNING id", (checksum,)).fetchone()
    if row is None:
        raise RuntimeError("A routing index row was not created.")
    index.execute("INSERT INTO vocabulary(rowid, tokens) VALUES (?, ?)", (row[0], tokens))
    return True


def build_module_search_index(inputs: Iterable[Path], destination: Path) -> int:
    destination = destination.resolve()
    if destination.exists():
        raise FileExistsError(destination)
    sources = sorted({path.resolve(strict=True) for path in inputs})
    if not sources:
        raise ValueError("At least one module index is required.")
    with TemporaryDirectory(prefix="module-search-", dir=destination.parent) as temp:
        stage = Path(temp) / "routes.db"
        count = 0
        with closing(sqlite3.connect(stage)) as index:
            index.executescript(_SCHEMA_V1)
            for source in sources:
                with _decoded_pack(source, Path(temp) / "pack.db") as decoded:
                    count += _add_pack(index, decoded)
            index.execute("INSERT INTO vocabulary(vocabulary) VALUES ('optimize')")
            index.execute("INSERT INTO vocabulary(vocabulary) VALUES ('integrity-check')")
            index.commit()
            index.execute("VACUUM")
        # Publish only a complete file, and never overwrite an existing index.
        destination.hardlink_to(stage)
    return count


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("packs", type=Path, nargs="+")
    args = parser.parse_args()
    count = build_module_search_index(args.packs, args.output)
    print(f"Indexed {count} unique module versions.")


if __name__ == "__main__":
    main()
