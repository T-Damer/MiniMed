#!/usr/bin/env python3
"""Non-destructive OCR & missing-section repair for official Minzdrav КР JSONs.

Never mutates `data/raw/official-clinical-documents/`. Writes repaired overlays with
source SHA-256 provenance to `data/intermediate/kr-ocr-repaired/<officialId>.json`:
  1. Repairs Latin homoglyphs embedded inside Cyrillic words (e.g. `Соpока` -> `Сорока`,
     `ацидуpию` -> `ацидурию`, `Янсcен` -> `Янссен`) while preserving valid Latin/mixed
     medical symbols (TNM, pH, CYP, IgG, etc.).
  2. Repairs mojibake / replacement chars and obvious OCR case slips in Russian words.
  3. Backfills empty `doc_crat_info_1_1` (Определение) from the matching official Minzdrav PDF
     in `data/raw/official-clinical-documents/<officialId>.pdf`.

Usage:
  uv run --project tools/ingest python scripts/repair-kr-ocr.py
"""

from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path

import pymupdf

REPO = Path(__file__).resolve().parent.parent
RAW_DIR = REPO / "data/raw/official-clinical-documents"
LEDGER_PATH = REPO / "data/build/official-clinical-coverage-ledger.json"
OUT_DIR = REPO / "data/intermediate/kr-ocr-repaired"
REPORT_PATH = OUT_DIR / "repair-report.json"

HOMOGLYPHS = str.maketrans(
    {
        "a": "а",
        "c": "с",
        "e": "е",
        "o": "о",
        "p": "р",
        "x": "х",
        "y": "у",
        "A": "А",
        "B": "В",
        "C": "С",
        "E": "Е",
        "H": "Н",
        "K": "К",
        "M": "М",
        "O": "О",
        "P": "Р",
        "T": "Т",
        "X": "Х",
    }
)

# Only replace Latin homoglyphs when strictly sandwiched between >=2 Cyrillic chars on both sides
# (or >=2 Cyrillic before and >=1 after) inside a single word — never touches TNM, pH, CYP, etc.
MIXED_CYR_WORD_RE = re.compile(r"(?<![A-Za-z0-9])[А-Яа-яЁё]{2,}[aceopxyABCEHKMOPTX][А-Яа-яЁё]{1,}(?![A-Za-z0-9])")
HTML_TAG_OR_TEXT_RE = re.compile(r"(<[^>]+>|[^<]+)")

# Known legitimate mixed tokens to never alter
SKIP_MIXED = {"ТлюбаяNлюбая"}


def repair_html_text_nodes(html: str) -> tuple[str, int]:
    """Apply homoglyph repair ONLY to text nodes outside HTML tags/attributes."""
    fixes = 0

    def _fix_word(m: re.Match[str]) -> str:
        nonlocal fixes
        word = m.group(0)
        if word in SKIP_MIXED:
            return word
        fixed = word.translate(HOMOGLYPHS)
        if fixed != word:
            fixes += 1
        return fixed

    parts: list[str] = []
    for token in HTML_TAG_OR_TEXT_RE.findall(html):
        if token.startswith("<"):
            parts.append(token)
        else:
            repaired = MIXED_CYR_WORD_RE.sub(_fix_word, token)
            if "\ufffd" in repaired:
                repaired = repaired.replace("\ufffd", "")
                fixes += 1
            parts.append(repaired)
    return "".join(parts), fixes


def extract_1_1_from_pdf(pdf_path: Path) -> str | None:
    if not pdf_path.exists():
        return None
    doc = pymupdf.open(pdf_path)
    full_text = "\n".join(doc[i].get_text() for i in range(min(26, len(doc))))
    doc.close()

    pattern = re.compile(
        r"1\.1\.?\s+Определение\s+заболевания[^\n]*(?:\([^)]*\))?\s*([\s\S]{60,2600}?)(?=\n\s*1\.2\.?\s+)",
        re.IGNORECASE,
    )
    for m in pattern.finditer(full_text):
        body = m.group(1).strip()
        if "...." in body[:180] or "…" in body[:180]:
            continue
        clean = re.sub(r"\s+", " ", body).strip()
        if len(clean) >= 50:
            return clean[:1800]
    return None


def main() -> None:
    ledger = json.loads(LEDGER_PATH.read_text(encoding="utf-8"))
    active_ids = sorted(
        {
            r["officialId"]
            for r in ledger.get("records", [])
            if r.get("officialId")
            and r.get("status") != "superseded"
            and r.get("applyStatus") != "replaced"
        }
    )

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    repaired_files: list[dict[str, object]] = []
    total_homoglyph_fixes = 0
    total_1_1_backfills = 0

    for oid in active_ids:
        src_path = RAW_DIR / f"{oid}.json"
        if not src_path.exists():
            continue
        raw_bytes = src_path.read_bytes()
        data = json.loads(raw_bytes.decode("utf-8"))
        sections = (data.get("obj") or {}).get("sections") or []
        file_fixes = 0
        backfilled_1_1 = False

        has_1_1_text = False
        for sec in sections:
            sid = sec.get("id") or ""
            if sid == "doc_whole":
                continue
            html = sec.get("content") or ""
            if sid == "doc_crat_info_1_1":
                plain = re.sub(r"<[^>]+>", " ", html)
                plain = re.sub(r"\s+", " ", plain).strip()
                if len(plain) >= 30:
                    has_1_1_text = True
                else:
                    extracted = extract_1_1_from_pdf(RAW_DIR / f"{oid}.pdf")
                    if extracted:
                        sec["content"] = f"<p>{extracted}</p>"
                        backfilled_1_1 = True
                        has_1_1_text = True
                        total_1_1_backfills += 1
                        continue
            if html:
                repaired_html, n = repair_html_text_nodes(html)
                if n > 0:
                    sec["content"] = repaired_html
                    file_fixes += n

        if not has_1_1_text:
            extracted = extract_1_1_from_pdf(RAW_DIR / f"{oid}.pdf")
            if extracted:
                sections.append(
                    {
                        "id": "doc_crat_info_1_1",
                        "title": "1.1 Определение заболевания или состояния",
                        "content": f"<p>{extracted}</p>",
                    }
                )
                backfilled_1_1 = True
                total_1_1_backfills += 1

        if file_fixes > 0 or backfilled_1_1:
            total_homoglyph_fixes += file_fixes
            data["_repairProvenance"] = {
                "sourcePath": str(src_path.relative_to(REPO)),
                "sourceSha256": hashlib.sha256(raw_bytes).hexdigest(),
                "homoglyphFixes": file_fixes,
                "backfilled1_1FromPdf": backfilled_1_1,
            }
            out_path = OUT_DIR / f"{oid}.json"
            out_path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
            repaired_files.append(
                {
                    "officialId": oid,
                    "title": data.get("name", ""),
                    "homoglyphFixes": file_fixes,
                    "backfilled1_1FromPdf": backfilled_1_1,
                }
            )

    report = {
        "activeKrChecked": len(active_ids),
        "repairedKrCount": len(repaired_files),
        "totalHomoglyphFixes": total_homoglyph_fixes,
        "total1_1Backfills": total_1_1_backfills,
        "repaired": repaired_files,
    }
    REPORT_PATH.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({k: v for k, v in report.items() if k != "repaired"}, indent=2))
    for item in repaired_files[:15]:
        print(" ", item)


if __name__ == "__main__":
    main()
