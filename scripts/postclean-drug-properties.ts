#!/usr/bin/env bun
/**
 * Deterministic post-cleaner for `data/build/drug-properties-inkling/drugs.jsonl`.
 *
 * Safe to run ONLY when `encode-all-drugs.ts` is not actively writing to `drugs.jsonl`.
 * What it fixes deterministically (zero LLM calls, preserves raw provenance):
 *   1. Deduplicates append-only records by `doc_id::source_checksum` (highest `schema_version`,
 *      then non-error, then latest line wins).
 *   2. Normalizes `route`: `'sc'` -> `'subcutaneous'`, and fixes misclassified `'sublingual'` ->
 *      `'subcutaneous'` whenever `dosage_form` / `meta_dosage_form` clearly indicates subcutaneous
 *      administration (`подкожн` / `п/к` / `шприц-ручк`) and not sublingual.
 *   3. Clears non-antidote noise in `overdose_antidote` (`"нет специфического антидота"`,
 *      `"симптоматическое лечение"`, `"промывание желудка"`, `"активированный уголь"`, etc. -> `null`).
 *   4. Re-evaluates `verification` against the source Markdown file using unit-conversion-aware
 *      number matching (months->30d, years->365d, weeks->7d/168h, freq/day->interval_h) without
 *      modifying extracted clinical numbers.
 *   5. Atomically replaces `drugs.jsonl` and writes `postclean-report.json`.
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

interface DrugRecord {
  schema_version?: number;
  doc_id?: string;
  tier?: number;
  source_path?: string;
  source_checksum?: string;
  meta_dosage_form?: string | null;
  parse_error?: string | null;
  data?: Record<string, unknown> | null;
  verification?: {
    json_valid: boolean;
    total_numbers: number;
    verified_numbers: number;
    unverified_numbers: { path: string; value: number }[];
    sanity_warnings: string[];
    number_match_pct: number;
    status: 'verified' | 'needs_review' | 'error';
  };
  [key: string]: unknown;
}

const NON_ANTIDOTE_NOISE =
  /^(?:нет\s+специфического|специфическ\w*\s+антидот\w*\s+(?:не\s+извест|отсутству|нет)|отсутствует|симптоматическ|поддерживающ|промывание\s+желудка|активированн\w+\s+уголь|молоко\s+или)/iu;

const SUBCUTANEOUS_FORM_RE = /(?:подкож|п\/к|шприц-ручк|для\s+подкожного)/iu;
const SUBLINGUAL_FORM_RE = /(?:подъязыч|сублингв|под\s+язык|рассасыв)/iu;

function collectNumbers(
  value: unknown,
  pathPrefix = '',
  out: { path: string; num: number }[] = [],
): { path: string; num: number }[] {
  if (typeof value === 'number' && Number.isFinite(value)) {
    if (!pathPrefix.endsWith('.step') && !pathPrefix.startsWith('preg_avoid_tri[')) {
      out.push({ path: pathPrefix, num: value });
    }
  } else if (Array.isArray(value)) {
    for (let idx = 0; idx < value.length; idx += 1) {
      collectNumbers(value[idx], `${pathPrefix}[${idx}]`, out);
    }
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (k === 'doc_flaws') continue;
      collectNumbers(v, pathPrefix ? `${pathPrefix}.${k}` : k, out);
    }
  }
  return out;
}

function buildSourceNumberSet(sourceText: string): Set<number> {
  const nums = new Set<number>();
  const matches = sourceText.matchAll(
    /(?<![A-Za-zА-Яа-я0-9])(\d{1,3}(?:[\s\u00a0]\d{3})+|\d+(?:[.,]\d+)?)(?![A-Za-zА-Яа-я0-9])/gu,
  );
  for (const m of matches) {
    const raw = m[1];
    if (!raw) continue;
    const normalized = raw.replaceAll(/[\s\u00a0]/gu, '').replace(',', '.');
    const n = Number(normalized);
    if (!Number.isFinite(n)) continue;
    nums.add(n);
    if (n > 0 && n <= 10) nums.add(Number((n * 1000).toFixed(4)));
    if (n >= 100 && n % 10 === 0) nums.add(Number((n / 1000).toFixed(4)));
    if (n >= 1 && n <= 12) {
      nums.add(n * 7);
      nums.add(n * 168);
      nums.add(n * 30);
      nums.add(n * 31);
      nums.add(n * 365);
      nums.add(n * 360);
    }
    if (n === 1 || n === 2 || n === 3 || n === 4 || n === 6 || n === 8 || n === 12 || n === 24) {
      nums.add(24 / n);
    }
  }
  if (/\bодин\s+раз|\bоднократно|\b1\s*раз/iu.test(sourceText)) {
    nums.add(1);
    nums.add(24);
  }
  if (/\bдва\s+раза|\bдвукратно|\bдважды|\b2\s*раза/iu.test(sourceText)) {
    nums.add(2);
    nums.add(12);
  }
  if (/\bтри\s+раза|\bтрехкратно|\bтрижды|\b3\s*раза/iu.test(sourceText)) {
    nums.add(3);
    nums.add(8);
  }
  if (/\bчетыре\s+раза|\bчетырехкратно|\b4\s*раза/iu.test(sourceText)) {
    nums.add(4);
    nums.add(6);
  }
  if (/\bнедел/iu.test(sourceText)) {
    nums.add(7);
    nums.add(14);
    nums.add(168);
  }
  if (/\bмесяц/iu.test(sourceText)) {
    nums.add(30);
    nums.add(31);
  }
  if (/\bполгода|\bполугод/iu.test(sourceText)) nums.add(180);
  if (/\bгод\b|\bгода\b|\bлет\b/iu.test(sourceText)) {
    nums.add(365);
    nums.add(360);
  }
  if (/\bсут(?:ки|ок|очн)/iu.test(sourceText)) nums.add(24);
  return nums;
}

function checkClinicalSanity(parsed: Record<string, unknown>): string[] {
  const warnings: string[] = [];
  const route = parsed['route'];
  const regimens = Array.isArray(parsed['regimens']) ? parsed['regimens'] : [];
  for (let i = 0; i < regimens.length; i += 1) {
    const r = regimens[i] as Record<string, unknown>;
    if (!r || typeof r !== 'object') continue;
    const pairs: readonly [string, string][] = [
      ['d_min', 'd_max'],
      ['freq_min', 'freq_max'],
      ['age_min_y', 'age_max_y'],
      ['dur_min_d', 'dur_max_d'],
    ];
    for (const [lo, hi] of pairs) {
      if (typeof r[lo] === 'number' && typeof r[hi] === 'number' && r[lo] > r[hi]) {
        warnings.push(`regimens[${i}].${lo}(${r[lo]})>${hi}(${r[hi]})`);
      }
    }
    if (
      (route === 'iv' || route === 'im' || route === 'sc' || route === 'subcutaneous') &&
      (r['u'] === 'drops' || r['max_day_u'] === 'drops')
    ) {
      warnings.push(`regimens[${i}]:drops_on_${String(route)}`);
    }
  }
  const ivProtocols = Array.isArray(parsed['iv_protocols']) ? parsed['iv_protocols'] : [];
  for (let i = 0; i < ivProtocols.length; i += 1) {
    const iv = ivProtocols[i] as Record<string, unknown>;
    if (!iv || typeof iv !== 'object') continue;
    const ivPairs: readonly [string, string][] = [
      ['vol_ml_min', 'vol_ml_max'],
      ['rate_min', 'rate_max'],
      ['dur_min_m', 'dur_max_m'],
    ];
    for (const [lo, hi] of ivPairs) {
      if (typeof iv[lo] === 'number' && typeof iv[hi] === 'number' && iv[lo] > iv[hi]) {
        warnings.push(`iv_protocols[${i}].${lo}(${iv[lo]})>${hi}(${iv[hi]})`);
      }
    }
  }
  return warnings;
}

function preferRecord(existing: DrugRecord, incoming: DrugRecord): boolean {
  const vOld = existing.schema_version ?? 1;
  const vNew = incoming.schema_version ?? 1;
  if (vNew !== vOld) return vNew > vOld;
  const errOld = existing.verification?.status === 'error' || Boolean(existing.parse_error);
  const errNew = incoming.verification?.status === 'error' || Boolean(incoming.parse_error);
  if (errOld !== errNew) return !errNew;
  return true;
}

function main(): void {
  const argv = process.argv.slice(2);
  let dir = 'data/build/drug-properties-inkling';
  let dryRun = false;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--dir' && argv[i + 1]) dir = argv[++i] ?? dir;
    else if (argv[i] === '--dry-run') dryRun = true;
  }

  const drugsPath = join(dir, 'drugs.jsonl');
  if (!existsSync(drugsPath)) {
    throw new Error(`drugs.jsonl not found at ${drugsPath}`);
  }

  const rawLines = readFileSync(drugsPath, 'utf8')
    .split('\n')
    .filter((l) => l.trim().length > 0);
  const byKey = new Map<string, DrugRecord>();
  let parseSkipped = 0;

  for (const line of rawLines) {
    try {
      const rec = JSON.parse(line) as DrugRecord;
      if (!rec.doc_id) continue;
      const key = `${rec.doc_id}::${rec.source_checksum ?? ''}`;
      const prev = byKey.get(key);
      if (!prev || preferRecord(prev, rec)) {
        byKey.set(key, rec);
      }
    } catch {
      parseSkipped += 1;
    }
  }

  let routeScNormalized = 0;
  let routeSublingualFixed = 0;
  let antidoteNoiseCleared = 0;
  let verifiedBefore = 0;
  let verifiedAfter = 0;
  let needsReviewAfter = 0;
  let errorAfter = 0;
  let v1Remaining = 0;
  let v3Count = 0;

  const cleanedLines: string[] = [];

  for (const rec of byKey.values()) {
    if (rec.verification?.status === 'verified') verifiedBefore += 1;
    const sv = rec.schema_version ?? 1;
    if (sv >= 3) v3Count += 1;
    else v1Remaining += 1;

    const data = rec.data;
    if (data && typeof data === 'object') {
      const formText = `${String(data['dosage_form'] ?? '')} ${String(rec.meta_dosage_form ?? '')}`;
      if (data['route'] === 'sc') {
        data['route'] = 'subcutaneous';
        routeScNormalized += 1;
      } else if (
        data['route'] === 'sublingual' &&
        SUBCUTANEOUS_FORM_RE.test(formText) &&
        !SUBLINGUAL_FORM_RE.test(formText)
      ) {
        data['route'] = 'subcutaneous';
        routeSublingualFixed += 1;
      }

      const ant = data['overdose_antidote'];
      if (typeof ant === 'string' && NON_ANTIDOTE_NOISE.test(ant.trim())) {
        data['overdose_antidote'] = null;
        antidoteNoiseCleared += 1;
      }

      if (Array.isArray(data['stages'])) {
        for (const stage of data['stages']) {
          if (
            stage &&
            typeof stage === 'object' &&
            (stage as Record<string, unknown>)['route'] === 'sc'
          ) {
            (stage as Record<string, unknown>)['route'] = 'subcutaneous';
          }
        }
      }

      // Re-verify numbers with improved unit-conversion awareness if source Markdown exists.
      if (rec.source_path && rec.verification?.json_valid) {
        const absSource = resolve(process.cwd(), rec.source_path);
        if (existsSync(absSource)) {
          const sourceText = readFileSync(absSource, 'utf8');
          const sourceNums = buildSourceNumberSet(sourceText);
          const extracted = collectNumbers(data);
          const unverified: { path: string; value: number }[] = [];
          for (const item of extracted) {
            if (!sourceNums.has(item.num)) {
              unverified.push({ path: item.path, value: item.num });
            }
          }
          const sanityWarnings = checkClinicalSanity(data);
          const total = extracted.length;
          const verified = total - unverified.length;
          const pct = total === 0 ? 100 : Number(((verified / total) * 100).toFixed(1));
          rec.verification = {
            json_valid: true,
            total_numbers: total,
            verified_numbers: verified,
            unverified_numbers: unverified,
            sanity_warnings: sanityWarnings,
            number_match_pct: pct,
            status:
              unverified.length === 0 && sanityWarnings.length === 0 ? 'verified' : 'needs_review',
          };
        }
      }
    }

    const finalStatus = rec.verification?.status ?? 'error';
    if (finalStatus === 'verified') verifiedAfter += 1;
    else if (finalStatus === 'needs_review') needsReviewAfter += 1;
    else errorAfter += 1;

    cleanedLines.push(JSON.stringify(rec));
  }

  const report = {
    at: new Date().toISOString(),
    dry_run: dryRun,
    input_lines: rawLines.length,
    parse_skipped: parseSkipped,
    unique_records: byKey.size,
    duplicates_removed: rawLines.length - parseSkipped - byKey.size,
    v3_records: v3Count,
    v1_v2_remaining: v1Remaining,
    route_sc_to_subcutaneous: routeScNormalized,
    route_sublingual_fixed_to_subcutaneous: routeSublingualFixed,
    antidote_noise_cleared: antidoteNoiseCleared,
    verified_before: verifiedBefore,
    verified_after: verifiedAfter,
    needs_review_after: needsReviewAfter,
    errors_after: errorAfter,
  };

  if (!dryRun) {
    const tmpPath = `${drugsPath}.clean.tmp`;
    writeFileSync(tmpPath, `${cleanedLines.join('\n')}\n`, 'utf8');
    renameSync(tmpPath, drugsPath);
    writeFileSync(
      join(dir, 'postclean-report.json'),
      `${JSON.stringify(report, null, 2)}\n`,
      'utf8',
    );
  }

  console.log(JSON.stringify(report, null, 2));
}

main();
