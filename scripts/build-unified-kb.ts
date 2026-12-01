#!/usr/bin/env bun
/**
 * Builds ONE single unified, normalized, FTS5-searchable offline SQLite Knowledge Base
 * (`data/build/unified-kb/minimed-kb.db` + `minimed-kb.db.gz`) uniting ALL extracted medical
 * layers without "download module" stubs:
 *   - 6,049 canonical drugs (with modified-formula/salt variants, forms, dosing, ICD-10/11, receptors)
 *   - 763 active Clinical Recommendations (briefings + Inkling overlays + clinical tables)
 *   - 9,549 ICD-10 (with concise clinical descriptions) + 34,302 ICD-11 RU + WHO crosswalk
 *   - 1,315 NSI ATC names + unified medical terminology, definitions & colloquial aliases
 *   - 30 regulatory acts (orders/forms)
 *   - Unified FTS5 index across all entities
 *
 * Usage:
 *   bun scripts/build-unified-kb.ts [--out data/build/unified-kb] [--publish-public]
 */
import { Database } from 'bun:sqlite';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import type { CompiledDrugCodebookPack, CompiledKrBriefingsPack } from '@localmed/contracts';

const DRUG_CODEBOOK_PATH = 'data/build/drug-codebook/drug-codebook.json';
const KR_BRIEFINGS_PATH = 'data/build/kr-briefs/kr-briefings.json';
const KR_INKLING_JSONL = 'data/build/kr-encoded/kr.jsonl';
const KR_TABLES_JSONL = 'data/build/kr-schemas/tables.jsonl';
const MKB_DB_PATH = 'apps/app/public/content/mkb.db';
const CORE_DB_PATH = 'apps/app/public/content/core.db';
const REFERENCE_DB_PATH = 'apps/app/public/content/reference.db';
const REGULATORY_DB_PATH = 'apps/app/public/content/regulatory.db';
const ALIASES_DB_PATH = 'data/build/colloquial-aliases.db';
const ATC_NAMES_PATH = 'apps/app/src/features/medications/atc-names.json';
const ICD10_TO_11_PATH = 'apps/app/src/features/icd11/icd10-icd11-map.json';
const ICD11_RU_ZIP_PATH = 'data/raw/icd11/2026-01/SimpleTabulation-ICD-11-MMS-ru.zip';

const CLINICAL_TABLE_KINDS = new Set([
  'therapy_dosing',
  'infusion_protocol',
  'therapy_choice',
  'therapy_titration',
  'diagnostic',
  'algorithm',
  'clinical_scale',
]);

function trimSummary(raw: string, maxLen = 420): string {
  const clean = raw
    .replace(/\s+/gu, ' ')
    .replace(/МКБ-10[^.]*\./gu, '')
    .trim();
  if (clean.length <= maxLen) return clean;
  const cut = clean.slice(0, maxLen);
  const dot = cut.lastIndexOf('. ');
  return dot > 140 ? cut.slice(0, dot + 1).trim() : `${cut.trimEnd()}…`;
}

function main(): void {
  const args = process.argv.slice(2);
  let outDir = 'data/build/unified-kb';
  let publishPublic = false;
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--out' && args[i + 1]) outDir = args[++i] ?? outDir;
    if (args[i] === '--publish-public') publishPublic = true;
  }

  mkdirSync(outDir, { recursive: true });
  const dbPath = join(outDir, 'minimed-kb.db');
  if (existsSync(dbPath)) rmSync(dbPath);

  const db = new Database(dbPath);
  db.exec(`
    PRAGMA page_size = 4096;
    PRAGMA journal_mode = OFF;
    PRAGMA synchronous = OFF;
    PRAGMA temp_store = MEMORY;

    CREATE TABLE kb_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE dict_icd10 (
      code TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      summary TEXT
    );

    CREATE TABLE dict_icd11 (
      code TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      title_en TEXT
    );

    CREATE TABLE dict_icd_crosswalk (
      icd10 TEXT NOT NULL,
      icd11 TEXT NOT NULL,
      PRIMARY KEY (icd10, icd11)
    );

    CREATE TABLE dict_atc (
      code TEXT PRIMARY KEY,
      title TEXT NOT NULL
    );

    CREATE TABLE dict_terms (
      kind TEXT NOT NULL,
      id TEXT NOT NULL,
      label TEXT NOT NULL,
      extra_json TEXT,
      PRIMARY KEY (kind, id)
    );

    CREATE TABLE drugs (
      slug TEXT PRIMARY KEY,
      inn TEXT NOT NULL,
      atc_csv TEXT NOT NULL,
      textbook_groups_csv TEXT NOT NULL,
      trade_names TEXT NOT NULL,
      has_variants INTEGER NOT NULL DEFAULT 0,
      has_antidote INTEGER NOT NULL DEFAULT 0,
      verified INTEGER NOT NULL DEFAULT 0,
      data_json TEXT NOT NULL
    );

    CREATE TABLE kr_briefings (
      kr_id TEXT PRIMARY KEY,
      official_id TEXT NOT NULL,
      title TEXT NOT NULL,
      year INTEGER,
      population TEXT NOT NULL,
      icd10_csv TEXT NOT NULL,
      icd11_csv TEXT NOT NULL,
      llm_refined INTEGER NOT NULL DEFAULT 0,
      data_json TEXT NOT NULL
    );

    CREATE TABLE kr_tables (
      id TEXT PRIMARY KEY,
      kr_id TEXT NOT NULL,
      section_id TEXT,
      kind TEXT NOT NULL,
      title TEXT,
      data_json TEXT NOT NULL
    );
    CREATE INDEX idx_kr_tables_kr ON kr_tables(kr_id);

    CREATE TABLE regulatory (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      summary TEXT NOT NULL,
      metadata_json TEXT
    );

    CREATE VIRTUAL TABLE kb_fts USING fts5(
      entity_type UNINDEXED,
      entity_id UNINDEXED,
      title,
      keywords,
      body,
      tokenize='unicode61 remove_diacritics 0'
    );
  `);

  const insIcd10 = db.prepare(
    'INSERT OR REPLACE INTO dict_icd10 (code, title, summary) VALUES (?, ?, ?)',
  );
  const insIcd11 = db.prepare(
    'INSERT OR REPLACE INTO dict_icd11 (code, title, title_en) VALUES (?, ?, ?)',
  );
  const insCross = db.prepare(
    'INSERT OR IGNORE INTO dict_icd_crosswalk (icd10, icd11) VALUES (?, ?)',
  );
  const insAtc = db.prepare('INSERT OR REPLACE INTO dict_atc (code, title) VALUES (?, ?)');
  const insTerm = db.prepare(
    'INSERT OR REPLACE INTO dict_terms (kind, id, label, extra_json) VALUES (?, ?, ?, ?)',
  );
  const insDrug = db.prepare(
    'INSERT OR REPLACE INTO drugs (slug, inn, atc_csv, textbook_groups_csv, trade_names, has_variants, has_antidote, verified, data_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  );
  const insKr = db.prepare(
    'INSERT OR REPLACE INTO kr_briefings (kr_id, official_id, title, year, population, icd10_csv, icd11_csv, llm_refined, data_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  );
  const insKrTable = db.prepare(
    'INSERT OR REPLACE INTO kr_tables (id, kr_id, section_id, kind, title, data_json) VALUES (?, ?, ?, ?, ?, ?)',
  );
  const insReg = db.prepare(
    'INSERT OR REPLACE INTO regulatory (id, title, summary, metadata_json) VALUES (?, ?, ?, ?)',
  );
  const insFts = db.prepare(
    'INSERT INTO kb_fts (entity_type, entity_id, title, keywords, body) VALUES (?, ?, ?, ?, ?)',
  );

  const counts: Record<string, number> = {};

  db.exec('BEGIN');

  // 1. ICD-10 (with concise clinical descriptions from mkb.db)
  let icd10Count = 0;
  if (existsSync(MKB_DB_PATH)) {
    const mkb = new Database(MKB_DB_PATH, { readonly: true });
    const rows = mkb
      .query(
        `SELECT d.id, d.title, d.metadata_json,
                (SELECT c.original_text FROM chunks c WHERE c.document_version_id = d.current_version_id ORDER BY c.order_index LIMIT 1) AS lead_text
         FROM documents d WHERE d.source_type = 'rls_mkb_reference'`,
      )
      .all() as { id: string; title: string; metadata_json: string; lead_text: string | null }[];
    for (const row of rows) {
      let code = '';
      try {
        code = ((JSON.parse(row.metadata_json) as { mkbCode?: string }).mkbCode ?? '')
          .trim()
          .toUpperCase();
      } catch {
        continue;
      }
      if (!code || code.includes('-')) continue;
      const cleanTitle = row.title
        .replace(new RegExp(`^${code.replace('.', '\\.')}\\s+`, 'i'), '')
        .replace(/,\s*МКБ-10$/u, '')
        .trim();
      const summary = row.lead_text ? trimSummary(row.lead_text, 340) : null;
      insIcd10.run(code, cleanTitle, summary);
      insFts.run('icd10', code, `${code} ${cleanTitle}`, code, summary ?? '');
      icd10Count += 1;
    }
    mkb.close();
  }
  counts['icd10'] = icd10Count;

  // 2. ICD-11 (RU + EN titles) & WHO ICD-10 -> ICD-11 crosswalk
  let icd11Count = 0;
  if (existsSync(ICD11_RU_ZIP_PATH)) {
    const res = spawnSync(
      'unzip',
      ['-p', ICD11_RU_ZIP_PATH, 'SimpleTabulation-ICD-11-MMS-ru.txt'],
      {
        maxBuffer: 64 * 1024 * 1024,
        encoding: 'utf8',
      },
    );
    if (res.status === 0 && res.stdout) {
      const lines = res.stdout.split('\n');
      for (let i = 1; i < lines.length; i += 1) {
        const cols = lines[i]?.split('\t');
        if (!cols || cols.length < 6) continue;
        const code = (cols[2] ?? '').trim();
        const titleEn = (cols[4] ?? '')
          .replace(/^"|"$/gu, '')
          .replace(/^(?:-\s*)+/u, '')
          .trim();
        const titleRu = (cols[5] ?? '')
          .replace(/^"|"$/gu, '')
          .replace(/^(?:-\s*)+/u, '')
          .trim();
        if (!code || !titleRu) continue;
        insIcd11.run(code, titleRu, titleEn || null);
        insFts.run('icd11', code, `${code} ${titleRu}`, code, titleEn);
        icd11Count += 1;
      }
    }
  }
  counts['icd11'] = icd11Count;

  let crosswalkCount = 0;
  if (existsSync(ICD10_TO_11_PATH)) {
    const raw = JSON.parse(readFileSync(ICD10_TO_11_PATH, 'utf8')) as {
      targets: readonly [string, string, string, number, string][];
      one: Record<string, number | [number, string]>;
      multiple: Record<string, (number | [number, string])[]>;
    };
    const codeOf = (entry: number | [number, string]): string | null =>
      typeof entry === 'number'
        ? (raw.targets[entry]?.[1] ?? null)
        : (raw.targets[entry[0]]?.[1] ?? null);
    for (const [c10, v] of Object.entries(raw.one)) {
      const c11 = codeOf(v);
      if (c11) {
        insCross.run(c10.toUpperCase(), c11);
        crosswalkCount += 1;
      }
    }
    for (const [c10, arr] of Object.entries(raw.multiple)) {
      for (const item of arr) {
        const c11 = codeOf(item);
        if (c11) {
          insCross.run(c10.toUpperCase(), c11);
          crosswalkCount += 1;
        }
      }
    }
  }
  counts['icd_crosswalk'] = crosswalkCount;

  // 3. NSI ATC names
  let atcCount = 0;
  if (existsSync(ATC_NAMES_PATH)) {
    const raw = JSON.parse(readFileSync(ATC_NAMES_PATH, 'utf8')) as {
      names: Record<string, string>;
    };
    for (const [code, title] of Object.entries(raw.names ?? {})) {
      insAtc.run(code, title);
      atcCount += 1;
    }
  }
  counts['atc'] = atcCount;

  // 4. Drugs + Codebook Dictionary
  let drugsCount = 0;
  let drugsWithVariants = 0;
  let termsCount = 0;
  if (existsSync(DRUG_CODEBOOK_PATH)) {
    const pack = JSON.parse(readFileSync(DRUG_CODEBOOK_PATH, 'utf8')) as CompiledDrugCodebookPack;
    for (const [id, entry] of Object.entries(pack.dict.cond)) {
      insTerm.run('cond', id, entry.ru, entry.icd10 || entry.icd11 ? JSON.stringify(entry) : null);
      termsCount += 1;
    }
    for (const [id, entry] of Object.entries(pack.dict.eff)) {
      insTerm.run('eff', id, entry.ru, entry.rec ? JSON.stringify({ rec: entry.rec }) : null);
      termsCount += 1;
    }
    for (const [id, entry] of Object.entries(pack.dict.rec)) {
      insTerm.run('rec', id, entry.name, entry.zone ? JSON.stringify({ zone: entry.zone }) : null);
      termsCount += 1;
    }
    for (const [id, label] of Object.entries(pack.dict.mon)) {
      insTerm.run('mon', id, label, null);
      termsCount += 1;
    }
    for (const [id, entry] of Object.entries(pack.dict.ant)) {
      insTerm.run('ant', id, entry.ru, entry.inn ? JSON.stringify({ inn: entry.inn }) : null);
      termsCount += 1;
    }
    for (const [id, entry] of Object.entries(pack.dict.grp)) {
      insTerm.run('grp', id, entry.ru, JSON.stringify(entry));
      termsCount += 1;
    }
    for (const [id, entry] of Object.entries(pack.dict.formDesc)) {
      insTerm.run('formDesc', id, entry.ru, JSON.stringify(entry));
      termsCount += 1;
    }

    for (const drug of pack.drugs) {
      const hasVar = drug.forms.some((f) => Boolean(f.variantTag)) ? 1 : 0;
      if (hasVar) drugsWithVariants += 1;
      const tbLabels = drug.textbookGroups.map((g) => pack.dict.grp[g]?.ru ?? '').filter(Boolean);
      insDrug.run(
        drug.slug,
        drug.inn,
        drug.atc.join(','),
        drug.textbookGroups.join(','),
        drug.tradeNames.join(', '),
        hasVar,
        drug.antidotes.length > 0 ? 1 : 0,
        drug.verified ? 1 : 0,
        JSON.stringify(drug),
      );
      insFts.run(
        'drug',
        drug.slug,
        drug.inn,
        [...drug.tradeNames, ...drug.atc, ...tbLabels, ...drug.officialGroups].join(' '),
        drug.forms.map((f) => `${f.form} ${f.variantTag ?? ''}`).join(' '),
      );
      drugsCount += 1;
    }
  }
  counts['drugs'] = drugsCount;
  counts['drugs_with_modified_variants'] = drugsWithVariants;

  // 5. Clinical Recommendations (deterministic + Inkling overlay when available) + Clinical Tables
  const inklingByKr = new Map<string, Record<string, unknown>>();
  if (existsSync(KR_INKLING_JSONL)) {
    for (const line of readFileSync(KR_INKLING_JSONL, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try {
        const rec = JSON.parse(line) as { kr_id?: string; data?: Record<string, unknown> };
        if (rec.kr_id && rec.data) inklingByKr.set(rec.kr_id, rec.data);
      } catch {
        // skip
      }
    }
  }

  let krCount = 0;
  let krLlmRefined = 0;
  if (existsSync(KR_BRIEFINGS_PATH)) {
    const krPack = JSON.parse(readFileSync(KR_BRIEFINGS_PATH, 'utf8')) as CompiledKrBriefingsPack;
    for (const b of krPack.briefings) {
      const llm = inklingByKr.get(b.krId);
      const merged = llm ? { ...b, llm } : b;
      if (llm) krLlmRefined += 1;
      insKr.run(
        b.krId,
        b.officialId,
        b.title,
        b.year ?? null,
        b.population,
        b.icd10.join(','),
        b.icd11.join(','),
        llm ? 1 : 0,
        JSON.stringify(merged),
      );
      insFts.run(
        'kr',
        b.krId,
        b.title,
        [...b.icd10, ...b.icd11, ...b.crossLinks.map((c) => c.canonical)].join(' '),
        [
          b.definition,
          ...b.diagnostics.slice(0, 3),
          ...b.treatmentLines.slice(0, 3).map((t) => t.summary),
        ].join(' '),
      );
      krCount += 1;
    }
  }
  counts['kr_briefings'] = krCount;
  counts['kr_llm_refined'] = krLlmRefined;

  let krTableCount = 0;
  if (existsSync(KR_TABLES_JSONL)) {
    for (const line of readFileSync(KR_TABLES_JSONL, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try {
        const rec = JSON.parse(line) as {
          document_id?: string;
          kr_id?: string;
          tables?: readonly {
            id?: string;
            table_id?: string;
            section_id?: string;
            kind?: string;
            caption?: string;
            title?: string;
            headers?: unknown;
            rows?: unknown;
            linked_inns?: unknown;
          }[];
        };
        const krDocId = rec.document_id ?? (rec.kr_id ? `kr.rf.${rec.kr_id}` : null);
        if (!krDocId || !Array.isArray(rec.tables)) continue;
        rec.tables.forEach((t, idx) => {
          if (!t.kind || !CLINICAL_TABLE_KINDS.has(t.kind)) return;
          const tid = t.table_id ?? t.id ?? `${krDocId}:${t.section_id ?? 'doc'}:t${idx}`;
          insKrTable.run(
            tid,
            krDocId,
            t.section_id ?? null,
            t.kind,
            t.caption ?? t.title ?? null,
            JSON.stringify({ headers: t.headers, rows: t.rows, inns: t.linked_inns }),
          );
          krTableCount += 1;
        });
      } catch {
        // skip
      }
    }
  }
  counts['kr_clinical_tables'] = krTableCount;

  // 6. Medical definitions & terminology entities from core.db + reference.db + colloquial-aliases.db
  let defsCount = 0;
  if (existsSync(CORE_DB_PATH)) {
    const core = new Database(CORE_DB_PATH, { readonly: true });
    const entities = core
      .query(
        `SELECT e.id, e.entity_type, e.canonical_name,
                (SELECT f.original_text FROM knowledge_facts f WHERE f.entity_id = e.id AND f.fact_type IN ('definition', 'summary', 'description') LIMIT 1) AS def_text
         FROM knowledge_entities e
         WHERE e.entity_type IN ('disease', 'syndrome', 'symptom', 'condition', 'classification')`,
      )
      .all() as {
      id: string;
      entity_type: string;
      canonical_name: string;
      def_text: string | null;
    }[];
    for (const ent of entities) {
      if (!ent.canonical_name?.trim()) continue;
      const def = ent.def_text ? trimSummary(ent.def_text, 320) : null;
      insTerm.run(
        `def:${ent.entity_type}`,
        ent.id,
        ent.canonical_name.trim(),
        def ? JSON.stringify({ def }) : null,
      );
      if (def) {
        insFts.run('definition', ent.id, ent.canonical_name.trim(), ent.entity_type, def);
      }
      defsCount += 1;
    }
    core.close();
  }
  if (existsSync(REFERENCE_DB_PATH)) {
    const refDb = new Database(REFERENCE_DB_PATH, { readonly: true });
    const rows = refDb
      .query(
        `SELECT d.id, d.title,
                (SELECT group_concat(c.original_text, ' ') FROM chunks c WHERE c.document_version_id = d.current_version_id) AS body
         FROM documents d`,
      )
      .all() as { id: string; title: string; body: string | null }[];
    for (const r of rows) {
      const summary = r.body ? trimSummary(r.body, 500) : '';
      insTerm.run('reference', r.id, r.title, summary ? JSON.stringify({ def: summary }) : null);
      insFts.run('reference', r.id, r.title, 'справочник', summary);
      defsCount += 1;
    }
    refDb.close();
  }
  if (existsSync(ALIASES_DB_PATH)) {
    const alDb = new Database(ALIASES_DB_PATH, { readonly: true });
    try {
      const tables = alDb.query(`SELECT name FROM sqlite_master WHERE type='table'`).all() as {
        name: string;
      }[];
      if (tables.some((t) => t.name === 'aliases')) {
        const rows = alDb.query('SELECT alias, canonical FROM aliases LIMIT 50000').all() as {
          alias?: string;
          canonical?: string;
        }[];
        rows.forEach((r, idx) => {
          if (r.alias && r.canonical) {
            insTerm.run('alias', `al_${idx}`, r.alias, JSON.stringify({ canonical: r.canonical }));
          }
        });
      }
    } catch {
      // schema differs; ignore
    }
    alDb.close();
  }
  counts['definitions_and_terms'] = termsCount + defsCount;

  // 7. Regulatory acts
  let regCount = 0;
  if (existsSync(REGULATORY_DB_PATH)) {
    const regDb = new Database(REGULATORY_DB_PATH, { readonly: true });
    const rows = regDb
      .query(
        `SELECT d.id, d.title, d.metadata_json,
                (SELECT c.original_text FROM chunks c WHERE c.document_version_id = d.current_version_id ORDER BY c.order_index LIMIT 1) AS lead
         FROM documents d WHERE d.source_type = 'regulatory_act_summary'`,
      )
      .all() as { id: string; title: string; metadata_json: string; lead: string | null }[];
    for (const r of rows) {
      const summary = r.lead ? trimSummary(r.lead, 480) : r.title;
      insReg.run(r.id, r.title, summary, r.metadata_json);
      insFts.run('regulatory', r.id, r.title, 'приказ закон порядок', summary);
      regCount += 1;
    }
    regDb.close();
  }
  counts['regulatory'] = regCount;

  const builtAt = new Date().toISOString();
  const insMeta = db.prepare('INSERT OR REPLACE INTO kb_meta (key, value) VALUES (?, ?)');
  insMeta.run('schema_version', '1');
  insMeta.run('built_at', builtAt);
  insMeta.run('counts', JSON.stringify(counts));

  db.exec('COMMIT');
  db.exec('VACUUM;');
  db.close();

  const dbBytes = statSync(dbPath).size;
  const gzBuf = gzipSync(readFileSync(dbPath), { level: 9 });
  const gzPath = join(outDir, 'minimed-kb.db.gz');
  writeFileSync(gzPath, gzBuf);

  if (publishPublic) {
    mkdirSync('apps/app/public/content', { recursive: true });
    writeFileSync('apps/app/public/content/minimed-kb.db.gz', gzBuf);
  }

  const report = {
    builtAt,
    counts,
    dbBytes,
    dbMib: Number((dbBytes / 1048576).toFixed(2)),
    gzBytes: gzBuf.byteLength,
    gzMib: Number((gzBuf.byteLength / 1048576).toFixed(2)),
  };
  writeFileSync(join(outDir, 'report.json'), JSON.stringify(report, null, 2), 'utf8');
  console.log('[build-unified-kb] Done!');
  console.log(JSON.stringify(report, null, 2));
}

main();
