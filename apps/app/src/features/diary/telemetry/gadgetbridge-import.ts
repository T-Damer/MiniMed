/**
 * Offline-first local file importer for Gadgetbridge CSV/JSON exports (Xiaomi Smart Band /
 * Amazfit Band) and Signum `PassiveDailySummary` JSON backups.
 *
 * Privacy and scientific invariants:
 *   - Runs 100% locally in-memory without any network request or vendor cloud.
 *   - All timestamps are normalized to Unix epoch milliseconds.
 *   - Missing sensor channels stay `undefined` and are NEVER coerced to `0`.
 *   - Invalid HR sentinels (`0`, `255`, `< 25`, `> 220`, `NaN`) are discarded.
 *   - Budget wearable `RAW_KIND` sleep stages (`112`, `121`, `122`, `123`, `1`) are collapsed
 *     into uniform asleep intervals without emitting REM/Deep stages.
 *   - File contents and clinical telemetry values are NEVER logged.
 */
import type { PassiveDailySummary } from '@localmed/contracts';

import {
  aggregateRawHealthToDailySummaries,
  type RawHeartRateSample,
  type RawSleepSession,
  type RawStepInterval,
} from './health-plugin';
import {
  localDayStartMs,
  MS_PER_DAY,
  MS_PER_MINUTE,
  mergePassiveDailySummaries,
  parsePassiveDailySummary,
} from './passive-daily';

const MAX_IMPORT_BYTES = 15 * 1024 * 1024;
const MIN_UNIX_MS = 946_684_800_000; // 2000-01-01T00:00:00Z
const MAX_UNIX_MS = 4_102_444_800_000; // 2100-01-01T00:00:00Z
const UNIX_SECONDS_THRESHOLD = 100_000_000_000; // 1e11: < is Unix seconds, >= is Unix ms
const SLEEP_GAP_BRIDGE_MS = 15 * MS_PER_MINUTE;
const MAX_STEPS_PER_MINUTE = 200_000;

/**
 * Standard Gadgetbridge / Huami activity codes representing sleep.
 * All are treated uniformly as asleep (no REM/Deep stage output in v1).
 */
const SLEEP_RAW_KINDS = new Set<number>([1, 112, 121, 122, 123]);

/**
 * Wake or not-worn codes ignored for sleep detection.
 */
const IGNORED_SLEEP_RAW_KINDS = new Set<number>([0, 3, 4, 80, 83, 90, 96, 99, 115]);

/**
 * Codes indicating the wearable was NOT worn or invalid (excluded from `steps === 0` intervals).
 */
const NOT_WORN_RAW_KINDS = new Set<number>([-1, 0, 3, 4, 115, 255]);

export type PassiveTelemetryImportFormat = 'gadgetbridge_csv' | 'gadgetbridge_json' | 'signum_json';

export interface PassiveImportResult {
  readonly summaries: readonly PassiveDailySummary[];
  readonly format: PassiveTelemetryImportFormat;
  readonly sampleCount: number;
  readonly warnings: readonly string[];
}

export interface ParsePassiveTelemetryFileOptions {
  readonly tzOffsetMin: number;
  readonly nowMs: number;
  readonly defaultDeviceLabel?: string;
}

export class PassiveTelemetryImportError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'PassiveTelemetryImportError';
  }
}

interface ParsedSample {
  readonly atMs: number;
  readonly minuteStartMs: number;
  readonly steps?: number;
  readonly heartRate?: number;
  readonly rawKind?: number;
  readonly deviceLabel?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function pickField(row: Record<string, unknown>, keys: readonly string[]): unknown {
  for (const key of keys) {
    if (key in row && row[key] !== undefined) {
      return row[key];
    }
  }
  return undefined;
}

function cleanDeviceLabel(label: unknown): string | undefined {
  if (typeof label !== 'string') return undefined;
  const trimmed = label.trim();
  if (trimmed.length === 0) return undefined;
  return trimmed.slice(0, 80);
}

function cleanDeviceIdAsLabel(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (trimmed.length === 0 || /^\d+$/u.test(trimmed)) return undefined;
  return trimmed.slice(0, 80);
}

function normalizeTimestampMs(raw: unknown): number | undefined {
  let num: number;
  if (typeof raw === 'number') {
    num = raw;
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed.length === 0) return undefined;
    num = Number(trimmed);
  } else {
    return undefined;
  }
  if (!Number.isFinite(num) || num <= 0) return undefined;
  const ms = num < UNIX_SECONDS_THRESHOLD ? Math.round(num * 1000) : Math.round(num);
  if (ms < MIN_UNIX_MS || ms > MAX_UNIX_MS) return undefined;
  return ms;
}

function parseOptionalInt(raw: unknown): number | undefined {
  if (raw === undefined || raw === null) return undefined;
  let num: number;
  if (typeof raw === 'number') {
    num = raw;
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed.length === 0) return undefined;
    const lower = trimmed.toLowerCase();
    if (lower === 'null' || lower === 'undefined' || lower === 'nan') return undefined;
    num = Number(trimmed);
  } else {
    return undefined;
  }
  if (!Number.isFinite(num)) return undefined;
  return Math.trunc(num);
}

function parseOptionalSteps(raw: unknown): number | undefined {
  const value = parseOptionalInt(raw);
  if (value === undefined || value < 0 || value > MAX_STEPS_PER_MINUTE) return undefined;
  return value;
}

function parseOptionalHeartRate(raw: unknown): number | undefined {
  if (raw === undefined || raw === null) return undefined;
  let num: number;
  if (typeof raw === 'number') {
    num = raw;
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed.length === 0) return undefined;
    const lower = trimmed.toLowerCase();
    if (lower === 'null' || lower === 'undefined' || lower === 'nan') return undefined;
    num = Number(trimmed);
  } else {
    return undefined;
  }
  if (!Number.isFinite(num) || num === 0 || num === 255 || num < 25 || num > 220) {
    return undefined;
  }
  return num;
}

function isSleepRawKind(rawKind: number | undefined): boolean {
  if (rawKind === undefined || IGNORED_SLEEP_RAW_KINDS.has(rawKind)) return false;
  return SLEEP_RAW_KINDS.has(rawKind);
}

function isWornActivityRawKind(rawKind: number | undefined): boolean {
  if (rawKind === undefined || rawKind <= 0) return false;
  return !NOT_WORN_RAW_KINDS.has(rawKind) && !SLEEP_RAW_KINDS.has(rawKind);
}

function parseSignumSummaries(rawItems: readonly unknown[]): PassiveImportResult {
  if (rawItems.length === 0) {
    throw new PassiveTelemetryImportError('Файл не содержит записей пассивной телеметрии.');
  }
  const validated: PassiveDailySummary[] = [];
  for (const item of rawItems) {
    try {
      validated.push(parsePassiveDailySummary(item));
    } catch {
      throw new PassiveTelemetryImportError(
        'Одна или несколько сводок в файле Signum повреждены или некорректны.',
      );
    }
  }
  const summaries = mergePassiveDailySummaries([], validated);
  const warnings: string[] = [];
  if (summaries.length < validated.length) {
    warnings.push(
      `Объединены дублирующиеся или устаревшие дни: загружено ${summaries.length} из ${validated.length}.`,
    );
  }
  return {
    summaries,
    format: 'signum_json',
    sampleCount: rawItems.length,
    warnings,
  };
}

function parseGadgetbridgeJsonRows(rows: readonly unknown[]): {
  readonly samples: readonly ParsedSample[];
  readonly skippedRows: number;
  readonly detectedLabel: string | undefined;
} {
  const samples: ParsedSample[] = [];
  let skippedRows = 0;
  let detectedLabel: string | undefined;

  for (const row of rows) {
    if (!isRecord(row)) {
      skippedRows += 1;
      continue;
    }
    const atMs = normalizeTimestampMs(pickField(row, ['timestamp', 'TIMESTAMP', 'ts', 'TS']));
    if (atMs === undefined) {
      skippedRows += 1;
      continue;
    }

    const rowLabel =
      cleanDeviceLabel(pickField(row, ['deviceLabel', 'device', 'DEVICE_LABEL', 'DEVICE'])) ??
      cleanDeviceIdAsLabel(pickField(row, ['device_id', 'DEVICE_ID']));
    if (!detectedLabel && rowLabel) {
      detectedLabel = rowLabel;
    }

    const steps = parseOptionalSteps(pickField(row, ['steps', 'STEPS']));
    const heartRate = parseOptionalHeartRate(
      pickField(row, ['heart_rate', 'HEART_RATE', 'heartRate']),
    );
    const rawKind = parseOptionalInt(pickField(row, ['raw_kind', 'RAW_KIND', 'kind']));

    samples.push({
      atMs,
      minuteStartMs: Math.floor(atMs / MS_PER_MINUTE) * MS_PER_MINUTE,
      ...(steps !== undefined ? { steps } : {}),
      ...(heartRate !== undefined ? { heartRate } : {}),
      ...(rawKind !== undefined ? { rawKind } : {}),
      ...(rowLabel ? { deviceLabel: rowLabel } : {}),
    });
  }

  return { samples, skippedRows, detectedLabel };
}

function detectCsvDelimiter(headerLine: string): ',' | ';' {
  let commaCount = 0;
  let semiCount = 0;
  let inQuotes = false;
  for (let i = 0; i < headerLine.length; i += 1) {
    const ch = headerLine[i];
    if (ch === '"') {
      if (inQuotes && headerLine[i + 1] === '"') {
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (!inQuotes) {
      if (ch === ',') commaCount += 1;
      else if (ch === ';') semiCount += 1;
    }
  }
  return semiCount > commaCount ? ';' : ',';
}

function parseCsvRow(line: string, delimiter: ',' | ';'): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      fields.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

function findColumnIndex(headers: readonly string[], candidates: readonly string[]): number {
  for (const candidate of candidates) {
    const index = headers.indexOf(candidate);
    if (index !== -1) return index;
  }
  return -1;
}

function parseGadgetbridgeCsv(text: string): {
  readonly samples: readonly ParsedSample[];
  readonly skippedRows: number;
  readonly detectedLabel: string | undefined;
} {
  const lines = text.split(/\r\n|\n|\r/u).filter((line) => line.trim().length > 0);
  const headerLine = lines[0];
  if (!headerLine) {
    throw new PassiveTelemetryImportError('Файл пуст и не содержит заголовка CSV.');
  }

  const delimiter = detectCsvDelimiter(headerLine);
  const headers = parseCsvRow(headerLine, delimiter).map((col) => col.toLowerCase());

  const tsIdx = findColumnIndex(headers, ['timestamp']);
  if (tsIdx === -1) {
    throw new PassiveTelemetryImportError(
      'Неизвестный формат файла: в заголовке CSV не найдена колонка TIMESTAMP.',
    );
  }

  const stepsIdx = findColumnIndex(headers, ['steps']);
  const kindIdx = findColumnIndex(headers, ['raw_kind', 'kind']);
  const hrIdx = findColumnIndex(headers, ['heart_rate', 'heartrate']);
  const deviceLabelIdx = findColumnIndex(headers, ['device_label', 'device']);
  const deviceIdIdx = findColumnIndex(headers, ['device_id']);

  const samples: ParsedSample[] = [];
  let skippedRows = 0;
  let detectedLabel: string | undefined;

  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line) continue;
    const cols = parseCsvRow(line, delimiter);
    const atMs = normalizeTimestampMs(cols[tsIdx]);
    if (atMs === undefined) {
      skippedRows += 1;
      continue;
    }

    const rowLabel =
      (deviceLabelIdx !== -1 ? cleanDeviceLabel(cols[deviceLabelIdx]) : undefined) ??
      (deviceIdIdx !== -1 ? cleanDeviceIdAsLabel(cols[deviceIdIdx]) : undefined);
    if (!detectedLabel && rowLabel) {
      detectedLabel = rowLabel;
    }

    const steps = stepsIdx !== -1 ? parseOptionalSteps(cols[stepsIdx]) : undefined;
    const rawKind = kindIdx !== -1 ? parseOptionalInt(cols[kindIdx]) : undefined;
    const heartRate = hrIdx !== -1 ? parseOptionalHeartRate(cols[hrIdx]) : undefined;

    samples.push({
      atMs,
      minuteStartMs: Math.floor(atMs / MS_PER_MINUTE) * MS_PER_MINUTE,
      ...(steps !== undefined ? { steps } : {}),
      ...(heartRate !== undefined ? { heartRate } : {}),
      ...(rawKind !== undefined ? { rawKind } : {}),
      ...(rowLabel ? { deviceLabel: rowLabel } : {}),
    });
  }

  return { samples, skippedRows, detectedLabel };
}

function aggregateGadgetbridgeSamples(
  samples: readonly ParsedSample[],
  skippedRows: number,
  detectedLabel: string | undefined,
  format: 'gadgetbridge_csv' | 'gadgetbridge_json',
  options: ParsePassiveTelemetryFileOptions,
): PassiveImportResult {
  if (samples.length === 0) {
    throw new PassiveTelemetryImportError(
      'В файле не найдено корректных записей телеметрии с временными метками.',
    );
  }

  const tzOffsetMin = Number.isFinite(options.tzOffsetMin)
    ? Math.max(-720, Math.min(840, Math.trunc(options.tzOffsetMin)))
    : 0;
  const nowMs = Number.isFinite(options.nowMs) ? Math.round(options.nowMs) : Date.now();
  const deviceLabel =
    cleanDeviceLabel(detectedLabel) ??
    cleanDeviceLabel(options.defaultDeviceLabel) ??
    'Gadgetbridge';

  const asleepMinutes = new Set<number>();
  const stepBuckets = new Map<number, number>();
  const hrByTimestamp = new Map<number, number>();
  let minAtMs = Number.POSITIVE_INFINITY;
  let maxAtMs = Number.NEGATIVE_INFINITY;

  for (const sample of samples) {
    if (sample.atMs < minAtMs) minAtMs = sample.atMs;
    if (sample.atMs > maxAtMs) maxAtMs = sample.atMs;

    if (isSleepRawKind(sample.rawKind)) {
      asleepMinutes.add(sample.minuteStartMs);
    }

    if (sample.steps !== undefined) {
      const shouldIncludeSteps =
        sample.steps > 0 || (sample.steps === 0 && isWornActivityRawKind(sample.rawKind));
      if (shouldIncludeSteps) {
        const prevSteps = stepBuckets.get(sample.minuteStartMs);
        stepBuckets.set(
          sample.minuteStartMs,
          prevSteps !== undefined ? Math.max(prevSteps, sample.steps) : sample.steps,
        );
      }
    }

    if (sample.heartRate !== undefined) {
      hrByTimestamp.set(sample.atMs, sample.heartRate);
    }
  }

  const sortedAsleepMinutes = [...asleepMinutes].toSorted((a, b) => a - b);
  const sleepSessions: RawSleepSession[] = [];
  let sessionStartMs: number | undefined;
  let sessionEndMs: number | undefined;

  for (const minuteStartMs of sortedAsleepMinutes) {
    const minuteEndMs = minuteStartMs + MS_PER_MINUTE;
    if (sessionStartMs === undefined || sessionEndMs === undefined) {
      sessionStartMs = minuteStartMs;
      sessionEndMs = minuteEndMs;
      continue;
    }
    if (minuteStartMs - sessionEndMs <= SLEEP_GAP_BRIDGE_MS) {
      sessionEndMs = minuteEndMs;
    } else {
      sleepSessions.push({
        startMs: sessionStartMs,
        endMs: sessionEndMs,
        wearable: true,
        deviceLabel,
      });
      sessionStartMs = minuteStartMs;
      sessionEndMs = minuteEndMs;
    }
  }
  if (sessionStartMs !== undefined && sessionEndMs !== undefined) {
    sleepSessions.push({
      startMs: sessionStartMs,
      endMs: sessionEndMs,
      wearable: true,
      deviceLabel,
    });
  }

  const stepIntervals: RawStepInterval[] = [];
  for (const [minuteStartMs, steps] of [...stepBuckets.entries()].toSorted((a, b) => a[0] - b[0])) {
    stepIntervals.push({
      startMs: minuteStartMs,
      endMs: minuteStartMs + MS_PER_MINUTE,
      steps,
      wearable: true,
      deviceLabel,
    });
  }

  const heartRateSamples: RawHeartRateSample[] = [];
  for (const [atMs, bpm] of [...hrByTimestamp.entries()].toSorted((a, b) => a[0] - b[0])) {
    const minuteStartMs = Math.floor(atMs / MS_PER_MINUTE) * MS_PER_MINUTE;
    const duringSleep = asleepMinutes.has(minuteStartMs);
    heartRateSamples.push({
      atMs,
      bpm,
      ...(duringSleep ? { duringSleep: true } : {}),
      wearable: true,
      deviceLabel,
    });
  }

  const fromMs = localDayStartMs(minAtMs, tzOffsetMin);
  const toMs = localDayStartMs(maxAtMs, tzOffsetMin) + MS_PER_DAY;

  const aggregated = aggregateRawHealthToDailySummaries({
    raw: {
      source: 'health_connect',
      sleepSessions,
      stepIntervals,
      heartRateSamples,
    },
    fromMs,
    toMs,
    tzOffsetMin,
    nowMs,
  });

  const revalidated = aggregated.map((summary) =>
    parsePassiveDailySummary({
      ...summary,
      source: 'gadgetbridge_import',
      wearableConnected: true,
      deviceLabel,
    }),
  );

  const summaries = mergePassiveDailySummaries([], revalidated);
  const warnings: string[] = [];
  if (skippedRows > 0) {
    warnings.push(`Пропущено строк с некорректным временем: ${skippedRows}.`);
  }
  if (summaries.length === 0) {
    warnings.push('В файле не найдено валидных данных сна, шагов или пульса.');
  }

  return {
    summaries,
    format,
    sampleCount: samples.length,
    warnings,
  };
}

/**
 * Purely parses and validates a local Gadgetbridge CSV/JSON export or Signum JSON backup into
 * `PassiveDailySummary[]` without network requests or side effects.
 */
export function parsePassiveTelemetryFile(
  content: string,
  options: ParsePassiveTelemetryFileOptions,
): PassiveImportResult {
  if (typeof content !== 'string') {
    throw new PassiveTelemetryImportError('Содержимое файла должно быть текстом.');
  }
  if (
    content.length > MAX_IMPORT_BYTES ||
    new TextEncoder().encode(content).byteLength > MAX_IMPORT_BYTES
  ) {
    throw new PassiveTelemetryImportError('Файл слишком большой (максимум 15 МиБ).');
  }

  const stripped = content.startsWith('\uFEFF') ? content.slice(1) : content;
  const trimmed = stripped.trim();
  if (trimmed.length === 0) {
    throw new PassiveTelemetryImportError('Файл пуст и не содержит данных телеметрии.');
  }

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      throw new PassiveTelemetryImportError('Не удалось разобрать JSON-файл телеметрии.');
    }

    if (isRecord(parsed)) {
      const passiveDaily = pickField(parsed, ['passiveDaily']);
      if (Array.isArray(passiveDaily)) {
        return parseSignumSummaries(passiveDaily);
      }
      throw new PassiveTelemetryImportError('Неизвестная структура JSON-файла телеметрии.');
    }

    if (!Array.isArray(parsed)) {
      throw new PassiveTelemetryImportError('Неизвестная структура JSON-файла телеметрии.');
    }

    if (parsed.length === 0) {
      throw new PassiveTelemetryImportError('Файл не содержит записей телеметрии.');
    }

    const looksLikeSignum = parsed.some(
      (item) => isRecord(item) && pickField(item, ['kind']) === 'passive_daily',
    );
    if (looksLikeSignum) {
      return parseSignumSummaries(parsed);
    }

    const { samples, skippedRows, detectedLabel } = parseGadgetbridgeJsonRows(parsed);
    return aggregateGadgetbridgeSamples(
      samples,
      skippedRows,
      detectedLabel,
      'gadgetbridge_json',
      options,
    );
  }

  const { samples, skippedRows, detectedLabel } = parseGadgetbridgeCsv(trimmed);
  return aggregateGadgetbridgeSamples(
    samples,
    skippedRows,
    detectedLabel,
    'gadgetbridge_csv',
    options,
  );
}
