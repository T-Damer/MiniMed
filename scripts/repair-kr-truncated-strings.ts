#!/usr/bin/env bun
/**
 * Deterministically repairs mid-word truncated strings in `data/build/kr-encoded/kr.jsonl`
 * caused by legacy GBNF `maxLength` limits (320 on `definition`, 160 on bullets, 220 on
 * `treatment_lines[].summary`) and strips soft hyphens (`\u00ad`).
 *
 * Strategy (zero hallucination, strictly source-grounded):
 *   1. For cut `definition`: extract the complete first 1–2 official sentences verbatim from
 *      section `1.1 Определение` (`doc_crat_info_1_1`) of the official Minzdrav КР JSON.
 *   2. For cut bullet/summary strings: attempt verbatim prefix-match completion inside the
 *      corresponding official КР section text to the real sentence terminator (`.`, `!`, `?`).
 *   3. If a cut bullet was paraphrased and not verbatim in the source, trim back to the last
 *      complete sentence or closed clause boundary so no mid-word stub remains.
 *
 * Usage:
 *   bun scripts/repair-kr-truncated-strings.ts [--in data/build/kr-encoded/kr.jsonl] [--dry-run]
 */
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const RAW_KR_DIR = 'data/raw/official-clinical-documents';
const REPAIRED_KR_DIR = 'data/intermediate/kr-ocr-repaired';

function stripHtml(html: string): string {
  return html
    .replace(/<img\b[^>]*>/giu, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/giu, ' ')
    .replace(/<script\b[\s\S]*?<\/script>/giu, ' ')
    .replace(/<(?:br|\/p|\/div|\/li|\/tr|\/h[1-6])[^>]*>/giu, '\n')
    .replace(/<[^>]+>/gu, ' ')
    .replace(/&nbsp;/giu, ' ')
    .replace(/&laquo;/giu, '«')
    .replace(/&raquo;/giu, '»')
    .replace(/&ndash;/giu, '–')
    .replace(/&mdash;/giu, '—')
    .replace(/&quot;/giu, '"')
    .replace(/&amp;/giu, '&')
    .replace(/&lt;/giu, '<')
    .replace(/&gt;/giu, '>')
    .replace(/\u00ad/gu, '')
    .replace(/([а-яёa-z])-\s+([а-яёa-z])/giu, '$1$2')
    .replace(/\[\s*\d+(?:\s*[,–-]\s*\d+)*\s*\]/gu, '')
    .replace(/[ \t\r]+/gu, ' ')
    .replace(/\n[ \t]+/gu, '\n')
    .replace(/\n{2,}/gu, '\n')
    .trim();
}

function splitCompleteSentences(text: string): string[] {
  const flat = text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length >= 15 && !/^(?:комментари|приложени|таблиц|рис\.|рисунок)/iu.test(l))
    .join(' ')
    .replace(/\s+/gu, ' ')
    .trim();
  if (!flat) return [];
  return flat
    .split(/(?<=[.!?])\s+(?=[А-ЯЁA-Z0-9«(])/u)
    .map((s) => s.trim())
    .filter((s) => s.length >= 20);
}

function extractOfficialDefinition(
  sections: ReadonlyMap<string, string>,
  fallbackTitle: string,
): string {
  const defRaw = sections.get('doc_crat_info_1_1') ?? '';
  const sentences = splitCompleteSentences(defRaw);
  if (sentences.length === 0) return fallbackTitle;
  const first = sentences[0] as string;
  if (first.length >= 140 || sentences.length === 1) return first;
  const second = sentences[1] as string;
  if (first.length + second.length + 1 <= 520) return `${first} ${second}`;
  return first;
}

function isLikelyCut(text: string, gbnfLimit: number): boolean {
  const s = text.trim();
  if (!s) return false;
  if (s.includes('\u00ad') || s.endsWith('-') || s.endsWith('…') || s.endsWith('...')) return true;
  if (s.length >= gbnfLimit - 5 && !/[.!?»)%0-9]$/u.test(s)) return true;
  // Unclosed parenthesis at end of a long GBNF-capped string
  const opens = (s.match(/\(/gu) ?? []).length;
  const closes = (s.match(/\)/gu) ?? []).length;
  if (opens > closes && s.length >= gbnfLimit - 12) return true;
  return false;
}

function cleanSoftHyphens(text: string): string {
  return text
    .replace(/\u00ad/gu, '')
    .replace(/\s+/gu, ' ')
    .trim();
}

/**
 * Attempt to complete a truncated string verbatim from the official КР section text.
 */
function completeFromSource(cut: string, sourcePool: string): string | null {
  const cleaned = cut
    .replace(/[\u00ad…]+$/gu, '')
    .replace(/-$/u, '')
    .trim();
  if (cleaned.length < 24 || !sourcePool) return null;
  const normSource = sourcePool.replace(/\s+/gu, ' ');
  const lowSource = normSource.toLowerCase();

  // Try matching progressively shorter tail anchors near the end of the cut string
  for (const anchorLen of [48, 36, 26, 18]) {
    if (cleaned.length < anchorLen + 4) continue;
    // Drop the last potentially half-typed word for matching
    const withoutStub = cleaned.replace(/\s+\S+$/u, '');
    if (withoutStub.length < anchorLen) continue;
    const anchor = withoutStub.slice(-anchorLen);
    const idx = lowSource.indexOf(anchor.toLowerCase());
    if (idx === -1) continue;

    // Extend from the end of the matched anchor in source until the next sentence boundary
    const afterStart = idx + anchor.length;
    const rest = normSource.slice(afterStart, afterStart + 360);
    // Find first sentence end `. `, `! `, `? ` or end of string (avoid abbreviations like `т.д.`, `г.`, `см.`)
    const endMatch = rest.match(
      /^[\s\S]*?(?:(?<![А-Яа-я]\.[А-Яа-я])(?<!\b(?:т|см|г|гг|др|пр|мл|мг|кг|сут|мин|ч|с))[.!?])(?=\s+[А-ЯЁA-Z0-9«(]|$)/u,
    );
    if (!endMatch) continue;
    const tail = endMatch[0];
    if (tail.length > 260) continue;
    const completed = `${withoutStub}${tail}`.replace(/\s+/gu, ' ').trim();
    // Ensure balanced parentheses if cut inside parens
    const opens = (completed.match(/\(/gu) ?? []).length;
    const closes = (completed.match(/\)/gu) ?? []).length;
    if (opens === closes && completed.length >= cleaned.length) {
      return completed;
    }
  }
  return null;
}

/**
 * Fallback for non-verbatim paraphrased strings chopped mid-word by legacy GBNF:
 * trim back cleanly to the last complete sentence or closed clause boundary.
 */
function trimToCompleteClause(cut: string): string {
  let s = cut
    .replace(/[\u00ad…]+$/gu, '')
    .replace(/-$/u, '')
    .trim();
  // Drop any unclosed trailing parenthetical fragment like "(вскрытие флегмоны (абсцес"
  while ((s.match(/\(/gu) ?? []).length > (s.match(/\)/gu) ?? []).length) {
    const lastOpen = s.lastIndexOf('(');
    if (lastOpen < 20) break;
    s = s.slice(0, lastOpen).trim();
  }
  // Prefer trimming to last sentence boundary `.`/`!`/`?` if >= 50% of string survives
  const lastPeriod = Math.max(s.lastIndexOf('. '), s.lastIndexOf('! '), s.lastIndexOf('? '));
  if (lastPeriod >= Math.max(30, s.length * 0.45)) {
    return s.slice(0, lastPeriod + 1).trim();
  }
  // Otherwise trim to last semicolon or comma (dropping trailing incomplete clause)
  const lastSemi = s.lastIndexOf(';');
  if (lastSemi >= Math.max(25, s.length * 0.45)) {
    return s.slice(0, lastSemi).trim();
  }
  const lastComma = s.lastIndexOf(',');
  if (lastComma >= Math.max(25, s.length * 0.45)) {
    return s.slice(0, lastComma).trim();
  }
  // Last resort: drop only the trailing half-word + any dangling preposition/conjunction
  s = s.replace(/\s+\S+$/u, '').trim();
  s = s
    .replace(
      /(?:[,;:\-–—]|\s+(?:и|или|в|во|на|с|со|к|по|из|от|до|при|для|без|у|о|об|а|но|что|как|из-за))$/iu,
      '',
    )
    .trim();
  return s;
}

function loadKrSections(officialId: string): Map<string, string> {
  const repairedPath = join(REPAIRED_KR_DIR, `${officialId}.json`);
  const srcPath = existsSync(repairedPath) ? repairedPath : join(RAW_KR_DIR, `${officialId}.json`);
  const map = new Map<string, string>();
  if (!existsSync(srcPath)) return map;
  const raw = JSON.parse(readFileSync(srcPath, 'utf8')) as {
    obj?: { sections?: { id?: string; content?: string }[] };
  };
  for (const sec of raw.obj?.sections ?? []) {
    if (sec.id && sec.content) map.set(sec.id, stripHtml(sec.content));
  }
  return map;
}

const args = process.argv.slice(2);
let jsonlPath = 'data/build/kr-encoded/kr.jsonl';
let dryRun = false;
for (let i = 0; i < args.length; i += 1) {
  if (args[i] === '--in' && args[i + 1]) jsonlPath = args[++i] ?? jsonlPath;
  else if (args[i] === '--dry-run') dryRun = true;
}

const latest = new Map<string, Record<string, unknown>>();
for (const line of readFileSync(jsonlPath, 'utf8').split('\n')) {
  if (!line.trim()) continue;
  try {
    const obj = JSON.parse(line) as Record<string, unknown>;
    if (typeof obj['kr_id'] === 'string') latest.set(obj['kr_id'], obj);
  } catch {
    // skip
  }
}

let repairedRecords = 0;
let fixedDefs = 0;
let completedVerbatim = 0;
let trimmedCleanly = 0;
let softHyphensRemoved = 0;
const appended: string[] = [];
const now = new Date().toISOString();

for (const [krId, rec] of latest) {
  const origData = rec['data'] as Record<string, unknown> | undefined;
  if (!origData) continue;
  const officialId = String(rec['official_id'] ?? krId.replace(/^kr\.rf\./u, ''));
  const title = String(rec['title'] ?? officialId);

  let changed = false;
  let sectionsCache: Map<string, string> | null = null;
  const getSections = (): Map<string, string> => {
    if (!sectionsCache) sectionsCache = loadKrSections(officialId);
    return sectionsCache;
  };
  const allText = (): string => [...getSections().values()].join('\n');

  const nextData: Record<string, unknown> = structuredClone(origData);

  // 1. Definition
  const rawDef = typeof nextData['definition'] === 'string' ? nextData['definition'] : '';
  if (rawDef.includes('\u00ad')) softHyphensRemoved += 1;
  if (isLikelyCut(rawDef, 320)) {
    const officialDef = extractOfficialDefinition(getSections(), title);
    if (officialDef && officialDef !== rawDef) {
      nextData['definition'] = officialDef;
      fixedDefs += 1;
      changed = true;
    }
  } else if (rawDef.includes('\u00ad')) {
    nextData['definition'] = cleanSoftHyphens(rawDef);
    changed = true;
  }

  // 2. String array fields (legacy maxLength: 160)
  const arraySectionHints: Readonly<Record<string, readonly string[]>> = {
    epidemiology: ['doc_crat_info_1_3'],
    course_variants: ['doc_crat_info_1_5', 'doc_crat_info_1_6'],
    red_flags: ['doc_6', 'doc_3', 'doc_diag_2'],
    diagnostics: [
      'doc_diag_2',
      'doc_diag_2_1',
      'doc_diag_2_2',
      'doc_diag_2_3',
      'doc_diag_2_4',
      'doc_diag_2_5',
    ],
    non_drug: ['doc_3', 'doc_6'],
    rehabilitation: ['doc_4', 'doc_5'],
  };

  for (const [field, secIds] of Object.entries(arraySectionHints)) {
    const arr = nextData[field];
    if (!Array.isArray(arr)) continue;
    const updated = (arr as unknown[]).map((entry) => {
      if (typeof entry !== 'string') return entry;
      if (entry.includes('\u00ad')) softHyphensRemoved += 1;
      if (isLikelyCut(entry, 160)) {
        const secs = getSections();
        const pool =
          secIds
            .map((id) => secs.get(id) ?? '')
            .filter(Boolean)
            .join('\n') || allText();
        const exact = completeFromSource(entry, pool) ?? completeFromSource(entry, allText());
        if (exact) {
          completedVerbatim += 1;
          changed = true;
          return exact;
        }
        const trimmed = trimToCompleteClause(entry);
        if (trimmed !== entry) {
          trimmedCleanly += 1;
          changed = true;
          return trimmed;
        }
      } else if (entry.includes('\u00ad')) {
        changed = true;
        return cleanSoftHyphens(entry);
      }
      return entry;
    });
    nextData[field] = updated;
  }

  // 3. treatment_lines[].summary (legacy maxLength: 220)
  if (Array.isArray(nextData['treatment_lines'])) {
    const secs = () => getSections().get('doc_3') ?? allText();
    nextData['treatment_lines'] = (nextData['treatment_lines'] as Record<string, unknown>[]).map(
      (line) => {
        if (!line || typeof line !== 'object') return line;
        const summ = typeof line['summary'] === 'string' ? line['summary'] : '';
        if (summ.includes('\u00ad')) softHyphensRemoved += 1;
        if (isLikelyCut(summ, 220)) {
          const exact = completeFromSource(summ, secs()) ?? completeFromSource(summ, allText());
          if (exact) {
            completedVerbatim += 1;
            changed = true;
            return { ...line, summary: exact };
          }
          const trimmed = trimToCompleteClause(summ);
          if (trimmed !== summ) {
            trimmedCleanly += 1;
            changed = true;
            return { ...line, summary: trimmed };
          }
        } else if (summ.includes('\u00ad')) {
          changed = true;
          return { ...line, summary: cleanSoftHyphens(summ) };
        }
        return line;
      },
    );
  }

  if (changed) {
    repairedRecords += 1;
    appended.push(
      JSON.stringify({
        ...rec,
        encoded_at: now,
        truncation_repaired: true,
        data: nextData,
      }),
    );
  }
}

console.log(
  `[repair-kr-truncated-strings] Scanned ${latest.size} KR -> repaired ${repairedRecords} records ` +
    `(definitions=${fixedDefs}, verbatim_completed=${completedVerbatim}, clause_trimmed=${trimmedCleanly}, soft_hyphens=${softHyphensRemoved})`,
);

if (!dryRun && appended.length > 0) {
  appendFileSync(jsonlPath, `${appended.join('\n')}\n`, 'utf8');
  console.log(
    `[repair-kr-truncated-strings] Appended ${appended.length} repaired records to ${jsonlPath}`,
  );
}
