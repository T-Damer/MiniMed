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
 *     [--consensus-n 3] [--consensus-temp 0.7] [--consensus-all] [--reprocess-flagged]
 */
import { type ChildProcess, spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';

import {
  type ConsensusCandidateScore,
  type ConsensusConfig,
  DEFAULT_CONSENSUS_CONFIG,
  runWithConsensus,
} from './lib/extraction-consensus';
import { resolveInklingServerBin } from './lib/inkling-runtime';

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
    definition: { type: 'string' },
    epidemiology: { type: 'array', maxItems: 3, items: { type: 'string' } },
    course_variants: { type: 'array', maxItems: 4, items: { type: 'string' } },
    red_flags: { type: 'array', maxItems: 4, items: { type: 'string' } },
    diagnostics: { type: 'array', maxItems: 5, items: { type: 'string' } },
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
          state: { type: ['string', 'null'] },
          drugs: { type: 'array', maxItems: 6, items: { type: 'string' } },
          summary: { type: 'string' },
          uur: { type: ['string', 'null'], enum: ['A', 'B', 'C', null] },
          udd: { type: ['integer', 'null'], enum: [1, 2, 3, 4, 5, null] },
        },
      },
    },
    non_drug: { type: 'array', maxItems: 3, items: { type: 'string' } },
    rehabilitation: { type: 'array', maxItems: 3, items: { type: 'string' } },
    key_drugs: { type: 'array', maxItems: 12, items: { type: 'string' } },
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
          where: { type: 'string' },
          note: { type: 'string' },
        },
      },
    },
  },
} as const;

const SYSTEM_PROMPT =
  'Ты клинический экстрактор-классификатор Клинических рекомендаций Минздрава РФ. Выводи КОМПАКТНЫЙ JSON в одну строку без лишних слов. ' +
  'Извлекай ТОЛЬКО факты из переданного текста КР, кратко (каждый пункт 5–18 слов, целыми фразами). ' +
  'definition = суть состояния в 1 коротком предложении (до 220 символов); epidemiology = до 3 коротких пунктов; ' +
  'course_variants = до 4 форм/стадий; red_flags = до 4 показаний к экстренной помощи/госпитализации; ' +
  'diagnostics = до 5 ключевых критериев/анализов/шкал; ' +
  'treatment_lines = конкретные линии/схемы терапии с МНН препаратов, УУР (A/B/C) и УДД (1–5), summary до 150 символов; ' +
  'non_drug = до 3 пунктов (хирургия/диета/немедикаментозное); rehabilitation = до 3 пунктов; ' +
  'key_drugs = список МНН препаратов из лечения; doc_flaws = только реальный брак OCR/таблиц, иначе [].';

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

const TRUNCATION_FLAW_NOISE =
  /обрез|обрыв|выборк|truncat|cut\s+off|mid-sentence|неполн\S*\s+(?:фрагмент|предложен|фраз)/iu;

function filterKrFlaws(parsed: Record<string, unknown> | null): void {
  if (!parsed || !Array.isArray(parsed['doc_flaws'])) return;
  parsed['doc_flaws'] = (parsed['doc_flaws'] as { note?: string }[]).filter(
    (f) => f && typeof f.note === 'string' && !TRUNCATION_FLAW_NOISE.test(f.note),
  );
}

/**
 * Minzdrav КР section 3 (`3. Лечение`) often starts with 1,000–2,000 chars of boilerplate
 * goals/principles before the actual `Рекомендуется ... УУР/УДД` recommendations.
 * Extract recommendation blocks first so therapy lines and key drugs are never crowded out.
 */
function extractTreatmentExcerpt(txt: string, cap: number): string {
  if (txt.length <= cap) return txt;
  const sentences = txt.split(/(?<=[.!?])\s+(?=[А-ЯЁA-Z0-9«(])/u);
  const recBlocks: string[] = [];
  let used = 0;
  for (const s of sentences) {
    if (
      !/(?:Рекомендуется|УУР\s*[A-CА-С]|УДД\s*[1-5]|препарат|терапи|дозиров|схем|мг\/|суточн)/iu.test(
        s,
      )
    ) {
      continue;
    }
    const clean = s.trim();
    if (clean.length < 25) continue;
    if (used + clean.length + 1 > cap) {
      if (recBlocks.length === 0) recBlocks.push(clean.slice(0, cap));
      break;
    }
    recBlocks.push(clean);
    used += clean.length + 1;
  }
  const joined = recBlocks.join(' ').trim();
  if (joined.length >= Math.min(400, cap * 0.3)) return joined.slice(0, cap);
  return txt.slice(0, cap).trim();
}

function buildExcerpt(raw: Record<string, unknown>, maxChars: number): string {
  const name = String(raw['name'] ?? '');
  const obj =
    (raw['obj'] as { sections?: { id?: string; title?: string; content?: string }[] }) ?? {};
  const byId = new Map<string, string>();
  for (const s of obj.sections ?? []) {
    if (s.id && s.content) byId.set(s.id, stripHtml(s.content));
  }
  // Reserve guaranteed space for `doc_3` (Treatment) so earlier slots never starve it.
  const treatmentRaw = byId.get('doc_3');
  const treatmentCap = treatmentRaw && treatmentRaw.length >= 20 ? 2000 : 0;
  const slots: readonly [string, string, number][] = [
    ['doc_crat_info_1_1', '1.1 Определение', 420],
    ['doc_crat_info_1_3', '1.3 Эпидемиология', 320],
    ['doc_crat_info_1_5', '1.5 Классификация', 420],
    ['doc_diag_2', '2. Диагностика', 480],
    ['doc_diag_2_3', '2.3 Лабораторная диагностика', 320],
    ['doc_diag_2_4', '2.4 Инструментальная диагностика', 320],
    ['doc_3', '3. Лечение', treatmentCap],
    ['doc_4', '4. Реабилитация', 300],
    ['doc_6', '6. Госпитализация', 280],
  ];
  const parts: string[] = [`КР: ${name}`];
  let nonTreatmentBudget = Math.max(800, maxChars - (name.length + 14) - treatmentCap);
  for (const [sid, label, cap] of slots) {
    if (cap <= 0) continue;
    const txt = byId.get(sid);
    if (!txt || txt.length < 20) continue;
    if (sid === 'doc_3') {
      const slice = extractTreatmentExcerpt(txt, cap);
      parts.push(`## ${label}\n${slice}`);
      continue;
    }
    if (nonTreatmentBudget < 120) continue;
    const slice = txt.slice(0, Math.min(cap, nonTreatmentBudget)).trim();
    parts.push(`## ${label}\n${slice}`);
    nonTreatmentBudget -= slice.length + label.length + 6;
  }
  return parts.join('\n\n').slice(0, maxChars);
}

async function startInklingServer(port: number, logPath: string, slots = 1): Promise<ChildProcess> {
  const globalModelsDir = process.env['GLOBAL_MODELS_DIR'] ?? join(homedir(), 'Models');
  const inklingDir =
    process.env['INKLING_MODEL_DIR'] ??
    join(globalModelsDir, 'oracomputing/Inkling-2-Mini-Ora-GGUF');
  const bin = resolveInklingServerBin();
  const model =
    process.env['INKLING_MODEL_FILE'] ?? join(inklingDir, 'Inkling-2-Mini-Ora-2.6bpw.gguf');
  const draft =
    process.env['INKLING_DRAFT_FILE'] ?? join(inklingDir, 'dspark-Inkling-2-Mini-Q8_0.gguf');
  const useDraft = slots === 1 && process.env['INKLING_USE_DRAFT'] === '1';
  const ctxSize = slots > 1 ? slots * 4096 : 8192;
  const args = [
    '-m',
    model,
    ...(useDraft
      ? [
          '-md',
          draft,
          '--spec-type',
          'draft-dspark',
          '--spec-draft-n-max',
          '2',
          '--spec-draft-n-ubatch',
          '32',
          '-ngld',
          '99',
        ]
      : []),
    ...(process.env['INKLING_STREAM_BUDGET'] === '1'
      ? ['--engine-budget-mib', '16484', '-fit', 'off']
      : []),
    '-c',
    String(ctxSize),
    '-b',
    slots > 1 ? '2048' : '1024',
    '-ub',
    '1024',
    '-np',
    String(slots),
    '-fa',
    'on',
    '-ngl',
    'all',
    '-t',
    '8',
    '-tb',
    '8',
    '--temp',
    '0',
    '--cache-ram',
    '2048',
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

interface KrVerification {
  readonly json_valid: boolean;
  readonly issues: readonly string[];
  readonly status: 'verified' | 'needs_review' | 'error';
}

function verifyKrRecord(
  parsed: Record<string, unknown> | null,
  excerpt: string,
  finishReason: string,
): { readonly verification: KrVerification; readonly score: ConsensusCandidateScore } {
  if (!parsed) {
    return {
      verification: { json_valid: false, issues: ['invalid_json'], status: 'error' },
      score: { verified: false, issueCount: 100, matchPct: 0 },
    };
  }
  const issues: string[] = [];
  if (finishReason === 'limit') issues.push('truncated');

  const definition = typeof parsed['definition'] === 'string' ? parsed['definition'].trim() : '';
  if (definition.length < 20) issues.push('definition_too_short');

  const hasTreatmentSection = /## 3\. Лечение\n.{180,}/su.test(excerpt);
  const treatmentLines = Array.isArray(parsed['treatment_lines']) ? parsed['treatment_lines'] : [];
  if (hasTreatmentSection && treatmentLines.length === 0) {
    issues.push('missing_treatment_lines');
  }
  for (let i = 0; i < treatmentLines.length; i += 1) {
    const row = treatmentLines[i] as Record<string, unknown>;
    if (!row || typeof row !== 'object') {
      issues.push(`treatment_lines[${i}]:invalid`);
      continue;
    }
    const uur = row['uur'];
    if (uur !== null && uur !== undefined && uur !== 'A' && uur !== 'B' && uur !== 'C') {
      issues.push(`treatment_lines[${i}]:invalid_uur`);
    }
    const udd = row['udd'];
    if (
      udd !== null &&
      udd !== undefined &&
      (typeof udd !== 'number' || !Number.isInteger(udd) || udd < 1 || udd > 5)
    ) {
      issues.push(`treatment_lines[${i}]:invalid_udd`);
    }
    const summary = typeof row['summary'] === 'string' ? row['summary'].trim() : '';
    if (summary.length < 8) issues.push(`treatment_lines[${i}]:empty_summary`);
  }

  const status: KrVerification['status'] = issues.length === 0 ? 'verified' : 'needs_review';
  return {
    verification: { json_valid: true, issues, status },
    score: {
      verified: status === 'verified',
      issueCount: issues.length,
      matchPct: issues.length === 0 ? 100 : Math.max(0, 100 - issues.length * 20),
    },
  };
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  let outDir = 'data/build/kr-encoded';
  let port = 18084;
  let workers = 1;
  let slots = 1;
  let limit: number | null = null;
  let manageServer = true;
  let reprocessFlagged = false;
  let consensusAttempts = Number(
    process.env['INKLING_CONSENSUS_N'] ?? String(DEFAULT_CONSENSUS_CONFIG.attempts),
  );
  let consensusTemp = Number(
    process.env['INKLING_CONSENSUS_TEMP'] ?? String(DEFAULT_CONSENSUS_CONFIG.temperature),
  );
  let consensusAlways = false;
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--out' && args[i + 1]) outDir = args[++i] ?? outDir;
    else if (args[i] === '--port' && args[i + 1]) port = Number(args[++i]);
    else if (args[i] === '--workers' && args[i + 1]) workers = Math.max(1, Number(args[++i]));
    else if (args[i] === '--slots' && args[i + 1]) slots = Math.max(1, Number(args[++i]));
    else if (args[i] === '--limit' && args[i + 1]) limit = Number(args[++i]);
    else if (args[i] === '--no-manage-server') manageServer = false;
    else if (args[i] === '--reprocess-flagged') reprocessFlagged = true;
    else if (args[i] === '--consensus-n' && args[i + 1]) {
      consensusAttempts = Math.max(1, Math.min(9, Number(args[++i])));
    } else if (args[i] === '--consensus-temp' && args[i + 1]) {
      consensusTemp = Math.max(0.1, Math.min(1.5, Number(args[++i])));
    } else if (args[i] === '--consensus-all') consensusAlways = true;
  }
  const consensusConfig: ConsensusConfig = {
    attempts: Number.isFinite(consensusAttempts) ? consensusAttempts : 3,
    temperature: Number.isFinite(consensusTemp) ? consensusTemp : 0.7,
    always: consensusAlways,
  };

  mkdirSync(outDir, { recursive: true });
  const outJsonl = join(outDir, 'kr.jsonl');
  const errJsonl = join(outDir, 'errors.jsonl');
  const progressPath = join(outDir, 'progress.json');
  const stopPath = join(outDir, 'STOP');
  const serverLog = join(outDir, 'server.log');

  const doneIds = new Set<string>();
  const latestByKr = new Map<string, { flagged: boolean; hasConsensus: boolean }>();
  if (existsSync(outJsonl)) {
    for (const line of readFileSync(outJsonl, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try {
        const rec = JSON.parse(line) as {
          kr_id?: string;
          finish_reason?: string;
          verification?: { status?: string };
          consensus?: { attempts?: number };
          data?: { doc_flaws?: unknown[]; definition?: string; treatment_lines?: unknown[] };
        };
        if (rec.kr_id) {
          doneIds.add(rec.kr_id);
          const emptyTx =
            !Array.isArray(rec.data?.treatment_lines) || rec.data.treatment_lines.length === 0;
          const badStatus =
            rec.verification?.status !== undefined
              ? rec.verification.status !== 'verified'
              : rec.finish_reason === 'limit' ||
                !rec.data?.definition ||
                rec.data.definition.trim().length < 20 ||
                emptyTx;
          latestByKr.set(rec.kr_id, {
            flagged: badStatus,
            hasConsensus: (rec.consensus?.attempts ?? 0) > 1,
          });
        }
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
  const pending = reprocessFlagged
    ? activeIds.filter((id) => {
        const entry = latestByKr.get(`kr.rf.${id}`);
        return entry?.flagged && !entry.hasConsensus;
      })
    : activeIds.filter((id) => !doneIds.has(`kr.rf.${id}`));
  const batch = limit ? pending.slice(0, limit) : pending;

  const effectiveWorkers = Math.min(workers, batch.length);
  const effectiveSlots = Math.min(slots, Math.max(1, Math.ceil(batch.length / effectiveWorkers)));
  console.log(
    `[encode-all-kr] Active КР: ${activeIds.length}, already done: ${doneIds.size}, queued: ${batch.length}` +
      `${reprocessFlagged ? ' [reprocess-flagged]' : ''} | workers=${effectiveWorkers} slots=${effectiveSlots} (conc=${effectiveWorkers * effectiveSlots}) | consensus=N${consensusConfig.attempts}@t${consensusConfig.temperature}${consensusConfig.always ? ':all' : ':flagged'}`,
  );
  if (batch.length === 0) return;

  const servers: (ChildProcess | null)[] = Array.from({ length: effectiveWorkers }, () => null);
  const startPromises: (Promise<void> | null)[] = Array.from(
    { length: effectiveWorkers },
    () => null,
  );
  const ensureServerHealthy = async (workerIdx: number): Promise<void> => {
    if (!manageServer) return;
    if (startPromises[workerIdx]) {
      await startPromises[workerIdx];
      return;
    }
    const workerPort = port + workerIdx;
    const workerLog = effectiveWorkers === 1 ? serverLog : join(outDir, `server-${workerIdx}.log`);
    const existing = servers[workerIdx];
    if (existing && existing.exitCode === null) {
      try {
        const res = await fetch(`http://127.0.0.1:${workerPort}/health`, {
          signal: AbortSignal.timeout(2000),
        });
        if (res.ok) return;
      } catch {
        // restart below
      }
    }
    const p = (async () => {
      try {
        existing?.kill('SIGTERM');
      } catch {
        // already gone
      }
      servers[workerIdx] = await startInklingServer(workerPort, workerLog, effectiveSlots);
    })();
    startPromises[workerIdx] = p;
    try {
      await p;
    } finally {
      startPromises[workerIdx] = null;
    }
  };
  const startedAt = new Date().toISOString();
  let completed = doneIds.size;
  let errors = 0;
  let consensusTriggered = 0;
  let consensusImproved = 0;
  let nextIdx = 0;

  const runWorker = async (workerIdx: number): Promise<void> => {
    const workerPort = port + workerIdx;
    await ensureServerHealthy(workerIdx);
    while (true) {
      if (existsSync(stopPath)) {
        console.log(`[encode-all-kr] [W${workerIdx}] STOP file detected, exiting cleanly.`);
        return;
      }
      const idx = nextIdx;
      nextIdx += 1;
      if (idx >= batch.length) return;
      const officialId = batch[idx];
      if (!officialId) return;

      const krId = `kr.rf.${officialId}`;
      const repairedPath = join(REPAIRED_KR_DIR, `${officialId}.json`);
      const srcPath = existsSync(repairedPath)
        ? repairedPath
        : join(RAW_KR_DIR, `${officialId}.json`);
      if (!existsSync(srcPath)) continue;

      try {
        await ensureServerHealthy(workerIdx);
        const raw = JSON.parse(readFileSync(srcPath, 'utf8')) as Record<string, unknown>;
        const excerpt = buildExcerpt(raw, 4800);
        const prompt =
          `<|message_system|><|content_text|>${SYSTEM_PROMPT}<|end_message|>` +
          `<|message_user|><|content_text|>${excerpt}<|end_message|>` +
          `<|message_model|><|content_thinking|><|end_message|>` +
          `<|message_model|><|content_text|>`;

        const attemptStats: {
          readonly elapsedSec: number;
          readonly decodeTokS: number | null;
          readonly finishReason: string;
        }[] = [];

        const { resolution } = await runWithConsensus<Record<string, unknown>, KrVerification>({
          config: consensusConfig,
          runAttempt: async (attempt, temperature) => {
            const seed = attempt === 1 ? undefined : 2000 + attempt * 7919;
            const t0 = performance.now();
            const resp = await fetch(`http://127.0.0.1:${workerPort}/completion`, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              signal: AbortSignal.timeout(420_000),
              body: JSON.stringify({
                prompt,
                temperature,
                ...(temperature > 0 ? { top_p: 0.95, top_k: 20 } : {}),
                ...(seed !== undefined ? { seed } : {}),
                n_predict: 1800,
                cache_prompt: attempt > 1,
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
            const finishReason = json.stop_type ?? 'unknown';
            const content = (json.content ?? '').trim();
            let parsed: Record<string, unknown> | null = null;
            let parseError: string | null = null;
            try {
              const obj = JSON.parse(content);
              if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
                parsed = obj as Record<string, unknown>;
                filterKrFlaws(parsed);
              } else {
                parseError = 'Expected JSON object';
              }
            } catch (err) {
              parseError = err instanceof Error ? err.message : String(err);
            }
            const elapsedSec = Number(((performance.now() - t0) / 1000).toFixed(2));
            const decodeTokS = json.timings?.predicted_per_second
              ? Number(json.timings.predicted_per_second.toFixed(1))
              : null;
            attemptStats.push({ elapsedSec, decodeTokS, finishReason });

            const { verification, score } = verifyKrRecord(parsed, excerpt, finishReason);
            return {
              data: parsed,
              verification,
              score,
              temperature,
              attempt,
              parseError,
              finishReason,
            };
          },
          getTriggerReasons: (first) => {
            const reasons: string[] = [];
            if (first.parseError) reasons.push('parse_error');
            if (first.verification.status !== 'verified') {
              reasons.push(...first.verification.issues);
            }
            return reasons;
          },
          verifyMerged: (merged) => verifyKrRecord(merged, excerpt, 'eos'),
        });

        if (!resolution.winner) {
          throw new Error(`All ${resolution.audit.attempts} consensus attempts failed JSON parse`);
        }

        const totalElapsedSec = Number(
          attemptStats.reduce((acc, s) => acc + s.elapsedSec, 0).toFixed(2),
        );
        const chosenStat =
          resolution.winnerIndex !== null
            ? (attemptStats[resolution.winnerIndex] ?? attemptStats[0])
            : attemptStats[0];
        const didConsensus = resolution.audit.attempts > 1;
        if (didConsensus) consensusTriggered += 1;
        if (resolution.audit.improved_verification) consensusImproved += 1;

        appendFileSync(
          outJsonl,
          `${JSON.stringify({
            schema_version: 1,
            kr_id: krId,
            official_id: officialId,
            title: String(raw['name'] ?? officialId),
            encoded_at: new Date().toISOString(),
            elapsed_sec: totalElapsedSec,
            decode_tok_s: chosenStat?.decodeTokS ?? null,
            model: basename(
              process.env['INKLING_MODEL_FILE'] ?? 'Inkling-2-Mini-Ora-2.6bpw.gguf',
              '.gguf',
            ),
            finish_reason: chosenStat?.finishReason ?? 'unknown',
            verification: resolution.verification,
            ...(didConsensus ? { consensus: resolution.audit } : {}),
            data: resolution.winner,
          })}\n`,
        );
        if (!doneIds.has(krId)) completed += 1;
        const txCount = Array.isArray(resolution.winner['treatment_lines'])
          ? (resolution.winner['treatment_lines'] as unknown[]).length
          : 0;
        const consensusTag = didConsensus
          ? `, consensus:${resolution.audit.strategy}(${resolution.audit.cluster_votes}/${resolution.audit.valid_attempts}${resolution.audit.improved_verification ? ',improved' : ''})`
          : '';
        console.log(
          `[encode-all-kr] [W${workerIdx}] ${krId} (${String(raw['name'] ?? officialId).slice(0, 48)}) -> ` +
            `${resolution.verification.status} (tx=${txCount}${consensusTag}) in ${totalElapsedSec}s`,
        );
      } catch (cause: unknown) {
        errors += 1;
        console.error(`[encode-all-kr] [W${workerIdx}] ERROR ${krId}: ${String(cause)}`);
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
            workers: effectiveWorkers,
            consensus_triggered: consensusTriggered,
            consensus_improved: consensusImproved,
            last_kr: krId,
          },
          null,
          2,
        ),
      );
    }
  };

  try {
    const runners: Promise<void>[] = [];
    for (let w = 0; w < effectiveWorkers; w += 1) {
      await ensureServerHealthy(w);
      for (let s = 0; s < effectiveSlots; s += 1) {
        runners.push(runWorker(w));
      }
    }
    await Promise.all(runners);
  } finally {
    for (const s of servers) {
      try {
        s?.kill('SIGTERM');
      } catch {
        // already exited
      }
    }
  }
}

void main();
