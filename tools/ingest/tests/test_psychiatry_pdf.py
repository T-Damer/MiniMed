from __future__ import annotations

import hashlib
import json
import sqlite3
from pathlib import Path

import pytest

from localmed_ingest.definition_name_completions import apply_name_completions
from localmed_ingest.definition_reference_compact_pack import build_compact_definition_reference
from localmed_ingest.definition_reference_pack import digest, encoded, obj, seq
from localmed_ingest.definition_supplied_inputs import register_supplied_inputs
from localmed_ingest.psychiatry_pdf import PDF, PROFILE, excerpt, prepare
from test_definition_name_completions import TARGET, base, completion
from test_definition_name_inventory import inventory
from test_definition_reference_pack import fixture


def test_reviewed_spans_are_distinct_and_bound_to_inventory() -> None:
    rows = [obj(item) for item in seq(json.loads(PROFILE.read_bytes()), 110)]
    assert len({row["ordinal"] for row in rows}) == len(rows) == 52
    assert len({row["target"] for row in rows if "target" in row}) == 20
    occupied: set[tuple[int, int, int]] = set()
    for row in rows:
        page, column, start, end = (row[k] for k in ("page", "column", "first", "last"))
        assert isinstance(page, int) and page in (1, 2, 3)
        assert isinstance(column, int) and column in (1, 2)
        assert isinstance(start, int) and isinstance(end, int) and 0 < start <= end
        for line in range(start, end + 1):
            key = (page, column, line)
            assert key not in occupied
            occupied.add(key)


def test_rejects_wrong_edition_and_shifted_spans(tmp_path: Path) -> None:
    path = tmp_path / PDF
    path.parent.mkdir(parents=True)
    path.write_bytes(b"%PDF-1.4 wrong edition")
    with pytest.raises(ValueError, match="edition"):
        prepare(tmp_path)
    lines = ["previous", "multi-", "column    text", "next"]
    checksum = digest("multi-column text")
    assert excerpt(lines, 2, 3, checksum) == "multi-column text"
    with pytest.raises(ValueError, match="differs"):
        excerpt(lines, 2, 4, checksum)
    with pytest.raises(ValueError, match="span"):
        excerpt(lines, 2, 5, checksum)


def test_completion_cannot_use_a_proof_from_another_pdf() -> None:
    payload = completion()
    catalog = obj(payload["catalog"])
    obj(seq(catalog["sources"], 1)[0]).update(
        sourceType="owner-pdf", baseUrl="", fileName="a.pdf", sourceSha256="c" * 64
    )
    obj(seq(catalog["blocks"], 1)[0])["path"] = ""
    with pytest.raises(ValueError, match="different PDF"):
        apply_name_completions(base(), payload, "a" * 64)


def test_local_pdf_fills_existing_name_with_alias_and_no_duplicate(tmp_path: Path) -> None:
    original = tmp_path / "original.pdf"
    original.write_bytes(b"%PDF-1.4 synthetic receipt")
    checksum = hashlib.sha256(original.read_bytes()).hexdigest()
    names = tmp_path / "names.json"
    names.write_text(encoded(inventory()))
    payload = completion()
    catalog = obj(payload["catalog"])
    catalog["completionTargets"] = payload["targets"]
    obj(seq(payload["targets"], 1)[0])["discoveryReceipt"] = digest(names.read_text())
    obj(seq(catalog["sources"], 1)[0]).update(
        sourceType="owner-pdf", baseUrl="", fileName=original.name, sourceSha256=checksum
    )
    block = obj(seq(catalog["blocks"], 1)[0])
    block["path"] = ""
    obj(block["sourceVerification"])["responseSha256"] = checksum
    obj(seq(catalog["terms"], 1)[0])["aliases"] = ["Новое имя"]
    (tmp_path / "fill.json").write_text(encoded(catalog))
    manifest = Path("manifest.json")
    register_supplied_inputs(tmp_path, manifest, (Path("fill.json"),), (Path(original.name),))
    source = tmp_path / "base.json"
    ordinary = fixture()
    for term in seq(ordinary["terms"], 10):
        obj(term)["title"] = "Другое понятие"
    source.write_text(encoded(ordinary))
    output = tmp_path / "out.db"

    def build(state: str) -> dict[str, object]:
        return build_compact_definition_reference(
            (source,),
            output,
            input_root=tmp_path,
            edition_id="test.local",
            version="1",
            built_at="2026-12-12",
            definitions_only=True,
            discovery_inputs=(names,),
            supplied_root=tmp_path,
            supplied_manifest=manifest,
            publication_state=state,
        )

    with pytest.raises(ValueError, match="no publication approval"):
        build("experimental-preview")
    assert not output.exists()
    report = build("local-dev")
    assert report["completedNames"] == 1 and report["entries"] == 2
    assert obj(report["suppliedSources"])["entries"] == 0
    with sqlite3.connect(output) as db:
        assert {
            row[0]
            for row in db.execute("SELECT name FROM knowledge_names WHERE entity_id=?", (TARGET,))
        } == {"Тестовый термин", "Другое имя", "Новое имя"}
