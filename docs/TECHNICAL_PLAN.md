# Technical plan

## Active definition-reference subplan

Follow [DEFINITION_REFERENCE_PLAN.md](DEFINITION_REFERENCE_PLAN.md) for the ordered SQLite reference work in PR #180. Current evidence and remaining integration gates are recorded in CURRENT_STATE.md; host storage checks do not qualify the app or Android.


This document is the concise target architecture and acceptance plan. Implemented status and ordered
next tasks live in [CURRENT_STATE.md](CURRENT_STATE.md). The executable completion specification for
the data and deterministic-search work is [DATA_SEARCH_COMPLETION_GOAL.md](DATA_SEARCH_COMPLETION_GOAL.md).

## Architecture

User decision, 2026-09-29/30: after the last WebView release, the Android/iOS/Desktop application
is ported to Kotlin Multiplatform + Compose. The browser remains SolidJS. Both implementations
keep the dependency direction and immutable content contracts below; native release gates are
recorded in [ADR-0022](adr/0022-native-application-port.md). Implemented slices and unqualified
features belong in CURRENT_STATE.md.

```text
SolidJS browser UI / Compose native UI
  → MedicalCore
    → storage and optional retrieval-model ports
      → SQLite WASM/native adapters
      → optional local embedding adapter

private inputs
  → deterministic preparer
  → provenance-preserving Markdown
  → validator
  → pack builder
  → versioned SQLite
```

Rules:

- UI does not import SQL, SQLite, native plugins, or model-provider SDKs.
- Core does not import SolidJS, Capacitor, or a concrete model runtime.
- Search and exact source navigation work without a model.
- Source material and generated output remain separate.
- SQLite changes use numbered migrations.
- Stable document, section, chunk, and anchor IDs survive rebuilds when the source span is unchanged.
- Content inputs stay declared, checksummed, rights-labelled, and provenance-linked.

## Runtime corpus edition

The 1.0 runtime always reads one lightweight `core.db` discovery edition. It contains canonical
titles, aliases, source keywords, stable identifiers, provenance, and pointers to optional detail
packs; it does not contain full medication cards or source documents. Installed domain packs such as
`medications.db` provide the full reader payload and are mounted behind the same `MedicalCore`
contract. See [ADR 0017](adr/0017-lightweight-core-index-and-domain-packs.md).

The core discovery vocabulary also retains canonical titles, disease aliases/synonyms, and explicit
terms from valid `Ключевые слова` sections of clinical recommendations, including pointers to full
documents supplied by optional modules. These terms improve recall only: they do not establish a
diagnosis, treatment relation, or dose without a cited source passage.

Every installed pack has an independent manifest and resolves its own document version, source
checksum, and anchor. A core-only result resolves to a pointer and exact module target until that pack
is installed. Unknown or revoked redistribution rights exclude source content from a public pack.

## Browser runtime

The existing browser target uses:

- SolidJS and Vite;
- `MedicalCore` typed contracts;
- FTS5, aliases, and deterministic typo suggestions for the installed edition;
- one SQLite-WASM owner in the Web search worker; its typed RPC also resolves document and context
  reads, so the UI does not mount a second copy of the corpus;
- one native read-only edition on qualified Android/iOS builds; their worker performs query analysis
  only, with an explicit WASM fallback;
- optional local inference only as a separately qualified research feature;
- browser-local storage for preferences, history, bookmarks, installed-module metadata, and the
  explicitly separate personal-note layer; IndexedDB holds durable downloads, mounted packs, and the
  note snapshot mirror plus note-image attachments;
- device-local reminder notifications: Android uses native scheduled notifications, while browsers
  notify only during the lifetime of an open tab. Web Push and a notification backend remain out of
  scope.

The primary navigation remains deliberately small: search, knowledge base, and personal notes.
Documents are knowledge-base subroutes. Search history opens from the search screen as a drawer
rather than becoming a top-level page. Search opens in the all-source free-form scope and is
immediately usable against installed sources; source chips refine results. It returns document
references and exact fragments, never requiring a generative model.

Development and preview servers bind to `127.0.0.1`. Browser automation must not auto-download model
weights unless explicitly enabled.

## Retrieval

1. Validate and normalize the query, including Cyrillic spelling variants, aliases, and bounded drug
   name correction candidates.
2. Extract deterministic patient facts and negative findings.
3. Build bounded weighted query branches.
4. Retrieve lexical candidates from the active edition FTS and drug-name dictionary.
5. Rank by exact/alias match, source eligibility, section, document-title, and validity signals.
6. Group by document and preserve exact chunk navigation.
7. Return an evidence bundle, explicit corpus gap, clarification, or conflict; never synthesise a
   cross-source clinical claim.

Neural-vector retrieval may be evaluated only against this lexical baseline. It cannot become a
release requirement without a real-corpus gain and device qualification.

Acceptance:

- Recall@5 at least `0.90`;
- MRR@5 at least `0.65`;
- section recall at least `0.90`;
- exact context and source metadata resolution `1.00`;
- zero-result rate at most `0.10`;
- every high-risk fact/CTA resolves to a reviewed typed record and exact evidence;
- model failure does not alter deterministic availability.

Current demo and pilot measurements are recorded in `CURRENT_STATE.md`; they do not establish the
real-corpus edition gates above.

## Medical terminology and cross-document navigation

The corpus uses one canonical medical-concept layer rather than separate vocabularies for search,
drug instructions, and disease pages. It covers conditions, syndromes, findings, interventions,
investigations, anatomy, and other clinically meaningful concepts. Preferred names, synonyms,
eponyms, abbreviations, transliterations, and common spelling variants resolve to stable concept IDs;
an ambiguous term may retain several candidates until its document context disambiguates it.

RLS MKB/ICD and other classifications contribute identifiers, hierarchy, and names, but do not by
themselves establish a clinical definition or treatment claim. Definitions and explanations remain
source-backed content from an eligible recommendation, official reference, or licensed handbook.
Each exact mention in a versioned source may link to a local concept card without changing the source
text. For example, `синдром Жильбера` in a drug instruction opens the same condition card found by
search; that card can expose synonyms, classification identifiers, sourced explanations, related
documents, investigations, and medicines. Missing or ambiguous concepts remain plain text and create
an extraction/review gap instead of receiving a guessed link.

Acceptance:

- search aliases and in-document links resolve to the same stable concept;
- a resolved mention opens a local concept card and its cited source spans with no network;
- abbreviation and homonym fixtures never create an incorrect automatic link;
- generated navigation does not modify or replace the original source passage;
- concept IDs and links remain stable across reproducible edition rebuilds.

## Answer-generation boundary

The 1.0 product path performs retrieval only. Any later cloud answer is a separate, explicit action
over documents selected by the user from the local result. Patient records, personal notes, private
books, raw personal queries, and their embeddings are excluded by default. A provider failure leaves
the local references untouched.

Generated text may not create a source, calculate a patient dose, fill missing clinical facts, or
write to a content pack. If answer generation is introduced after the no-backend milestone, its
contract must allow-list selected document/chunk IDs, preserve exact citations, validate stale-query
state, and abstain when evidence is missing or conflicting.

## Content pipeline

Inputs are raw source files, official structured JSON, or authored Markdown declared in registries.
The preparer preserves raw checksums and available source spans. Agents may propose extraction JSON or
prepared Markdown, but they do not write production SQLite or silently rewrite source claims.

A publishable pack must pass:

- rights and source-registry validation;
- deterministic preparation;
- Markdown/content lint;
- SQLite integrity and foreign-key checks;
- stable identifier checks;
- retrieval benchmarks;
- version and checksum generation.

A published edition additionally requires a source-level manifest: document version, raw checksum,
rights/redistribution state, jurisdiction, validity/status, and build provenance. A personal or
owner-provided source compiles into a separately labelled overlay and cannot satisfy an official
clinical claim.

Full source text and structured tables belong in the index pack. For Ministry clinical
recommendations, safe embedded figures also belong in that single SQLite pack and original PDFs are
not published. Other source families may still use optional matching source assets.

## Data updates

The owner selects the trusted documents, either supplied manually or gathered from a declared
official API. Initial ingestion remains local and explicit:

```text
declare source → prepare → inspect diagnostics → lint → build → benchmark → install
```

The runtime validates a new whole edition before activation, retains the previous edition for rollback,
and exposes update status. A source update may not activate a partial mixed-version corpus.

## Protected patient workspace and longitudinal observations

Patient-specific calculator and questionnaire results use a separate schema-v2 domain and trust
boundary. `PatientProfile` stores identity and stable context; dated `ClinicalEpisode` records group
`PatientEvent` entries; final numeric `PatientObservation` values feed the `Dynamics` view. Ordinary
notes remain a separate local notebook and continue to work while the patient vault is locked.

The native vault stores one atomic AES-256-GCM encrypted IndexedDB snapshot plus encrypted patient
files. Its random data key is wrapped transparently by Android Keystore or iOS Keychain; MiniMed does
not request an application password or biometric authentication. When device-bound key storage is
unavailable, including the browser build, the user may continue only after an explicit warning; that
mode stores the separate patient workspace in plaintext IndexedDB. Patient data remains excluded from
localStorage, search, logs, notifications, and backend integrations in both modes. Locking, privacy
curtain, explicitly plaintext portable export, and cascading deletion are required lifecycle
operations. DEV schema changes may drop the prior patient database without migration.

Calculator and questionnaire definitions use `schemaVersion: 2` only. They declare explicit patient
bindings, evaluation state, provenance, and observation mappings. A selected `patientId` is required
for context autofill and persistence; no name matching is performed. Verdicts and context are saved
as historical snapshots. Tool results are immutable, manual corrections are revisions, and dynamics
never merge incompatible metrics, units, methods, scales, or versions. Missing references remain
explicitly unavailable rather than being guessed; laboratory ranges come only from the user's report.

## Local device sync (proposed, ADR-0019)

Personal data (notes, patient vault, favourites and collections, selected settings) syncs directly
between the user's own devices — phone, tablet, desktop browser — without accounts, cloud storage or
a backend. Bluetooth LE pairs devices and carries the WebRTC offer/answer; a WebRTC data channel on
the local network carries bulk data; a QR + share-sheet fallback covers browsers without Web
Bluetooth. Settings → «Синхронизация» lists paired devices with device-type icons (phone, tablet,
desktop) and syncs automatically in the background when paired devices are reachable. Records keep a
revision history with hybrid logical clocks; concurrent text edits are kept as dated conflict blocks
(`<<<<<<< Телефон · 27.09.2026 14:32 … >>>>>>> Ноутбук · …`) for the user to resolve. The patient
vault is re-encrypted with each receiving device's own key. Cloud sync remains a non-goal.

## Medical news and research feed (proposed, ADR-0020)

An optional online module: specialty and topic subscriptions over free public sources (PubMed,
Europe PMC with preprints, OpenAlex, ClinicalTrials.gov, Crossref/Unpaywall) and Russian journals via
their RSS/OAI-PMH, plus official news. Items are enriched on the device from article metadata and a
readable-text preview and shown as a post-style feed (image, title, meaningful description, source,
date, study-type badge). Users may paste their own API keys (kept on the device only). Android/iOS
get the extended feed with background refresh and later custom RSS; the web gets a lighter
CORS-limited feed. The feed is an external layer: it never enters the official corpus or search
ranking, and no backend or push server is added. Research on sources, limits and CORS comes first.

## Milestones toward 1.0

### 1. Validated offline corpus editions

- ingest complete owner-provided documents;
- preserve page/block provenance and tables;
- compile canonical names, aliases, keywords, and module pointers into versioned `core.db`;
- compile approved full reader payloads into independently versioned domain packs;
- implement FTS, aliases, and deterministic medication typo correction;
- add runtime corpus-specific golden benchmarks.

Done when a clean machine can reproduce core and domain editions, core-only results offer the exact
missing pack, installed results open the expected source span, no network request follows a completed
offline install, and the mounted corpus meets measured Web, Android, and iOS search budgets.

### 2. Evidence-backed clinician workflows

- present deterministic evidence bundles, corpus gaps, clarifications, and conflicts instead of
  generated clinical prose;
- deliver GRLS identity plus source-linked medication cards;
- keep personal literature and notes in visibly separate local overlays.

Done when real doctor workflows reach the expected document/version/section/anchor, and personal or
unverified content cannot be mistaken for official evidence.

### 3. Dosing evidence

- ingest sources that contain exact regimens and applicability conditions;
- parse tables without losing units or population constraints;
- show the exact passage and required missing inputs;
- keep patient-specific calculations disabled until reviewed deterministic rules exist.

Done when every displayed dose resolves to a verified source span and strength-only records reliably
abstain.

### 4. Edition updates and optional neural-retrieval research

- track owner-selected official source versions;
- stage and checksum new documents;
- show diffs and extraction diagnostics;
- promote only validated whole editions, retain rollback metadata, and expose background-update pause;
- finish local-only patient notes as a separate trust layer, with explicit export/delete controls;
- keep scheduled reminders local: native Android alarms when the app is closed and browser
  notifications only while the tab is open;
- retain note images as local IndexedDB attachments and remove them with their owning note;
- qualify a neural retrieval profile only after it beats the deterministic baseline on
  clinician-reviewed cases and meets physical-device memory, storage, battery, thermal, and latency
  budgets;
- evaluate optional on-device Russian transcription without sending recordings to a service.

Done when an update cannot silently change the active edition, the previous version remains
recoverable, personal material cannot be confused with an official source, and an unqualified model
remains hidden from clinician workflows.

## 1.1 idea: portable Rust core and terminal client

After the browser-first 1.0 gates are met, evaluate a portable Rust implementation of the stable
`MedicalCore` contracts. The first deliverable is a non-interactive JSON CLI for deterministic search,
pack verification, benchmarks, and automation; an optional terminal UI may follow.

This is not a 1.0 release gate and must not become a big-bang rewrite. The current TypeScript core stays
the reference until shared golden fixtures and differential tests demonstrate equivalent search,
source navigation, provenance, errors, offline fallback, and rollback behavior.

## Idea: MiniMed clinical analyzer (phone and local station)

**Exploration only (2026-12-04):** not a 1.0 gate, implementation commitment, or change to the
ordered roadmap. MiniMed remains a fully offline reference and calculation tool without any model.

- **Phone:** evaluate MedGemma 2 E4B through a native LiteRT-LM adapter behind the existing
  core/model boundary, without rewriting the Capacitor UI. Google's
  [on-device documentation](https://developers.google.com/edge/litert-lm/models/medgemma-2)
  reports a 4.69 GB download, roughly 4–5 GB active memory and recommends phones with at least
  12 GB total RAM. Measure on the Xiaomi before choosing a runtime or shipping weights. Compare
  against the existing shared model inventory, including Qwen3-VL-4B, for Russian-language tasks.
- **MiniMed Station:** a separate optional analyzer on a user's own computer or stationary server
  for longer clinical documents and heavier requests. Evaluate the existing 64 GB Mac first;
  MedGemma 2 26B MoE is a candidate, not a validated selection. The phone may explicitly send a
  selected request to an authenticated, paired station over an encrypted private connection.
  No hosted service, automatic patient-vault export, or dependence on the station for normal use.
- **Initial research scope:** summarize selected guidelines with exact source references, extract
  structured fields from user-selected clinical documents or photographs of reports, and draft
  editable notes. Keep personal records distinct from official evidence. Retrieval always comes
  first; validate cited IDs against the selected passages, report missing or conflicting evidence,
  and retain source spans and model version. Existing schema-driven calculators remain deterministic.
  Model output is a separate draft, never an autonomous clinical decision or a content-pack write.
- **Performance and privacy:** optional model download with explicit consent and storage checks;
  inference only on demand, cancelable and off the UI thread, with bounded memory and idle release.
  No inference in battery-saving mode, at low battery or under thermal/memory pressure. Keep ordinary
  search responsive during analysis and available when the model or station is absent. Process
  selected private records on-device by default; never put them into model logs or telemetry.

Before implementation, require a dedicated ADR for any station service or expanded model trust
boundary, and review the [MedGemma 2 model card and use terms](https://developers.google.com/health-ai-developer-foundations/medgemma/model-card).
Evaluate with synthetic or appropriately de-identified Russian clinical cases: extraction and
citation accuracy, unsupported-claim rate, abstention, time to first output and completion, peak RAM,
thermal/battery cost and search responsiveness on real hardware. No clinical deployment until the
specific workflow is qualified; no regression to the no-model/no-network experience.

## Watch companion (Wear OS and watchOS — planned)

An optional offline-first wrist companion paired locally with the phone app for glanceable bedside
use. The watch is a thin, bounded companion — it never carries the full SQLite corpus, never adds a
hosted backend, and never replaces phone retrieval.

- **Glanceable clinical surfaces:**
  - **Pinned reference cards:** read-only snapshots of clinician-pinned drugs (key dosing lines,
    `t½`, receptor highlights) synced from the phone's favourites/pins.
  - **Quick bedside calculators:** a small schema-driven subset of rapid tap scores (for example
    CHA₂DS₂-VASc, CURB-65, HAS-BLED, GCS, QTc) rendered generically from the shared calculator
    schema contract without watch-specific clinical branching.
  - **Consultation recorder remote:** start/pause/stop control and live elapsed-time indicator for
    the phone's local `LocalMedRecordingActivity` recorder, plus optional short wrist voice memos
    transferred locally to the phone when unlocked.
  - **Tiles and complications:** one-tap launch into the active recorder or pinned reference deck.
- **Transport and trust boundaries:**
  - Strictly local phone-to-watch sync (`Wearable Data Layer` on Android/Wear OS,
    `WatchConnectivity` on iOS/watchOS) with a bounded JSON snapshot (target ≤2 MB); no cloud relay.
  - Pinned medical references and calculator schemas contain no patient data. Patient reminders or
    notes remain off the watch unless explicitly opted in and gated by device wrist-detection/lock.
- **Phased delivery:**
  1. **Shared watch snapshot contract** (`packages/contracts` or app bridge): deterministic
     serializer exporting pinned drug summaries + quick-calculator schemas + recorder state.
  2. **Wear OS companion module** (`apps/app/android/wear` + phone bridge plugin in
     `apps/app/android/app`): Wear OS app + Tile syncing over Wearable Data Layer, sharing the
     existing Android release pipeline.
  3. **watchOS companion target** (`apps/app/ios` SwiftUI target): consumes the identical snapshot
     contract over `WatchConnectivity`.

Done when the watch works fully offline after a local phone sync, renders pinned cards and
calculators from the shared schema with zero clinical hardcoding, toggles the phone recorder
reliably, and passes idle battery/no-endless-animation checks on real or emulated watch hardware.

## Clinical & psychiatric simulators / trainers (Тренажёры — planned)

Interactive clinical and psychiatric training stations (OSCE / ОСКЭ, diagnostic interviewing,
psychotherapy/CBT dialogues, suicide-risk screening, and psychopharmacology discussions) available
both inside the MiniMed app and **directly on the MiniMed website without installing the app**.

- **Landscape & design references:**
  - **SimCare AI** — voice therapy simulator (500+ personas, live voice dialogue, post-session skill
    debrief; English, subscription).
  - **PATIENT-Ψ** (`ruiyiw/patient-psi`, EMNLP open-source CBT framework) — models the virtual
    patient through an explicit cognitive conceptualization (core beliefs, automatic thoughts,
    defenses, resistance triggers) so the patient does not trivially agree with the clinician.
  - **TMind AI / PsychReady / PsychBase / Lyssn** — psychiatry residency simulators (diagnostic
    interview, suicide risk, medication counseling, OSCE rubrics; English, mostly B2B).
  - **Russian gap:** no mainstream Russian turnkey psychiatry simulator exists yet; training still
    relies on live standardized patients in university OSCE centers.
- **Architecture & MiniMed invariants:**
  - **Strictly synthetic teaching surface:** clearly badged as «Учебный тренажёр»; never mixes with
    official clinical sources or real patient cards/vaults and collects no PHI.
  - **Schema-driven scenarios (deterministic first):** scenarios live in a versioned, declarative
    schema contract (like calculators/assessments) — patient persona, cognitive conceptualization
    (beliefs, defenses, resistance, hidden cues unlocked by targeted questions), OSCE rubric
    checklist, red-flag triggers, and links to verified MiniMed КР, МКБ, ГРЛС cards, and validated
    scales (e.g. PHQ-9, GAD-7, C-SSRS, YMRS). UI renders schemas generically with zero hardcoded case
    branching.
  - **Browser-first & zero-install web access:** runs directly in the browser (standalone route on
    the MiniMed web build / site) as well as inside the Capacitor app.
  - **Two execution tiers:**
    1. **Offline deterministic OSCE mode** (no network, no LLM, no backend): structured interview
       moves, integrated MiniMed scales/calculators, differential & treatment selection, and
       deterministic rubric scoring with source-backed debrief.
    2. **Interactive text/voice roleplay mode (optional AI layer):** PATIENT-Ψ-style persona driven
       by the scenario's cognitive conceptualization over an optional local model or user-configured
       BYOK endpoint (preserving ADR-0004 no mandatory backend; any future hosted web demo on the
       public site requires a separate ADR and rate-limited proxy). Voice mode reuses MiniMed's
       existing local/browser ASR pipeline plus optional TTS.
- **Phased delivery:**
  1. **Phase 1 — Scenario contract & deterministic OSCE web/app runner:** shared schema contract in
     `packages/contracts`, initial Russian psychiatry & general-medicine scenario pack (5–10
     reviewed synthetic stations), rubric scorer with clickable MiniMed КР/drug/scale links, and a
     no-install web entry point.
  2. **Phase 2 — Structured-persona LLM dialogue:** cognitive-conceptualization state tracking
     (defenses, rapport, hidden cues), free-form Russian chat over local model or BYOK, and
     hybrid deterministic + model-assisted OSCE debrief.
  3. **Phase 3 — Voice sessions & specialty packs:** hands-free voice roleplay (ASR + TTS), local
     training history (no account required), and expandable packs across psychiatry, psychotherapy,
     pediatrics, and internal medicine.

Done when the deterministic trainer runs directly in the browser without installing the app and
offline inside MiniMed from shared scenario schemas, every clinical debrief item cites verified
MiniMed sources/scales, and optional AI dialogue preserves persona resistance without breaking
offline fallback or PHI boundaries.

## Non-goals

- a Rust runtime migration before the 1.1 evaluation;
- Tauri, Postgres, Docker, telemetry, accounts, cloud sync, or a hosted backend (local
  device-to-device sync per ADR-0019 is not cloud sync). One scoped exception: the connected patient
  diary's end-to-end encrypted service with doctor accounts ([ADR-0026](adr/0026-connected-diary-service.md));
  nothing else may depend on it;
- Android/iOS parity during the browser-first phase;
- autonomous diagnosis or prescribing;
- generated prose replacing original medical sources;
- automatic ingestion of arbitrary online medical content.
