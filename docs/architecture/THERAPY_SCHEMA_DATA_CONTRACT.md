# Therapy Schema, Clinical Tables & Compact Drug Codebook Contract

This document defines how MiniMed joins **local LLM-encoded drug instructions** (`drugs.jsonl`),
**deterministic КР tables & relations** (`data/build/kr-schemas/tables.jsonl`), and **ESKLP / ATC
identity maps** to build offline visual therapy schemas, infusion/titration tables, and the
«Назначить препарат» patient-state selector without ever replacing or mutating source text.

## 1. End-to-end data flow (all offline, provenance-preserving)

```text
GRLS / EAEU / Allmed prepared .md (+ Qwen3-VL OCR repairs)
  ├─► scripts/encode-all-drugs.ts (Inkling 2 Mini Schema v3)
  │     └─► data/build/drug-properties-inkling/drugs.jsonl
  └─► deterministic Markdown table parser (exact multi-row dosing/infusion tables)

Official Minzdrav КР raw JSONs (data/raw/official-clinical-documents/*.json)
  ├─► scripts/extract-kr-tables.py (100% deterministic, zero LLM)
  │     └─► data/build/kr-schemas/tables.jsonl
  └─► (next) scripts/encode-kr-schemas.ts (Inkling 2 Mini over doc_3 + doc_b)
        └─► data/build/kr-schemas/schemas.jsonl

Deterministic compiler (post-extraction, offline)
  ├─► ESKLP / GRLS ATC & analog backfill (fills null ATC from ESKLP/GRLS)
  ├─► Compact numeric codebook (warning_level 0..4, condition_dict int IDs)
  └─► Compiled therapy-schema pack (verified numbers + source anchors -> UI / Print)
```

## 2. Canonical join keys

Every entity links deterministically across packs:

| Layer | Primary key | Secondary / join keys |
| --- | --- | --- |
| **КР (Clinical Recommendation)** | `kr.rf.<officialId>` (e.g. `kr.rf.1008_1`) | `mkb[]` (split ICD-10 codes), `adult`, `child`, `section_id` (`doc_3`, `doc_b`, `doc_g`) |
| **Drug substance (INN)** | `esklp.mnn.<normalized_inn>` | `atc` (5-level ATC, backfilled from ESKLP/GRLS when absent in leaflet) |
| **Drug instruction** | `drug.rf.<hash>.instruction` | `meta_inn`, `atc`, `source_checksum`, `meta_dosage_form` |
| **КР → Drug relation** | `data/build/clinical-medication-relations/*.json` | Links `kr.rf.<id>` ↔ `esklp.mnn.<inn>` |
| **Extracted table** | `<doc_id>:<section_id>:t<N>` | `kind`, `linked_inns[]`, `off_label_markers[]` (`#`), `zhvlp_markers[]` (`**`) |

## 3. Drug Schema v3 (`drugs.jsonl`) — readiness & post-normalization

`scripts/encode-all-drugs.ts` (Schema v3) already captures all fields required for:
- **Patient-state regimen selection:** `regimens[]` keyed by `state` (`mild | moderate | severe | critical | acute | rehab | maintenance | prophylaxis | perioperative`), `pop` (`adult | child | neonate | elderly | all`), `age_min_y`, `d_min`/`d_max`, `u`, `per_kg`, `freq_min`/`freq_max`, `interval_h`/`interval_d`, `max_day`, `dur_min_d`/`dur_max_d`.
- **Infusion cards & calculators (Cytoflavin / Remdesivir style):** `iv_protocols[]` (`dil_sol`, `vol_ml_min`/`vol_ml_max`, `rate_min`/`rate_max`, `rate_u` including `ml_min | ml_h | gtt_min | mg_min | mcg_kg_min`, `dur_min_m`/`dur_max_m`, `device`, `rate_dep`).
- **Stepped therapy timelines:** `stages[]` (`step`, `phase`, `route`, `dose`, `days`, `repeat_d`).
- **Patient safety gating:** `min_age_y`, `max_age_y`, `child_min_kg`, `elderly`, `elderly_age_y`, `pregnancy`, `preg_avoid_tri`, `lactation`, `renal_adj`, `renal_red_egfr`, `renal_contra_egfr`, `hepatic_adj`, `hepatic_cp_contra`, `alcohol`, `driving`, `contraindications`, `caution_in`, `avoid_with`, `incompat_iv`, `monitoring`, `common_adverse`, `red_flags`, `overdose_antidote`, `pk`, `pd_targets`, `pd_effects`.

**Post-normalization compiler rules (run after `drugs.jsonl` completes — no re-extraction needed):**
1. **ATC & analog map backfill:** when `data.atc` is `null`, fill from ESKLP/GRLS by normalized `meta_inn`; group analogs by same INN (generics) and same ATC-4/ATC-5 (therapeutic class).
2. **`pk.cyp` regex hygiene:** retain only valid enzyme/transporter tokens (`CYP\d[A-Z]\d+`, `UGT\d[A-Z]\d+`, `P-gp`, `OATP`, `BCRP`, `OCT`, `MATE`), discarding stray PK text.
3. **Lossless multi-row dosing/infusion tables:** parse Markdown tables directly from prepared `.md` / `grls-vlm-ocr/*.md` (e.g., Remdesivir's 6-row infusion speed table, pediatric weight-band tables, BSA `мг/м²` tables) so multi-row tables are never constrained by `iv_protocols.maxItems: 3`.
4. **Unit-conversion verification tolerance:** accept day/month conversions (e.g. `11–24 мес` → `330–730 d`) as verified in the numeric checker.

## 4. Compact Numeric-ID Codebook (compiled output)

Raw extraction stays human-readable in `drugs.jsonl` so patterns can be audited. The compiler maps
repeated warning/condition strings to compact integers with an exported reference table:

```json
{
  "warning_levels": {
    "0": "allowed",
    "1": "caution",
    "2": "conditional_or_trimester_restricted",
    "3": "dose_reduce_or_adjust",
    "4": "contraindicated"
  },
  "condition_dict": [
    { "id": 1, "code": "pregnancy", "label_ru": "Беременность", "icd10": ["Z33"] },
    { "id": 2, "code": "lactation", "label_ru": "Грудное вскармливание", "icd10": ["Z39.1"] },
    { "id": 3, "code": "renal_impairment", "label_ru": "Почечная недостаточность", "icd10": ["N18"] }
  ]
}
```

Each compiled drug record then stores compact tuples (`[condition_id, warning_level, threshold?]`)
instead of repeating Russian prose across 14,000+ records.

## 5. КР Therapy Schema & Table Contract

### 5.1 Deterministic КР tables (`scripts/extract-kr-tables.py`)
Already extracts all HTML `<table>` elements across all 774 active КР JSONs into
`data/build/kr-schemas/tables.jsonl`, classifying each table into:
- `infusion_protocol` — infusion speeds, dilutions, drip/pump durations
- `therapy_titration` — start dose → titration step → target dose tables (e.g. heart failure / DCM)
- `therapy_dosing` — concrete drug dosing tables linked to ESKLP INNs
- `therapy_choice` — first-line vs alternative drug selection matrices (including `#` off-label and `**` ЖНВЛП flags)
- `algorithm` — `Приложение Б` clinical flow/decision tables
- `clinical_scale` — `Приложение Г` & scoring tables
- `diagnostic` — section 2 diagnostic criteria tables
- `quality_criteria` / `methodology` / `reference` — separated so they never pollute therapy UI

### 5.2 Structured КР Therapy Schema (`schemas.jsonl`, next Inkling pass after drugs)
For each active КР (`doc_3` Лечение + `doc_b` Алгоритмы + extracted tables), extract:
- `kr_id`, `mkb[]`, `pop` (`adult | child | both`)
- `lines[]`: `{ line: "1st"|"2nd"|"alt"|"rescue"|"prophylaxis"|"maintenance", state, branch_if, op: "and"|"or", drugs: [{ inn, esklp_mnn_id, atc, off_label, zhvlp, dose_override }], uur: "A"|"B"|"C"|null, udd: 1..5|null, section_id, table_id? }`
- `steps[]`: ordered clinical workflow steps / decision branches (`if` → `action` / `next_step`)
- Every rendered schema cell links back to its exact `kr.rf.<id>#<section_id>` source anchor and
  to the drug's `drug.rf.<id>` instruction + infusion/regimen card.
