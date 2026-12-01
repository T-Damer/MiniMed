#!/usr/bin/env bun
/**
 * Resumable local Inkling 2 Mini classifier-extractor for ALL 763 active Minzdrav Clinical
 * Recommendations (КР). Mirrors `scripts/encode-all-drugs.ts` using Atomic Engine on Apple Silicon.
 *
 * Reads repaired КР JSON overlays (`data/intermediate/kr-ocr-repaired/`) with fallback to
 * `data/raw/official-clinical-documents/`, routes sections 1.1/1.3/1.5/2/3/4/5 into a compact
 * context budget, runs grammar-constrained JSON extraction, and appends verified structured
 * records to `data/build/kr-encoded/kr.jsonl`.
 *
 * Output (gitignored under data/build/kr-encoded/):
 *   - kr.jsonl       (append-only structured КР briefings + therapy lines + cross-links)
 *   - errors.jsonl   (failed КР for retry)
 *   - progress.json  (live counters)
 *   - STOP           (touch this file to stop cleanly after current КР)
 *
 * Usage:
 *   bun scripts/encode-all-kr.ts [--limit N] [--port 18084] [--out data/build/kr-encoded]
 */
import { type ChildProcess, spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';

const LEDGER_PATH = 'data/build/official-clinical-coverage-ledger.json';
const RAW_KR_DIR = 'data/raw/official-clinical-documents';
const REPAIRED_KR_DIR = 'data/intermediate/kr-ocr-repaired';

const KR_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'definition',
    'epidemiology',
    'course_variants',
    'red_flags',
    'diagnostics',
    'treatment_lines',
    'non_drug',
    'rehabilitation',
    'key_drugs',
    'doc_flaws',
  ],
  properties: {
    definition: { type: 'string', maxLength: 320 },
    epidemiology: { type: 'array', maxItems: 3, items: { type: 'string', maxLength: 160 } },
    course_variants: { type: 'array', maxItems: 4, items: { type: 'string', maxLength: 160 } },
    red_flags: { type: 'array', maxItems: 4, items: { type: 'string', maxLength: 160 } },
    diagnostics: { type: 'array', maxItems: 5, items: { type: 'string', maxLength: 160 } },
    treatment_lines: {
      type: 'array',
      maxItems: 6,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['line', 'state', 'drugs', 'summary', 'uur', 'udd'],
        properties: {
          line: {
            type: 'string',
            enum: ['1st', '2nd', 'alt', 'rescue', 'prophylaxis', 'maintenance', 'other'],
          },
          state: { type: ['string', 'null'], maxLength: 80 },
          drugs: { type: 'array', maxItems: 6, items: { type: 'string', maxLength: 60 } },
          summary: { type: 'string', maxLength: 220 },
          uur: { type: ['string', 'null'], enum: ['A', 'B', 'C', null] },
          udd: { type: ['integer', 'null'], enum: [1, 2, 3, 4, 5, null] },
        },
      },
    },
    non_drug: { type: 'array', maxItems: 3, items: { type: 'string', maxLength: 160 } },
    rehabilitation: { type: 'array', maxItems: 3, items: { type: 'string', maxLength: 160 } },
    key_drugs: { type: 'array', maxItems: 12, items: { type: 'string', maxLength: 60 } },
    doc_flaws: {
      type: 'array',
      maxItems: 2,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['kind', 'where', 'note'],
        properties: {
          kind: {
            type: 'string',
            enum: ['ocr_garbled', 'broken_table', 'missing_section', 'contradictory', 'other'],
          },
          where: { type: 'string', maxLength: 32 },
          note: { type: 'string', maxLength: 80 },
        },
      },
    },
  },
} as const;

const SYSTEM_PROMPT =
  'Ты клинический экстрактор-классификатор Клинических рекомендаций Минздрава РФ. Выводи КОМПАКТНЫЙ JSON в одну строку. ' +
  'Извлекай ТОЛЬКО факты из переданного текста КР, кратко и целыми фразами без обрыва слов. ' +
  'definition = суть состояния в 1–2 предложениях; epidemiology = у кого чаще встречается и факторы риска; ' +
  'course_variants = формы, стадии, варианты течения; red_flags = показания к экстренной помощи/госпитализации; ' +
  'diagnostics = ключевые критерии, анализы, инструменталка, шкалы; ' +
  'treatment_lines = конкретные линии/схемы терапии с МНН препаратов, УУР (A/B/C) и УДД (1–5); ' +
  'non_drug = хирургия/диета/немедикаментозное; rehabilitation = реабилитация и наблюдение; ' +
  'key_drugs = все ключевые МНН препаратов, упомянутых в лечении; doc_flaws = только реальный брак OCR/таблиц, иначе [].';

function stripHtml(html: string): string {
  return html
    .replace(/<img\b[^>]*>/giu, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/giu, ' ')
    .replace(/<[^>]+>/gu, ' ')
    .replace(/&nbsp;/giu, ' ')
    .replace(/&laquo;/giu, '«')
    .replace(/&raquo;/giu, '»')
    .replace(/&ndash;/giu, '–')
    .replace(/&mdash;/giu, '—')
    .replace(/&amp;/giu, '&')
    .replace(/\s+/gu, ' ')
    .trim();
}

function buildExcerpt(raw: Record<string, unknown>, maxChars: number): string {
  const name = String(raw['name'] ?? '');
  const obj =
    (raw['obj'] as { sections?: { id?: string; title?: string; content?: string }[] }) ?? {};
  const byId = new Map<string, string>();
  for (const s of obj.sections ?? []) {
    if (s.id && s.content) byId.set(s.id, stripHtml(s.content));
  }
  const slots: readonly [string, string, number][] = [
    ['doc_crat_info_1_1', '1.1 Определение', 600],
    ['doc_crat_info_1_3', '1.3 Эпидемиология', 450],
    ['doc_crat_info_1_5', '1.5 Классификация', 600],
    ['doc_diag_2', '2. Диагностика', 700],
    ['doc_diag_2_3', '2.3 Лабораторная диагностика', 500],
    ['doc_diag_2_4', '2.4 Инструментальная диагностика', 500],
    ['doc_3', '3. Лечение', 2400],
    ['doc_4', '4. Реабилитация', 450],
    ['doc_6', '6. Госпитализация', 400],
  ];
  const parts: string[] = [`КР: ${name}`];
  let budget = maxChars - (name.length + 14);
  for (const [sid, label, cap] of slots) {
    if (budget < 120) break;
    const txt = byId.get(sid);
    if (!txt || txt.length < 20) continue;
    const slice = txt.slice(0, Math.min(cap, budget)).trim();
    parts.push(`## ${label}\n${slice}`);
    budget -= slice.length + label.length + 6;
  }
  return parts.join('\n\n').slice(0, maxChars);
}

async function startInklingServer(port: number, logPath: string): Promise<ChildProcess> {
  const globalModelsDir = process.env['GLOBAL_MODELS_DIR'] ?? join(homedir(), 'Models');
  const inklingDir =
    process.env['INKLING_MODEL_DIR'] ??
    join(globalModelsDir, 'oracomputing/Inkling-2-Mini-Ora-GGUF');
  const bin = 'data/tools/atomic-engine/build-metal-release/bin/llama-server';
  const model =
    process.env['INKLING_MODEL_FILE'] ?? join(inklingDir, 'Inkling-2-Mini-Ora-2.6bpw.gguf');
  const draft =
    process.env['INKLING_DRAFT_FILE'] ?? join(inklingDir, 'dspark-Inkling-2-Mini-Q8_0.gguf');
  const args = [
    '-m',
    model,
    '-md',
    draft,
    '--spec-type',
    'draft-dspark',
    '--spec-draft-n-max',
    '6',
    '--spec-draft-n-ubatch',
    '32',
    '--engine-budget-mib',
    '16484',
    '-fit',
    'off',
    '-c',
    '4096',
    '-b',
    '1024',
    '-ub',
    '1024',
    '-np',
    '1',
    '-fa',
    'on',
    '-ctk',
    'q4_0',
    '-ctv',
    'q4_0',
    '-ctkd',
    'q4_0',
    '-ctvd',
    'q4_0',
    '-ngl',
    'all',
    '-ngld',
    '99',
    '--temp',
    '0',
    '--cache-ram',
    '0',
    '--ctx-checkpoints',
    '0',
    '--no-warmup',
    '--host',
    '127.0.0.1',
    '--port',
    String(port),
  ];
  const child = spawn(bin, args, {
    env: {
      PATH: process.env['PATH'] ?? '/usr/bin:/bin:/opt/homebrew/bin',
      HOME: process.env['HOME'] ?? '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout?.on('data', (chunk) => appendFileSync(logPath, chunk));
  child.stderr?.on('data', (chunk) => appendFileSync(logPath, chunk));

  for (let i = 0; i < 90; i += 1) {
    if (child.exitCode !== null) {
      throw new Error(`llama-server exited early (${child.exitCode}); see ${logPath}`);
    }
    try {
      const res = await fetch(`http://127.0.0.1:${port}/health`, {
        signal: AbortSignal.timeout(2000),
      });
      if (res.ok) return child;
    } catch {
      // still starting
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  child.kill('SIGTERM');
  throw new Error(`llama-server healthcheck timed out on port ${port}`);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  let outDir = 'data/build/kr-encoded';
  let port = 18084;
  let limit: number | null = null;
  let manageServer = true;
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--out' && args[i + 1]) outDir = args[++i] ?? outDir;
    else if (args[i] === '--port' && args[i + 1]) port = Number(args[++i]);
    else if (args[i] === '--limit' && args[i + 1]) limit = Number(args[++i]);
    else if (args[i] === '--no-manage-server') manageServer = false;
  }

  mkdirSync(outDir, { recursive: true });
  const outJsonl = join(outDir, 'kr.jsonl');
  const errJsonl = join(outDir, 'errors.jsonl');
  const progressPath = join(outDir, 'progress.json');
  const stopPath = join(outDir, 'STOP');
  const serverLog = join(outDir, 'server.log');

  const doneIds = new Set<string>();
  if (existsSync(outJsonl)) {
    for (const line of readFileSync(outJsonl, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try {
        const rec = JSON.parse(line) as { kr_id?: string };
        if (rec.kr_id) doneIds.add(rec.kr_id);
      } catch {
        // skip
      }
    }
  }

  const ledger = JSON.parse(readFileSync(LEDGER_PATH, 'utf8')) as {
    records?: { officialId?: string; status?: string; applyStatus?: string }[];
  };
  const activeIds = [
    ...new Set(
      (ledger.records ?? [])
        .filter((r) => r.officialId && r.status !== 'superseded' && r.applyStatus !== 'replaced')
        .map((r) => r.officialId as string),
    ),
  ].toSorted();
  const pending = activeIds.filter((id) => !doneIds.has(`kr.rf.${id}`));
  const batch = limit ? pending.slice(0, limit) : pending;

  console.log(
    `[encode-all-kr] Active КР: ${activeIds.length}, already done: ${doneIds.size}, queued: ${batch.length}`,
  );
  if (batch.length === 0) return;

  const server = manageServer ? await startInklingServer(port, serverLog) : null;
  const startedAt = new Date().toISOString();
  let completed = doneIds.size;
  let errors = 0;

  try {
    for (const officialId of batch) {
      if (existsSync(stopPath)) {
        console.log('[encode-all-kr] STOP file detected, exiting cleanly.');
        break;
      }
      const krId = `kr.rf.${officialId}`;
      const repairedPath = join(REPAIRED_KR_DIR, `${officialId}.json`);
      const srcPath = existsSync(repairedPath)
        ? repairedPath
        : join(RAW_KR_DIR, `${officialId}.json`);
      if (!existsSync(srcPath)) continue;

      try {
        const raw = JSON.parse(readFileSync(srcPath, 'utf8')) as Record<string, unknown>;
        const excerpt = buildExcerpt(raw, 4800);
        const prompt =
          `<|message_system|><|content_text|>${SYSTEM_PROMPT}<|end_message|>` +
          `<|message_user|><|content_text|>${excerpt}<|end_message|>` +
          `<|message_model|><|content_thinking|><|end_message|>` +
          `<|message_model|><|content_text|>`;
        const t0 = performance.now();
        const resp = await fetch(`http://127.0.0.1:${port}/completion`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          signal: AbortSignal.timeout(180_000),
          body: JSON.stringify({
            prompt,
            temperature: 0,
            n_predict: 1200,
            cache_prompt: false,
            json_schema: KR_JSON_SCHEMA,
            stop: ['<|end_message|>'],
          }),
        });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const json = (await resp.json()) as {
          content?: string;
          stop_type?: string;
          timings?: { predicted_per_second?: number };
        };
        const content = (json.content ?? '').trim();
        const parsed = JSON.parse(content) as Record<string, unknown>;
        const elapsedSec = Number(((performance.now() - t0) / 1000).toFixed(2));
        appendFileSync(
          outJsonl,
          `${JSON.stringify({
            schema_version: 1,
            kr_id: krId,
            official_id: officialId,
            title: String(raw['name'] ?? officialId),
            encoded_at: new Date().toISOString(),
            elapsed_sec: elapsedSec,
            decode_tok_s: json.timings?.predicted_per_second
              ? Number(json.timings.predicted_per_second.toFixed(1))
              : null,
            model: basename(
              process.env['INKLING_MODEL_FILE'] ?? 'Inkling-2-Mini-Ora-2.6bpw.gguf',
              '.gguf',
            ),
            finish_reason: json.stop_type ?? 'unknown',
            data: parsed,
          })}\n`,
        );
        completed += 1;
      } catch (cause: unknown) {
        errors += 1;
        appendFileSync(
          errJsonl,
          `${JSON.stringify({ kr_id: krId, at: new Date().toISOString(), error: String(cause) })}\n`,
        );
      }

      writeFileSync(
        progressPath,
        JSON.stringify(
          {
            state: completed >= activeIds.length ? 'completed' : 'running',
            started_at: startedAt,
            updated_at: new Date().toISOString(),
            total: activeIds.length,
            completed,
            errors,
            last_kr: krId,
          },
          null,
          2,
        ),
      );
    }
  } finally {
    server?.kill('SIGTERM');
  }
}

void main();
