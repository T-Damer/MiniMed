"""Build a shared positional index from immutable, possibly compacted module packs."""

from __future__ import annotations

import argparse
import sqlite3
from collections.abc import Iterable
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory

from localmed_ingest.edition_manifest import sha256_file
from localmed_ingest.module_search_routing import _TOKENIZER, _decoded_pack

_SCHEMA_V2 = """
PRAGMA user_version = 2;
CREATE TABLE pack(id INTEGER PRIMARY KEY, sha256 TEXT NOT NULL UNIQUE);
CREATE VIRTUAL TABLE fragments USING fts5(
  title, section_path, normalized_text, content='', columnsize=0,
  tokenize='unicode61 remove_diacritics 2'
);
"""
# The high word selects the immutable pack. The low word is the original FTS rowid.
_SHIFT = 32
_ROWS = """
SELECT doc,
       group_concat(term, ' ') FILTER (WHERE col='title'),
       group_concat(term, ' ') FILTER (WHERE col='section_path'),
       group_concat(term, ' ') FILTER (WHERE col='normalized_text'),
       count(*) FILTER (WHERE col NOT IN ('title','section_path','normalized_text')
                          OR col IS NULL OR offset IS NULL)
FROM (SELECT doc, col, offset, term FROM temp.terms ORDER BY doc, col, offset)
GROUP BY doc
"""


def _add_pack(index: sqlite3.Connection, path: Path) -> int:
    checksum = sha256_file(path)
    if index.execute("SELECT 1 FROM pack WHERE sha256=?", (checksum,)).fetchone():
        return 0
    with closing(sqlite3.connect(path.as_uri() + "?mode=ro&immutable=1", uri=True)) as source:
        schema = source.execute("SELECT sql FROM sqlite_schema WHERE name='chunks_fts'").fetchone()
        if not schema or not _TOKENIZER.search(str(schema[0])):
            raise ValueError(f"Unsupported FTS tokenizer: {path.name}")
        source.execute(
            "CREATE VIRTUAL TABLE temp.terms USING fts5vocab('main','chunks_fts','instance')"
        )
        pack_id = index.execute("INSERT INTO pack(sha256) VALUES (?)", (checksum,)).lastrowid
        if not pack_id:
            raise RuntimeError("Missing pack identity")
        base = pack_id << _SHIFT
        count = 0
        for doc, title, section, body, invalid in source.execute(_ROWS):
            if invalid or not 0 < doc < (1 << _SHIFT):
                raise ValueError(f"Unsupported FTS positions or rowid: {path.name}")
            index.execute(
                "INSERT INTO fragments(rowid,title,section_path,normalized_text) VALUES (?,?,?,?)",
                (base + doc, title, section, body),
            )
            count += 1
        return count


def build_chunk_search_index(inputs: Iterable[Path], destination: Path) -> int:
    """Publish only a complete, checked index. No source content is stored alongside FTS."""
    destination = destination.resolve()
    if destination.exists():
        raise FileExistsError(destination)
    sources = sorted({path.resolve(strict=True) for path in inputs})
    with TemporaryDirectory(prefix="chunk-index-", dir=destination.parent) as temp:
        stage = Path(temp) / "chunks.db"
        count = 0
        with closing(sqlite3.connect(stage)) as index:
            index.executescript(_SCHEMA_V2)
            for source in sources:
                with _decoded_pack(source, Path(temp) / "pack.db") as decoded:
                    count += _add_pack(index, decoded)
            if not count:
                raise ValueError("No searchable fragments")
            index.execute("INSERT INTO fragments(fragments) VALUES ('optimize')")
            index.execute("INSERT INTO fragments(fragments) VALUES ('integrity-check')")
            index.commit()
            index.execute("VACUUM")
        destination.hardlink_to(stage)
    return count


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("packs", type=Path, nargs="+")
    args = parser.parse_args()
    print(f"Indexed {build_chunk_search_index(args.packs, args.output)} searchable fragments.")


if __name__ == "__main__":
    main()
