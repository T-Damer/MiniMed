#!/usr/bin/env python3
"""Stage the verified offline core and a locally built router for Android packaging."""

import argparse
import gzip
import hashlib
import re
import shutil
import sqlite3
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("routing_index", type=Path)
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    root = Path(__file__).resolve().parent.parent
    descriptor = (root / "apps/app/src/composition/core-download.ts").read_text()
    edition = re.search(r"/download/(core-[\d.]+)/core\.db\.gz", descriptor)
    checksum = re.search(r"transferSha256: 'sha256:([0-9a-f]{64})'", descriptor)
    if edition is None or checksum is None:
        raise RuntimeError("The Android core transfer identity could not be read.")
    core = root / "output" / f"release-{edition[1]}" / "core.db.gz"
    with core.open("rb") as source:
        if hashlib.file_digest(source, "sha256").hexdigest() != checksum[1]:
            raise RuntimeError("The staged core does not match the Android core transfer.")

    index = args.routing_index.resolve(strict=True)
    with closing(sqlite3.connect(index.as_uri() + "?mode=ro&immutable=1", uri=True)) as database:
        version = database.execute("PRAGMA user_version").fetchone()
        coverage = database.execute("SELECT count(*) FROM pack").fetchone()
        if version not in ((1,), (2,)) or coverage is None or coverage[0] == 0:
            raise RuntimeError("The module routing index is unsupported or empty.")
        table = "fragments" if version == (2,) else "vocabulary"
        if not database.execute(
            "SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?", (table,)
        ).fetchone():
            raise RuntimeError("Missing search table for the declared schema version.")
        if database.execute("PRAGMA quick_check").fetchall() != [("ok",)]:
            raise RuntimeError("The module routing index failed SQLite validation.")

    destination = args.destination / "minimed-search"
    destination.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=args.destination) as scratch:
        stage = Path(scratch)
        shutil.copyfile(core, stage / "core.db.gzip")
        digest = hashlib.sha256()
        with (
            index.open("rb") as source,
            (stage / "module-search-routing.db.gzip").open("wb") as archive,
            gzip.GzipFile(filename="", fileobj=archive, mode="wb", mtime=0) as target,
        ):
            while block := source.read(1024 * 1024):
                digest.update(block)
                target.write(block)
        (stage / "module-search-routing.db.sha256").write_text(digest.hexdigest() + "\n")
        for asset in stage.iterdir():
            asset.replace(destination / asset.name)
    print(f"Staged offline core and module router for {coverage[0]} pack indexes.")


if __name__ == "__main__":
    main()
