#!/usr/bin/env python3
"""Deterministic extractor of structured clinical tables, УУР/УДД evidence blocks,
and drug-linked therapy scaffolds from the official Minzdrav КР raw JSONs.

Reads:
  - data/raw/official-clinical-documents/*.json     (official GetClinrec2 JSONs, read-only)
  - data/build/clinical-medication-relations/*.json (deterministic КР -> ESKLP MNN links)
  - data/build/official-clinical-coverage-ledger.json (active vs superseded КР editions)

Writes (gitignored under data/build/kr-schemas/):
  - tables.jsonl     (one JSON record per КР with all parsed HTML tables, classified by kind,
                      off-label '#' and ЖНВЛП '**' markers, linked ESKLP MNNs, MKB-10 codes,
                      adult/child flags, and section provenance)
  - summary.json     (corpus-wide counts & coverage metrics)

Usage:
  uv run --project tools/ingest python scripts/extract-kr-tables.py
"""

from __future__ import annotations

import argparse
import json
import re
from html.parser import HTMLParser
from pathlib import Path
from typing import Any

REPO = Path(__file__).resolve().parent.parent
DEFAULT_KR_DIR = REPO / "data/raw/official-clinical-documents"
DEFAULT_REL_DIR = REPO / "data/build/clinical-medication-relations"
DEFAULT_LEDGER = REPO / "data/build/official-clinical-coverage-ledger.json"
DEFAULT_OUT_DIR = REPO / "data/build/kr-schemas"

UUR_UDD_RE = re.compile(
    r"Уровень\s+убедительности\s+рекомендаций\s*[–—-]\s*([A-CА-С])[^.\n]{0,80}?"
    r"уровень\s+достоверности\s+доказательств\s*[–—-]\s*([1-5])",
    re.IGNORECASE,
)
OFF_LABEL_RE = re.compile(r"#([А-ЯЁA-Z][а-яёА-ЯЁa-zA-Z0-9\-\+\s]{2,45})")
ZHVLP_RE = re.compile(r"([А-ЯЁA-Z][а-яёА-ЯЁa-zA-Z0-9\-]{2,40})\*\*")
DOSING_CELL_RE = re.compile(
    r"\b\d+(?:[.,]\d+)?\s*(?:мг|мкг|г|мл|МЕ|ЕД|%|ч|мин|сут|дн|нед|мес|мг/кг|мг/м²|мл/мин|кап/мин)\b",
    re.IGNORECASE,
)
INFUSION_RE = re.compile(
    r"(?:скорост|инфузи|кап/мин|мл/мин|мл/ч|развед|растворител|NaCl|физраствор|глюкоз)",
    re.IGNORECASE,
)
DRUG_CHOICE_RE = re.compile(
    r"(?:препарат|линия\s+терап|альтернатив|режим|схем|дозиров|способ\s+введен|кратность|длительность|мнн)",
    re.IGNORECASE,
)
SCALE_RE = re.compile(
    r"(?:балл|шкал|индекс|критери|степень\s+тяжест|оценк|стади)",
    re.IGNORECASE,
)
QUALITY_CRITERIA_RE = re.compile(
    r"(?:критери[ийя]\s+качества|оценка\s+выполнения|да\s*/\s*нет)",
    re.IGNORECASE,
)
TITRATION_RE = re.compile(
    r"(?:титрац|начальн\w+\s+доз|целев\w+\s+доз|шаг\s+повышен|поддерживающ\w+\s+доз)",
    re.IGNORECASE,
)


class _TableParser(HTMLParser):
    """Lightweight stdlib HTML table parser preserving header/body rows and cell text."""

    def __init__(self) -> None:
        super().__init__()
        self.tables: list[dict[str, Any]] = []
        self._in_table = 0
        self._in_thead = False
        self._in_cell = False
        self._cell_is_header = False
        self._cell_buf: list[str] = []
        self._current_row: list[str] = []
        self._row_is_header = False
        self._cur_headers: list[list[str]] = []
        self._cur_rows: list[list[str]] = []
        self._preceding_text: list[str] = []
        self._table_caption: str = ""

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        t = tag.lower()
        if t == "table":
            self._in_table += 1
            if self._in_table == 1:
                raw_prev = " ".join(" ".join(self._preceding_text).split())
                self._table_caption = raw_prev[-220:] if raw_prev else ""
                self._cur_headers = []
                self._cur_rows = []
        elif self._in_table == 1:
            if t == "thead":
                self._in_thead = True
            elif t == "tr":
                self._current_row = []
                self._row_is_header = self._in_thead
            elif t in ("th", "td"):
                self._in_cell = True
                self._cell_is_header = t == "th" or self._in_thead
                self._cell_buf = []
            elif t in ("br", "p", "li") and self._in_cell and self._cell_buf:
                self._cell_buf.append("\n")

    def handle_endtag(self, tag: str) -> None:
        t = tag.lower()
        if t == "table" and self._in_table > 0:
            if self._in_table == 1 and (self._cur_headers or self._cur_rows):
                self.tables.append(
                    {
                        "caption_hint": self._table_caption,
                        "headers": self._cur_headers,
                        "rows": self._cur_rows,
                    }
                )
                self._preceding_text = []
            self._in_table -= 1
        elif self._in_table == 1:
            if t == "thead":
                self._in_thead = False
            elif t in ("th", "td") and self._in_cell:
                cell = re.sub(
                    r"[ \t]+", " ", "".join(self._cell_buf).replace("\xa0", " ")
                )
                cell = re.sub(r"\n{2,}", "\n", cell).strip()
                self._current_row.append(cell)
                if self._cell_is_header:
                    self._row_is_header = True
                self._in_cell = False
                self._cell_buf = []
            elif t == "tr" and self._current_row:
                if any(c for c in self._current_row):
                    if self._row_is_header and not self._cur_rows:
                        self._cur_headers.append(self._current_row)
                    else:
                        self._cur_rows.append(self._current_row)
                self._current_row = []

    def handle_data(self, data: str) -> None:
        if self._in_table == 1 and self._in_cell:
            self._cell_buf.append(data)
        elif self._in_table == 0:
            stripped = data.strip()
            if stripped:
                self._preceding_text.append(stripped)
                if len(self._preceding_text) > 12:
                    self._preceding_text = self._preceding_text[-12:]


def classify_table(
    section_id: str,
    caption: str,
    headers: list[list[str]],
    rows: list[list[str]],
    known_inns_lower: set[str],
) -> tuple[str, list[str], list[str], list[str]]:
    """Classify a parsed КР HTML table and detect linked INNs, off-label, and ЖНВЛП markers."""
    header_text = " ".join(" ".join(r) for r in headers)
    body_text = " ".join(" ".join(r) for r in rows)
    full_text = f"{caption} {header_text} {body_text}"
    full_lower = full_text.lower()

    matched_inns = sorted(
        inn for inn in known_inns_lower if len(inn) >= 4 and inn in full_lower
    )
    off_label = sorted(
        {m.group(1).strip().rstrip(".,;*") for m in OFF_LABEL_RE.finditer(full_text)}
    )
    zhvlp = sorted({m.group(1).strip() for m in ZHVLP_RE.finditer(full_text)})

    has_dosing = bool(DOSING_CELL_RE.search(body_text))
    has_infusion = bool(INFUSION_RE.search(full_text))
    has_titration = bool(TITRATION_RE.search(f"{caption} {header_text}"))
    has_drug_headers = bool(DRUG_CHOICE_RE.search(f"{caption} {header_text}"))
    has_scale = bool(SCALE_RE.search(f"{caption} {header_text}"))
    is_quality = bool(QUALITY_CRITERIA_RE.search(f"{caption} {header_text}"))

    if is_quality:
        kind = "quality_criteria"
    elif section_id in ("doc_a1", "doc_a2"):
        kind = "methodology"
    elif has_infusion and has_dosing:
        kind = "infusion_protocol"
    elif has_titration and has_dosing:
        kind = "therapy_titration"
    elif (matched_inns or has_drug_headers) and has_dosing:
        kind = "therapy_dosing"
    elif matched_inns or (section_id.startswith("doc_3") and has_drug_headers):
        kind = "therapy_choice"
    elif section_id.startswith("doc_g") or has_scale:
        kind = "clinical_scale"
    elif section_id.startswith("doc_diag"):
        kind = "diagnostic"
    elif section_id.startswith("doc_b"):
        kind = "algorithm"
    else:
        kind = "reference"

    return kind, matched_inns, off_label, zhvlp


def load_active_kr_ids(ledger_path: Path) -> set[str]:
    if not ledger_path.is_file():
        return set()
    raw = json.loads(ledger_path.read_text(encoding="utf-8"))
    records = raw.get("records") or raw.get("documents") or []
    active: set[str] = set()
    for r in records:
        if r.get("status") in (None, "active", "current"):
            oid = r.get("officialId") or r.get("officialClinicalId") or r.get("id")
            if oid:
                active.add(str(oid).removeprefix("kr.rf."))
    return active


def load_kr_medication_relations(rel_dir: Path) -> dict[str, list[dict[str, str]]]:
    """Map officialClinicalId (e.g. '1000_1') -> list of linked ESKLP MNN records."""
    by_kr: dict[str, list[dict[str, str]]] = {}
    if not rel_dir.is_dir():
        return by_kr
    for path in sorted(rel_dir.glob("*.json")):
        raw = json.loads(path.read_text(encoding="utf-8"))
        kr_id = ""
        meds: list[dict[str, str]] = []
        for ent in raw.get("entities") or []:
            etype = ent.get("entityType")
            ext = ent.get("externalIds") or {}
            if etype == "condition" and ext.get("officialClinicalId"):
                kr_id = str(ext["officialClinicalId"])
            elif etype == "medication":
                med = ent.get("medication") or {}
                inn = str(med.get("inn") or ent.get("canonicalName") or "").strip()
                esklp_id = str(ext.get("esklpMnnDocumentId") or "")
                if inn:
                    meds.append({"inn": inn, "esklp_mnn_id": esklp_id})
        if kr_id:
            by_kr[kr_id] = meds
    return by_kr


def extract_kr_record(
    kr_path: Path, rel_by_kr: dict[str, list[dict[str, str]]]
) -> dict[str, Any]:
    raw = json.loads(kr_path.read_text(encoding="utf-8"))
    kr_id = str(raw.get("id") or kr_path.stem)
    linked_meds = rel_by_kr.get(kr_id, [])
    known_inns_lower = {m["inn"].lower() for m in linked_meds}

    sections = (raw.get("obj") or {}).get("sections") or []
    parsed_tables: list[dict[str, Any]] = []
    uur_counts: dict[str, int] = {}

    for sec in sections:
        sec_id = str(sec.get("id") or "")
        # Skip doc_whole (it duplicates all sections concatenated)
        if sec_id == "doc_whole":
            continue
        sec_title = str(sec.get("title") or "").strip()
        content = str(sec.get("content") or "")
        if not content:
            continue
        for m in UUR_UDD_RE.finditer(content):
            grade = f"{m.group(1).upper()}{m.group(2)}"
            uur_counts[grade] = uur_counts.get(grade, 0) + 1
        if "<table" not in content.lower():
            continue
        parser = _TableParser()
        parser.feed(content)
        for idx, tbl in enumerate(parser.tables):
            # Promote first body row to header if thead was omitted
            headers = tbl["headers"]
            rows = tbl["rows"]
            if not headers and len(rows) >= 2:
                headers = [rows[0]]
                rows = rows[1:]
            if not rows:
                continue
            kind, matched_inns, off_label, zhvlp = classify_table(
                sec_id, tbl["caption_hint"], headers, rows, known_inns_lower
            )
            parsed_tables.append(
                {
                    "table_id": f"kr.rf.{kr_id}:{sec_id}:t{idx + 1}",
                    "section_id": sec_id,
                    "section_title": sec_title,
                    "caption_hint": tbl["caption_hint"],
                    "kind": kind,
                    "headers": headers,
                    "rows": rows,
                    "row_count": len(rows),
                    "col_count": max((len(r) for r in headers + rows), default=0),
                    "linked_inns": matched_inns,
                    "off_label_markers": off_label,
                    "zhvlp_markers": zhvlp,
                }
            )

    mkb_raw = raw.get("mkb") or []
    mkb_items = (
        [mkb_raw]
        if isinstance(mkb_raw, str)
        else list(mkb_raw)
        if isinstance(mkb_raw, list)
        else []
    )
    mkb_codes: list[str] = []
    for item in mkb_items:
        for part in re.split(r"[,/;]+", str(item)):
            code = part.strip()
            if code and code not in mkb_codes:
                mkb_codes.append(code)

    return {
        "schema_version": 1,
        "kr_id": kr_id,
        "document_id": f"kr.rf.{kr_id}",
        "title": str(raw.get("name") or "").strip(),
        "mkb": mkb_codes,
        "adult": bool(raw.get("adult")),
        "child": bool(raw.get("child")),
        "publish_date": raw.get("publish_date"),
        "schemes": raw.get("schemes") or [],
        "linked_medications": linked_meds,
        "uur_udd_counts": uur_counts,
        "table_count": len(parsed_tables),
        "tables": parsed_tables,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--kr-dir", type=Path, default=DEFAULT_KR_DIR)
    parser.add_argument("--rel-dir", type=Path, default=DEFAULT_REL_DIR)
    parser.add_argument("--ledger", type=Path, default=DEFAULT_LEDGER)
    parser.add_argument("--out-dir", type=Path, default=DEFAULT_OUT_DIR)
    parser.add_argument(
        "--all-editions",
        action="store_true",
        help="Include superseded КР editions (default: active catalog editions + linked ones)",
    )
    args = parser.parse_args()

    rel_by_kr = load_kr_medication_relations(args.rel_dir)
    active_ids = load_active_kr_ids(args.ledger) | set(rel_by_kr.keys())

    args.out_dir.mkdir(parents=True, exist_ok=True)
    out_jsonl = args.out_dir / "tables.jsonl"
    out_summary = args.out_dir / "summary.json"

    kr_files = sorted(args.kr_dir.glob("*.json"))
    kind_counts: dict[str, int] = {}
    total_krs = 0
    krs_with_tables = 0
    total_tables = 0
    therapy_tables = 0
    krs_with_med_links = 0

    with out_jsonl.open("w", encoding="utf-8") as fh:
        for kr_path in kr_files:
            kr_id = kr_path.stem
            if not args.all_editions and active_ids and kr_id not in active_ids:
                continue
            rec = extract_kr_record(kr_path, rel_by_kr)
            fh.write(json.dumps(rec, ensure_ascii=False) + "\n")
            total_krs += 1
            if rec["linked_medications"]:
                krs_with_med_links += 1
            if rec["table_count"] > 0:
                krs_with_tables += 1
            for tbl in rec["tables"]:
                total_tables += 1
                k = tbl["kind"]
                kind_counts[k] = kind_counts.get(k, 0) + 1
                if k in (
                    "infusion_protocol",
                    "therapy_titration",
                    "therapy_dosing",
                    "therapy_choice",
                ):
                    therapy_tables += 1

    summary = {
        "schema_version": 1,
        "kr_count": total_krs,
        "krs_with_tables": krs_with_tables,
        "krs_with_med_links": krs_with_med_links,
        "total_tables": total_tables,
        "therapy_tables": therapy_tables,
        "tables_by_kind": dict(sorted(kind_counts.items(), key=lambda kv: -kv[1])),
    }
    out_summary.write_text(
        json.dumps(summary, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    print(json.dumps(summary, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
