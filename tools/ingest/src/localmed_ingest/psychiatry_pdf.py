"""Prepare the reviewed two-column 4661.pdf spans for the local definition reference."""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
from typing import TypedDict, cast

import pymupdf

from localmed_ingest.definition_reference_pack import digest, encoded, number, obj, seq, text
from localmed_ingest.definition_supplied_inputs import register_supplied_inputs

PDF = Path("raw/psychiatry/4661.pdf")
PDF_SHA = "05ce0cc41c9714a6e8ae436441ff2d0cebc4987f5443a5e6297ab9e347a12bd6"
DISCOVERY_SHA = "443e8d54435ee27bb3c73b4aec3f74f583b46a281de1c3c2e43f30bbe3f0b8d7"
PROFILE = Path(__file__).resolve().parents[4] / "content/reference-authoring/psychiatry-4661.json"
OUTPUT = Path("intermediate/psychiatry")


class _Span(TypedDict):
    text: str


class _Line(TypedDict):
    bbox: tuple[float, float, float, float]
    spans: list[_Span]


class _Block(TypedDict, total=False):
    lines: list[_Line]


class _Layout(TypedDict):
    blocks: list[_Block]


def columns(page: pymupdf.Page) -> tuple[list[str], list[str]]:
    """Use visual body lines, since PDF content order interleaves the two columns."""
    layout = cast(_Layout, page.get_text("dict"))  # pyright: ignore[reportUnknownMemberType]
    lines = sorted(
        (
            round(line["bbox"][1], 2),
            line["bbox"][0],
            "".join(span["text"] for span in line["spans"]).strip(),
        )
        for block in layout["blocks"]
        for line in block.get("lines", [])
        if 30 <= line["bbox"][1] < 809
    )
    return [t for _, x, t in lines if x < 300], [t for _, x, t in lines if x >= 300]


def excerpt(lines: list[str], first: int, last: int, checksum: str) -> str:
    if not 1 <= first <= last <= len(lines):
        raise ValueError("Invalid PDF line span")
    body = ""
    for line in lines[first - 1 : last]:
        body += ("" if body.endswith("-") else " ") + line
    body = " ".join(body.split())
    if not body or digest(body) != checksum:
        raise ValueError("PDF excerpt differs from the reviewed lines")
    return body


def prepare(root: Path) -> None:
    root = root.resolve(strict=True)
    source = (root / PDF).resolve(strict=True)
    destination = (root / OUTPUT).resolve()
    if not source.is_relative_to(root) or not destination.is_relative_to(root):
        raise ValueError("Path outside the supplied root")
    data = source.read_bytes()
    if hashlib.sha256(data).hexdigest() != PDF_SHA:
        raise ValueError("Unexpected psychiatry PDF edition")
    with pymupdf.open(stream=data, filetype="pdf") as document:
        pages = [columns(page) for page in document]
    descriptor = {
        "id": 1,
        "title": "Психиатрия · Термины и определения",
        "publisher": "Российское общество психиатров",
        "sourceType": "owner-pdf",
        "baseUrl": "",
        "fileName": PDF.name,
        "sourceSha256": PDF_SHA,
        "releaseEligible": False,
        "rightsStatus": "owner-local-only",
        "accessed": "2026-12-12",
    }
    articles: list[dict[str, object]] = []
    for value in seq(json.loads(PROFILE.read_bytes()), 110):
        row = obj(value)
        ordinal = number(row["ordinal"])
        page, column = number(row["page"]), number(row["column"])
        first, last = number(row["first"]), number(row["last"])
        checksum = text(row["sha256"])
        body = excerpt(pages[page - 1][column - 1], first, last, checksum)
        block = {
            "id": ordinal,
            "source": 1,
            "text": body,
            "textSha256": checksum,
            "locator": f"С. {page}, столбец {column}, строки {first}–{last}",
            "pageStart": page,
            "pageEnd": page,
            "column": column,
            "lineStart": first,
            "lineEnd": last,
            "sourceVerification": {
                "method": "visible-paragraph-exact-v1",
                "responseSha256": PDF_SHA,
                "paragraphSha256": checksum,
                "excerptSha256": checksum,
                "start": 0,
                "end": len(body),
                "retrievedAt": "2026-12-12",
            },
        }
        term = {
            "id": row.get("target", f"psychiatry.4661.{ordinal}"),
            "title": row["title"],
            "aliases": row["aliases"],
            "kind": row.get("kind", "term"),
            "coverage": "definition",
            "blockIds": [ordinal],
            "sense": {
                "field": "psychiatry",
                "fieldLabel": "психиатрия",
                "documents": 1,
                "authority": 2,
            },
        }
        articles.append({"block": block, "term": term, "completion": "target" in row})

    destination.mkdir(parents=True, exist_ok=False)
    inputs: list[Path] = []
    for completing, name in [(False, "articles"), (True, "completions")]:
        group = [item for item in articles if item["completion"] == completing]
        terms = [obj(item["term"]) for item in group]
        catalog: dict[str, object] = {
            "version": 3,
            "id": f"psychiatry.4661.{name}",
            "publicationState": "local-dev",
            "textKind": "source-excerpt",
            "reviewStatus": "requires-review",
            "sources": [descriptor],
            "blocks": [item["block"] for item in group],
            "terms": terms,
        }
        if completing:
            catalog["completionTargets"] = [
                {"id": t["id"], "expectedTitle": t["title"], "discoveryReceipt": DISCOVERY_SHA}
                for t in terms
            ]
        path = OUTPUT / f"{name}.json"
        (root / path).write_text(encoded(catalog), encoding="utf-8")
        inputs.append(path)
    register_supplied_inputs(root, OUTPUT / "manifest.json", tuple(inputs), (PDF,))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, required=True)
    prepare(parser.parse_args().root)
