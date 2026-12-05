"""Package the original raster figures from Appendix Б of the active КР as lossless WebP."""

import base64
import hashlib
import json
import re
import subprocess
from concurrent.futures import ThreadPoolExecutor
from html.parser import HTMLParser
from pathlib import Path
from typing import NotRequired, TypedDict
from zipfile import ZIP_STORED, ZipFile

CONTENT = Path("apps/app/public/content/kr-algorithms")
BUILD = Path("data/build/kr-algorithms")
LEDGER = Path("data/build/official-clinical-coverage-ledger.json")


class Figures(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.images: list[tuple[str, str]] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag != "img":
            return
        values = dict(attrs)
        src = values.get("src") or ""
        match = re.fullmatch(
            r"data:image/(?:png|jpeg);base64,(.+)", src, re.IGNORECASE | re.DOTALL
        )
        if match:
            alt = (values.get("alt") or "").strip()
            self.images.append(
                (
                    match[1],
                    alt if re.search(r"[А-Яа-яЁё]", alt) and len(alt) <= 200 else "",
                )
            )


class Figure(TypedDict):
    image: str
    sectionId: str
    sourceTitle: str
    caption: NotRequired[str]


class Appendix(TypedDict):
    sourceSha256: str
    figures: list[Figure]


def extract(identity: str) -> tuple[str, Appendix]:
    repaired = Path("data/intermediate/kr-ocr-repaired") / f"{identity}.json"
    path = (
        repaired
        if repaired.is_file()
        else Path("data/raw/official-clinical-documents") / f"{identity}.json"
    )
    source = path.read_bytes()
    figures: list[Figure] = []
    for section in json.loads(source)["obj"]["sections"]:
        if section.get("id") != "doc_b":
            continue
        images = Figures()
        images.feed(section.get("content") or "")
        for index, (encoded, alt) in enumerate(images.images):
            original = base64.b64decode("".join(encoded.split()), validate=True)
            checksum = hashlib.sha256(original).hexdigest()
            file = CONTENT / f"{checksum}.webp"
            if not file.exists():
                result = subprocess.run(
                    ["cwebp", "-quiet", "-lossless", "-m", "2", "-o", "-", "--", "-"],
                    input=original,
                    stdout=subprocess.PIPE,
                    check=True,
                )
                tmp = file.with_suffix(f".{identity}.{index}.tmp")
                tmp.write_bytes(result.stdout)
                tmp.replace(file)
            figure: Figure = {
                "image": file.name,
                "sectionId": "doc_b",
                "sourceTitle": section["title"],
            }
            if alt:
                figure["caption"] = alt
            figures.append(figure)
    return identity, {
        "sourceSha256": hashlib.sha256(source).hexdigest(),
        "figures": figures,
    }


def main() -> None:
    ids = sorted(
        {
            r["officialId"]
            for r in json.loads(LEDGER.read_bytes())["records"]
            if r.get("officialId")
            and r.get("status") != "superseded"
            and r.get("applyStatus") != "replaced"
        }
    )
    CONTENT.mkdir(exist_ok=True, parents=True)
    BUILD.mkdir(exist_ok=True, parents=True)
    with ThreadPoolExecutor(max_workers=4) as pool:
        records = dict(pool.map(extract, ids))
    manifest = BUILD / "manifest.json"
    manifest.write_text(json.dumps(records, ensure_ascii=False))
    assets = sorted({f["image"] for r in records.values() for f in r["figures"]})
    with ZipFile(BUILD / "kr-algorithms.zip", "w", ZIP_STORED) as archive:
        for asset in assets:
            archive.write(CONTENT / asset, f"kr-algorithms/{asset}")
    print(
        len(records),
        "КР,",
        sum(bool(r["figures"]) for r in records.values()),
        "with figures,",
        len(assets),
        "unique images",
    )


if __name__ == "__main__":
    main()
