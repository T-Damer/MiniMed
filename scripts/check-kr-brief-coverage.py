"""Release gate for evidence-bound active КР briefings; emits counts and identifiers only."""

from __future__ import annotations

import base64
import gzip
import hashlib
import json
import re
import subprocess
import sys
import unicodedata
from pathlib import Path
from typing import Any

LEDGER = Path("data/build/official-clinical-coverage-ledger.json")
RAW = Path("data/raw/official-clinical-documents")
REPAIRED = Path("data/intermediate/kr-ocr-repaired")
PACK = Path("apps/app/public/content/kr-briefings.json.gz")
PER_DOCUMENT = Path("apps/app/public/content/kr-briefings")

# Keep these mappings aligned with SCHEME_STAGES in compile-kr-briefings.ts.
STAGES: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("definition", re.compile(r"^doc_crat_info_1_1$")),
    ("etiology", re.compile(r"^doc_crat_info_1_2$")),
    ("classification", re.compile(r"^doc_crat_info_1_5$")),
    ("epidemiology", re.compile(r"^doc_crat_info_1_3$")),
    ("diagnostics", re.compile(r"^doc_diag_2(?:_\d+)?$")),
    ("treatment", re.compile(r"^doc_3(?:_\d+)*$")),
    ("rehabilitation", re.compile(r"^doc_[45]$")),
    ("timing", re.compile(r"^doc_[3456]$")),
)


def strip_html(value: str) -> str:
    """Mirror compiler stripHtml, including soft-hyphen and line-wrap repair."""
    value = re.sub(r"<img\b[^>]*>", " ", value, flags=re.IGNORECASE)
    value = re.sub(r"<(style|script)\b[\s\S]*?</\1>", " ", value, flags=re.IGNORECASE)
    value = re.sub(
        r"<(?:br|/p|/div|/li|/tr|/h[1-6])[^>]*>", "\n", value, flags=re.IGNORECASE
    )
    value = re.sub(r"<[^>]+>", " ", value)
    entities = {
        "nbsp": " ",
        "laquo": "«",
        "raquo": "»",
        "ndash": "–",
        "mdash": "—",
        "quot": '"',
        "amp": "&",
        "lt": "<",
        "gt": ">",
    }
    value = re.sub(
        r"&(#\d+|[a-z]+);",
        lambda m: (
            chr(int(m[1][1:]))
            if m[1].startswith("#")
            else entities.get(m[1].lower(), m[0])
        ),
        value,
        flags=re.IGNORECASE,
    )
    value = value.replace("\u00ad", "")
    value = re.sub(r"([а-яёa-z])-\s+([а-яёa-z])", r"\1\2", value, flags=re.IGNORECASE)
    value = re.sub(r"[ \t\r]+", " ", value)
    value = re.sub(r"\n[ \t]+", "\n", value)
    value = re.sub(r"\n{3,}", "\n\n", value)
    return value.strip()


def normalize_quote(value: str) -> str:
    return re.sub(r"\s+", " ", unicodedata.normalize("NFKC", value)).strip()


def active_ids() -> list[str]:
    ledger = json.loads(LEDGER.read_text(encoding="utf-8"))
    ids = {
        str(row["officialId"])
        for row in ledger.get("records", [])
        if row.get("officialId")
        and row.get("status") != "superseded"
        and row.get("applyStatus") != "replaced"
    }
    if not ids:
        raise ValueError("coverage ledger contains no current КР IDs")
    return sorted(ids)


def source_for(official_id: str) -> tuple[Path, bytes, dict[str, Any]] | None:
    repaired = REPAIRED / f"{official_id}.json"
    path = repaired if repaired.exists() else RAW / f"{official_id}.json"
    if not path.exists():
        return None
    payload = path.read_bytes()
    return path, payload, json.loads(payload)


def section_map(source: dict[str, Any]) -> dict[str, tuple[str, str]]:
    obj = source.get("obj")
    sections = obj.get("sections", []) if isinstance(obj, dict) else []
    return {
        str(section["id"]): (
            str(section.get("title", "")),
            str(section.get("content", "")),
        )
        for section in sections
        if isinstance(section, dict) and section.get("id")
    }


def stage_for(section_id: str) -> set[str]:
    if section_id == "doc_terms":
        return {"definition"}
    if section_id == "doc_1":
        return {"definition", "etiology", "classification", "epidemiology"}
    return {stage for stage, pattern in STAGES if pattern.fullmatch(section_id)}


def validate_map_caption(
    item: dict[str, Any], quote: str, identity: str, errors: list[str]
) -> bool:
    caption = item.get("mapCaption")
    condition = item.get("mapCondition")
    additional = item.get("mapAdditionalCondition")
    if additional and (not condition or additional not in quote):
        errors.append(f"invalid additional condition for {identity}")
    if not caption:
        if condition:
            errors.append(f"branch condition without caption for {identity}")
        return False
    if (
        not isinstance(caption, str)
        or not caption.strip()
        or re.search(r"…|\.{3}", caption)
    ):
        errors.append(f"invalid map caption for {identity}")
    if (
        condition
        and normalize_quote(condition).casefold()
        not in normalize_quote(quote).casefold()
    ):
        errors.append(f"branch condition absent from source quotation for {identity}")
    return True


def main() -> int:
    errors: list[str] = []
    if not LEDGER.exists() or not PACK.exists() or not PER_DOCUMENT.is_dir():
        print(
            "coverage gate: required ledger or published briefing artifacts are absent",
            file=sys.stderr,
        )
        return 2
    ids = active_ids()
    pack = json.loads(gzip.decompress(PACK.read_bytes()))
    briefings = pack.get("briefings") if isinstance(pack, dict) else None
    if not isinstance(briefings, list):
        print("coverage gate: malformed compressed briefing pack", file=sys.stderr)
        return 2
    by_id: dict[str, list[dict[str, Any]]] = {}
    for item in briefings:
        if isinstance(item, dict) and isinstance(item.get("officialId"), str):
            by_id.setdefault(item["officialId"], []).append(item)
    missing = [identity for identity in ids if len(by_id.get(identity, [])) == 0]
    duplicate = [identity for identity in ids if len(by_id.get(identity, [])) > 1]
    if set(by_id) != set(ids) or len(briefings) != len(ids):
        errors.append("aggregate identities differ from the current registry")
    if missing:
        errors.append(
            f"pack missing {len(missing)} current IDs: {', '.join(missing[:12])}"
        )
    if duplicate:
        errors.append(
            f"pack duplicates {len(duplicate)} current IDs: {', '.join(duplicate[:12])}"
        )

    caption_count = 0
    conditional_editions = 0
    point_count = 0
    pointless = 0
    missing_points: list[tuple[str, str, str]] = []
    invalid_quotes = 0
    digest_mismatches = 0
    missing_source = 0
    missing_files = 0
    stage_absent: dict[str, int] = {stage: 0 for stage, _ in STAGES}
    stage_without_points: dict[str, int] = {stage: 0 for stage, _ in STAGES}

    for identity in ids:
        candidates = by_id.get(identity, [])
        file_path = PER_DOCUMENT / f"{identity}.json"
        if not file_path.exists():
            missing_files += 1
        else:
            try:
                single = json.loads(file_path.read_text(encoding="utf-8"))
                if len(candidates) == 1 and single != candidates[0]:
                    errors.append(
                        f"per-document artifact differs from pack for {identity}"
                    )
            except (OSError, json.JSONDecodeError):
                errors.append(f"invalid per-document artifact for {identity}")
        source_entry = source_for(identity)
        if source_entry is None:
            missing_source += 1
            errors.append(f"source JSON absent for {identity}")
            continue
        _, source_bytes, source = source_entry
        source_sections = section_map(source)
        brief = candidates[0] if len(candidates) == 1 else None
        if "--require-selection" in sys.argv and brief is not None:
            files = (
                Path("data/intermediate") / folder / f"{identity}.json"
                for folder in ("kr-brief-drafts", "kr-brief-selections")
            )
            draft = next(
                (json.loads(file.read_bytes()) for file in files if file.is_file()), {}
            )
            published = {
                (section["stage"], section["sectionId"], p["text"], p["quote"])
                for section in brief.get("schemeSections", [])
                for p in section.get("points", [])
            }
            chosen = {
                (p["stage"], p["sectionId"], p["text"], p["quote"])
                for p in draft.get("stages", [])
                if p["stage"] != "classification"
                or (
                    Path("data/intermediate/kr-brief-drafts") / f"{identity}.json"
                ).exists()
            }
            if not chosen.intersection(published):
                errors.append(f"no selected evidence published for {identity}")
            for stage, section_id, text, quote in sorted(chosen - published):
                section = source_sections.get(section_id)
                if (
                    not section
                    or not normalize_quote(quote)
                    or normalize_quote(quote)
                    not in normalize_quote(strip_html(section[1]))
                ):
                    errors.append(f"ungrounded selected quote for {identity}")
                else:
                    missing_points.append((identity, text, quote))
        if brief is not None:
            appendix = source_sections.get("doc_b", ("", ""))[1]
            embedded = re.findall(
                r'<img\b[^>]*?\bsrc=["\']data:image/(?:png|jpeg);base64,([^"\']+)["\']',
                appendix,
                re.IGNORECASE,
            )
            expected_images = [
                hashlib.sha256(base64.b64decode(encoded)).hexdigest() + ".webp"
                for encoded in embedded
            ]
            if [f["image"] for f in brief.get("algorithms", [])] != expected_images:
                errors.append(f"appendix images differ from source for {identity}")
            for image in set(expected_images):
                with (PER_DOCUMENT.parent / "kr-algorithms" / image).open("rb") as webp:
                    header = webp.read(12)
                if header[:4] != b"RIFF" or header[8:12] != b"WEBP":
                    errors.append(f"invalid WebP for {identity}")
            classes = [
                p["text"]
                for section in brief["schemeSections"]
                if section["stage"] == "classification"
                for p in section.get("points", [])
            ]
            if brief["courseVariants"] != classes:
                errors.append(
                    f"classification tile differs from sourced scheme for {identity}"
                )
            digest = hashlib.sha256(source_bytes).hexdigest()
            if brief.get("sourceSha256") != digest:
                digest_mismatches += 1
                errors.append(f"source digest mismatch for {identity}")
        available_stages = {
            stage for section_id in source_sections for stage in stage_for(section_id)
        }
        brief_points: list[tuple[str, str, dict[str, Any]]] = []
        scheme_sections = brief.get("schemeSections", []) if brief else []
        if isinstance(scheme_sections, list):
            for scheme_section in scheme_sections:
                if not isinstance(scheme_section, dict):
                    continue
                stage = scheme_section.get("stage")
                section_id = scheme_section.get("sectionId")
                points = scheme_section.get("points", [])
                if not isinstance(points, list):
                    continue
                for point in points:
                    if isinstance(point, dict):
                        brief_points.append(
                            (str(stage or ""), str(section_id or ""), point)
                        )
        normalized_sections: dict[str, str] = {}
        valid_by_stage: set[str] = set()
        captions_in_edition = 0
        contains_conditions = False
        for stage, section_id, point in brief_points:
            text = point.get("text")
            quote = point.get("quote")
            if (
                not isinstance(text, str)
                or not text.strip()
                or not isinstance(quote, str)
                or not quote.strip()
            ):
                invalid_quotes += 1
                errors.append(f"empty evidence point for {identity}")
                continue
            source_section = source_sections.get(section_id)
            if stage not in stage_for(section_id) or source_section is None:
                invalid_quotes += 1
                errors.append(
                    f"point section/stage not present in source for {identity}"
                )
                continue
            if section_id not in normalized_sections:
                normalized_sections[section_id] = normalize_quote(
                    strip_html(source_section[1])
                )
            normalized_source = normalized_sections[section_id]
            normalized_quote = normalize_quote(quote)
            if not normalized_quote or normalized_quote not in normalized_source:
                invalid_quotes += 1
                errors.append(f"point quote not found in source section for {identity}")
                continue
            if validate_map_caption(point, quote, identity, errors):
                captions_in_edition += 1
                contains_conditions |= bool(point.get("mapCondition"))
            elif stage in {
                "classification",
                "diagnostics",
                "treatment",
                "timing",
                "rehabilitation",
            }:
                errors.append(f"missing {stage} point caption for {identity}")
            point_count += 1
            valid_by_stage.add(stage)
        for line in (brief or {}).get("treatmentLines", []):
            quote = line.get("mapQuote") or ""
            if validate_map_caption(line, quote, identity, errors):
                section_id = line.get("sectionId")
                if (
                    section_id not in normalized_sections
                    and section_id in source_sections
                ):
                    normalized_sections[section_id] = normalize_quote(
                        strip_html(source_sections[section_id][1])
                    )
                if not quote or normalize_quote(quote) not in normalized_sections.get(
                    section_id, ""
                ):
                    errors.append(
                        f"treatment map quotation absent from section for {identity}"
                    )
                captions_in_edition += 1
                contains_conditions |= bool(line.get("mapCondition"))
        if not captions_in_edition:
            errors.append(f"clinical pathway without captions for {identity}")
        caption_count += captions_in_edition
        conditional_editions += contains_conditions
        if not valid_by_stage:
            pointless += 1
        for stage, _ in STAGES:
            if stage not in available_stages:
                stage_absent[stage] += 1
            elif stage not in valid_by_stage:
                stage_without_points[stage] += 1

    # A selection may be omitted only when its original quote is grounded above
    # and the same completeness check used in the compiler rejects it.
    rejected_count = 0
    if missing_points:
        result = subprocess.run(
            ["bun", "--no-env-file", "scripts/check-kr-draft-fragments.ts"],
            input=json.dumps([{"text": t, "quote": q} for _, t, q in missing_points]),
            text=True,
            stdout=subprocess.PIPE,
            check=True,
        )
        rejected = json.loads(result.stdout)
        if not isinstance(rejected, list) or len(rejected) != len(missing_points):
            raise ValueError("Invalid draft completeness result")
        for (identity, _, _), excluded in zip(missing_points, rejected):
            if excluded is True:
                rejected_count += 1
            else:
                errors.append(f"missing complete selected evidence for {identity}")
    if missing_files:
        errors.append(f"per-document files missing: {missing_files}")
    if missing_source:
        errors.append(f"source files missing: {missing_source}")
    if pointless:
        errors.append(f"briefings without any valid evidence-bound points: {pointless}")
    if invalid_quotes:
        errors.append(f"invalid or ungrounded evidence points: {invalid_quotes}")
    if digest_mismatches:
        errors.append(f"source digest mismatches: {digest_mismatches}")
    print(
        json.dumps(
            {
                "currentIds": len(ids),
                "packBriefings": len(briefings),
                "perDocumentFilesMissing": missing_files,
                "sourceFilesMissing": missing_source,
                "briefingsWithoutEvidencePoints": pointless,
                "validatedEvidencePoints": point_count,
                "captionedRecords": caption_count,
                "editionsWithExplicitConditions": conditional_editions,
                "incompleteSelectionsExcluded": rejected_count,
                "invalidEvidencePoints": invalid_quotes,
                "sourceDigestMismatches": digest_mismatches,
                "sourceStagesAbsent": stage_absent,
                "sourceStagesPresentButWithoutPoints": stage_without_points,
                "errors": len(errors),
            },
            ensure_ascii=False,
            indent=2,
        )
    )
    for error in errors:
        print(f"ERROR: {error}", file=sys.stderr)
    return 1 if errors else 0


if __name__ == "__main__":
    raise SystemExit(main())
