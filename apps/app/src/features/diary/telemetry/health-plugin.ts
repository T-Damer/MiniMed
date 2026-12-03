/**
 * Capacitor native bridge and pure aggregation layer for passive health telemetry
 * (Android Health Connect, Apple HealthKit, and graceful Web/PWA fallback).
 *
 * Privacy and scientific invariants:
 *   - All timestamps are Unix epoch milliseconds (never string dates).
 *   - Missing sensor channels stay `undefined` (never coerced to `0`).
 *   - Explicit `steps: 0` on a valid step interval is preserved as `0`.
 *   - Sleep sessions attribute to the local day of wake time (`endMs`), merge adjacent
 *     fragments within a 90-minute gap, and never store REM/Deep stages.
 *   - Every emitted `PassiveDailySummary` is validated via `parsePassiveDailySummary`
 *     and merged idempotently via `mergePassiveDailySummaries`.
 *   - Raw clinical or telemetry samples are NEVER logged.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';
import type {
  PassiveActivitySummary,
  PassiveCardioSummary,
  PassiveDailySummary,
  PassiveIntradayDay,
  PassiveSleepSummary,
} from '@localmed/contracts';

import {
  localDayStartMs,
  MS_PER_DAY,
  MS_PER_MINUTE,
  mergePassiveDailySummaries,
  parsePassiveDailySummary,
} from './passive-daily';
import { aggregateRawTelemetryToIntradayDays } from './passive-intraday';

export type TelemetryPlatformStatus =
  | 'available'
  | 'install_required'
  | 'permission_required'
  | 'pwa_fallback'
  | 'unsupported';

export type BackgroundSyncDiagnosticStatus =
  | 'ok'
  | 'cached_only'
  | 'background_permission_denied'
  | 'permission_denied'
  | 'upload_failed'
  | 'auth_expired'
  | 'epoch_rotated'
  | 'unavailable'
  | 'error';

export interface HealthTelemetryStatus {
  readonly status: TelemetryPlatformStatus;
  readonly source: 'health_connect' | 'apple_health' | 'phone_steps' | 'none';
  readonly grantedPermissions: readonly string[];
  readonly message?: string;
  /** Android Health Connect supports `READ_HEALTH_DATA_IN_BACKGROUND` on this device. */
  readonly backgroundReadSupported?: boolean;
  /** `READ_HEALTH_DATA_IN_BACKGROUND` has been granted by the user. */
  readonly backgroundReadGranted?: boolean;
  /** Native worker holds E2EE credentials for closed-app delivery. */
  readonly backgroundUploadConfigured?: boolean;
  /** Latest outcome recorded by the periodic Android background worker. */
  readonly lastBackgroundStatus?: BackgroundSyncDiagnosticStatus;
  /** Unix ms of the latest successful background Health Connect read. */
  readonly lastBackgroundSyncAtMs?: number;
  /** Unix ms of the latest successful closed-app E2EE upload to the diary relay. */
  readonly lastBackgroundUploadAtMs?: number;
  /** Locally detected wearable companion apps (Android `<queries>`, zero extra permissions). */
  readonly wearableDetected?: boolean;
  readonly detectedWearableApps?: readonly string[];
}

export interface BackgroundTelemetryUploadConfig {
  readonly apiBase: string;
  readonly patientId: string;
  readonly deviceId: string;
  readonly token: string;
  readonly epoch: number;
  readonly dataKey: string;
  readonly signKeyPkcs8: string;
  readonly cursor: number;
  readonly revs: Readonly<Record<string, number>>;
}

export interface RawSleepSession {
  readonly startMs: number;
  readonly endMs: number;
  readonly durationMin?: number;
  readonly awakenings?: number;
  readonly sourceApp?: string;
  readonly wearable?: boolean;
  readonly deviceLabel?: string;
}

export interface RawStepInterval {
  readonly startMs: number;
  readonly endMs: number;
  readonly steps: number;
  readonly activeMinutes?: number;
  readonly sourceApp?: string;
  readonly wearable?: boolean;
  readonly deviceLabel?: string;
}

export interface RawHeartRateSample {
  readonly atMs: number;
  readonly bpm: number;
  readonly duringSleep?: boolean;
  readonly resting?: boolean;
  readonly sourceApp?: string;
  readonly wearable?: boolean;
  readonly deviceLabel?: string;
}

export interface RawWorkoutInterval {
  readonly startMs: number;
  readonly endMs: number;
  readonly sourceApp?: string;
}

export interface RawBloodPressureSample {
  readonly atMs: number;
  readonly systolic: number;
  readonly diastolic: number;
  readonly sourceApp?: string;
}

export interface RawHealthReadResult {
  readonly source: 'health_connect' | 'apple_health' | 'phone_steps';
  readonly sleepSessions: readonly RawSleepSession[];
  readonly stepIntervals: readonly RawStepInterval[];
  readonly heartRateSamples: readonly RawHeartRateSample[];
  readonly workouts?: readonly RawWorkoutInterval[];
  readonly bloodPressureSamples?: readonly RawBloodPressureSample[];
}

export interface CachedRawTelemetryResult extends Partial<RawHealthReadResult> {
  readonly hasCached: boolean;
  readonly cachedAtMs?: number;
}

export interface LocalMedHealthTelemetryPlugin {
  getStatus(): Promise<HealthTelemetryStatus>;
  requestPermissions(): Promise<HealthTelemetryStatus>;
  readRawTelemetry(options: {
    readonly fromMs: number;
    readonly toMs: number;
  }): Promise<RawHealthReadResult & { readonly status?: TelemetryPlatformStatus }>;
  scheduleBackgroundSync?(): Promise<{ readonly scheduled: boolean }>;
  cancelBackgroundSync?(): Promise<{ readonly cancelled: boolean }>;
  configureBackgroundUpload?(
    config: BackgroundTelemetryUploadConfig,
  ): Promise<{ readonly configured: boolean }>;
  clearBackgroundUpload?(): Promise<{ readonly cleared: boolean }>;
  consumeCachedTelemetry?(): Promise<CachedRawTelemetryResult>;
}

const webFallbackPlugin: LocalMedHealthTelemetryPlugin = {
  async getStatus() {
    return {
      status: 'pwa_fallback',
      source: 'none',
      grantedPermissions: [],
    };
  },
  async requestPermissions() {
    return {
      status: 'pwa_fallback',
      source: 'none',
      grantedPermissions: [],
    };
  },
  async readRawTelemetry() {
    return {
      source: 'phone_steps',
      sleepSessions: [],
      stepIntervals: [],
      heartRateSamples: [],
    };
  },
  async scheduleBackgroundSync() {
    return { scheduled: false };
  },
  async cancelBackgroundSync() {
    return { cancelled: false };
  },
  async configureBackgroundUpload() {
    return { configured: false };
  },
  async clearBackgroundUpload() {
    return { cleared: true };
  },
  async consumeCachedTelemetry() {
    return { hasCached: false };
  },
};

export const LocalMedHealthTelemetry = registerPlugin<LocalMedHealthTelemetryPlugin>(
  'LocalMedHealthTelemetry',
  {
    web: () => Promise.resolve(webFallbackPlugin),
  },
);

const MIN_UNIX_MS = 946_684_800_000;
const MAX_UNIX_MS = 4_102_444_800_000;
const NIGHT_WINDOW_MS = 5 * 3_600_000;
const SLEEP_MERGE_GAP_MS = 90 * MS_PER_MINUTE;
const MIN_MAIN_SLEEP_MIN = 60;
const MAX_DAILY_STEPS = 200_000;
const MAX_NIGHT_STEPS = 50_000;
const MAX_ACTIVE_MINUTES = 1440;
const MAX_AWAKENINGS = 200;
const PHONE_COVERAGE_FULL_MS = 8 * 3_600_000;

const KNOWN_WEARABLE_PATTERNS: readonly RegExp[] = [
  /mi\s*fitness/i,
  /xiaomi/i,
  /zepp/i,
  /amazfit/i,
  /huami/i,
  /garmin/i,
  /samsung\s*health/i,
  /shealth/i,
  /apple\s*watch/i,
  /\bwatch\b/i,
  /fitbit/i,
  /polar/i,
  /oura/i,
  /whoop/i,
  /withings/i,
  /huawei\s*health/i,
  /coros/i,
  /suunto/i,
  /gadgetbridge/i,
  /wearos/i,
  /mi\s*band/i,
];

function isKnownWearableText(value: string | undefined): boolean {
  if (!value) return false;
  return KNOWN_WEARABLE_PATTERNS.some((pattern) => pattern.test(value));
}

function isValidUnixMs(value: number): boolean {
  return Number.isFinite(value) && value >= MIN_UNIX_MS && value <= MAX_UNIX_MS;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function cleanDeviceLabel(label: string | undefined): string | undefined {
  if (!label) return undefined;
  const trimmed = label.trim();
  if (trimmed.length === 0) return undefined;
  return trimmed.slice(0, 80);
}

function computeMedian(values: readonly number[]): number | undefined {
  if (values.length === 0) return undefined;
  const sorted = [...values].toSorted((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  const left = sorted[mid - 1];
  const right = sorted[mid];
  return left !== undefined && right !== undefined ? (left + right) / 2 : undefined;
}

function computeMean(values: readonly number[]): number | undefined {
  if (values.length === 0) return undefined;
  let sum = 0;
  for (const value of values) sum += value;
  return sum / values.length;
}

function fallbackStatusForError(): HealthTelemetryStatus {
  return Capacitor.isNativePlatform()
    ? { status: 'unsupported', source: 'none', grantedPermissions: [] }
    : { status: 'pwa_fallback', source: 'none', grantedPermissions: [] };
}

export async function getHealthTelemetryStatus(
  plugin: LocalMedHealthTelemetryPlugin = LocalMedHealthTelemetry,
): Promise<HealthTelemetryStatus> {
  try {
    return await plugin.getStatus();
  } catch {
    return fallbackStatusForError();
  }
}

export async function requestHealthTelemetryPermissions(
  plugin: LocalMedHealthTelemetryPlugin = LocalMedHealthTelemetry,
): Promise<HealthTelemetryStatus> {
  try {
    return await plugin.requestPermissions();
  } catch {
    return fallbackStatusForError();
  }
}

export interface ReadPassiveDailyTelemetryOptions {
  readonly fromMs: number;
  readonly toMs: number;
  readonly tzOffsetMin: number;
  readonly nowMs?: number;
  readonly plugin?: LocalMedHealthTelemetryPlugin;
}

export async function readPassiveDailyTelemetry(
  options: ReadPassiveDailyTelemetryOptions,
): Promise<{
  readonly status: TelemetryPlatformStatus;
  readonly summaries: readonly PassiveDailySummary[];
  readonly intradayDays: readonly PassiveIntradayDay[];
}> {
  const plugin = options.plugin ?? LocalMedHealthTelemetry;
  const nowMs = options.nowMs ?? Date.now();
  const statusResult = await getHealthTelemetryStatus(plugin);
  if (statusResult.status !== 'available') {
    return { status: statusResult.status, summaries: [], intradayDays: [] };
  }
  try {
    const raw = await plugin.readRawTelemetry({
      fromMs: options.fromMs,
      toMs: options.toMs,
    });
    if (raw.status && raw.status !== 'available') {
      return { status: raw.status, summaries: [], intradayDays: [] };
    }
    const summaries = aggregateRawHealthToDailySummaries({
      raw,
      fromMs: options.fromMs,
      toMs: options.toMs,
      tzOffsetMin: options.tzOffsetMin,
      nowMs,
    });
    const intradayDays = aggregateRawTelemetryToIntradayDays({
      source: raw.source,
      heartRateSamples: raw.heartRateSamples,
      workouts: raw.workouts,
      sleepSessions: raw.sleepSessions,
      bloodPressureSamples: raw.bloodPressureSamples,
      tzOffsetMin: options.tzOffsetMin,
      capturedAtMs: nowMs,
    });
    return { status: 'available', summaries, intradayDays };
  } catch {
    return { status: fallbackStatusForError().status, summaries: [], intradayDays: [] };
  }
}

interface MergedSleepPeriod {
  readonly onsetMs: number;
  readonly wakeMs: number;
  readonly durationMin: number;
  readonly inBedMin: number;
  readonly awakenings?: number;
  readonly wearable: boolean;
  readonly deviceLabel?: string;
}

interface ValidSleepFragment {
  readonly startMs: number;
  readonly endMs: number;
  readonly durationMin?: number;
  readonly awakenings?: number;
  readonly sourceApp?: string;
  readonly wearable?: boolean;
  readonly deviceLabel?: string;
}

function mergeSleepClusters(sessions: readonly RawSleepSession[]): readonly MergedSleepPeriod[] {
  const valid: ValidSleepFragment[] = [];
  for (const session of sessions) {
    if (
      !isValidUnixMs(session.startMs) ||
      !isValidUnixMs(session.endMs) ||
      session.endMs <= session.startMs
    ) {
      continue;
    }
    const durationMin =
      session.durationMin !== undefined && Number.isFinite(session.durationMin)
        ? Math.max(1, Math.round(session.durationMin))
        : undefined;
    const awakenings =
      session.awakenings !== undefined && Number.isFinite(session.awakenings)
        ? Math.max(0, Math.round(session.awakenings))
        : undefined;
    const deviceLabel = cleanDeviceLabel(session.deviceLabel);
    valid.push({
      startMs: Math.round(session.startMs),
      endMs: Math.round(session.endMs),
      ...(durationMin !== undefined ? { durationMin } : {}),
      ...(awakenings !== undefined ? { awakenings } : {}),
      ...(session.sourceApp !== undefined ? { sourceApp: session.sourceApp } : {}),
      ...(session.wearable !== undefined ? { wearable: session.wearable } : {}),
      ...(deviceLabel !== undefined ? { deviceLabel } : {}),
    });
  }
  if (valid.length === 0) return [];

  valid.sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);

  const clusters: ValidSleepFragment[][] = [];
  for (const fragment of valid) {
    const currentCluster = clusters[clusters.length - 1];
    if (!currentCluster) {
      clusters.push([fragment]);
      continue;
    }
    let clusterMaxEnd = 0;
    for (const item of currentCluster) {
      if (item.endMs > clusterMaxEnd) clusterMaxEnd = item.endMs;
    }
    if (fragment.startMs - clusterMaxEnd <= SLEEP_MERGE_GAP_MS) {
      currentCluster.push(fragment);
    } else {
      clusters.push([fragment]);
    }
  }

  return clusters.map((cluster) => buildMergedSleepPeriod(cluster));
}

function buildMergedSleepPeriod(cluster: readonly ValidSleepFragment[]): MergedSleepPeriod {
  const first = cluster[0];
  let onsetMs = first?.startMs ?? 0;
  let wakeMs = first?.endMs ?? 0;
  let explicitAwakenings = 0;
  let hasExplicitAwakenings = false;
  let gapAwakenings = 0;
  let mergedCursorEnd = first?.endMs ?? 0;
  let asleepMs = 0;
  let wearable = false;
  let deviceLabel: string | undefined;

  for (let i = 0; i < cluster.length; i += 1) {
    const frag = cluster[i];
    if (!frag) continue;
    if (frag.startMs < onsetMs) onsetMs = frag.startMs;
    if (frag.endMs > wakeMs) wakeMs = frag.endMs;

    if (frag.awakenings !== undefined) {
      hasExplicitAwakenings = true;
      explicitAwakenings += frag.awakenings;
    }
    if (i > 0 && frag.startMs > mergedCursorEnd) {
      gapAwakenings += 1;
    }

    const fragSpanMs = frag.endMs - frag.startMs;
    const fragAsleepMs =
      frag.durationMin !== undefined
        ? Math.min(fragSpanMs, frag.durationMin * MS_PER_MINUTE)
        : fragSpanMs;

    if (i === 0) {
      asleepMs += fragAsleepMs;
      mergedCursorEnd = frag.endMs;
    } else if (frag.startMs >= mergedCursorEnd) {
      asleepMs += fragAsleepMs;
      mergedCursorEnd = frag.endMs;
    } else if (frag.endMs > mergedCursorEnd) {
      const nonOverlapSpanMs = frag.endMs - mergedCursorEnd;
      const ratio = fragSpanMs > 0 ? nonOverlapSpanMs / fragSpanMs : 0;
      asleepMs += fragAsleepMs * ratio;
      mergedCursorEnd = frag.endMs;
    }

    if (
      frag.wearable === true ||
      frag.wearable === undefined ||
      isKnownWearableText(frag.sourceApp) ||
      isKnownWearableText(frag.deviceLabel)
    ) {
      wearable = true;
    }
    if (!deviceLabel && frag.deviceLabel) {
      deviceLabel = frag.deviceLabel;
    }
  }

  const inBedMin = clamp(Math.round((wakeMs - onsetMs) / MS_PER_MINUTE), 1, 1440);
  const durationMin = clamp(Math.round(asleepMs / MS_PER_MINUTE), 1, inBedMin);
  const totalAwakenings = explicitAwakenings + gapAwakenings;
  const awakenings =
    hasExplicitAwakenings || gapAwakenings > 0
      ? clamp(totalAwakenings, 0, MAX_AWAKENINGS)
      : undefined;

  return {
    onsetMs,
    wakeMs,
    durationMin,
    inBedMin,
    ...(awakenings !== undefined ? { awakenings } : {}),
    wearable,
    ...(deviceLabel ? { deviceLabel } : {}),
  };
}

function selectMainSleepForDay(
  periods: readonly MergedSleepPeriod[],
  dayStartMs: number,
): { readonly summary: PassiveSleepSummary; readonly period: MergedSleepPeriod } | undefined {
  const candidates = periods.filter((period) => {
    if (period.durationMin < MIN_MAIN_SLEEP_MIN) return false;
    const onsetOffsetMin = (period.onsetMs - dayStartMs) / MS_PER_MINUTE;
    const wakeOffsetMin = (period.wakeMs - dayStartMs) / MS_PER_MINUTE;
    return (
      onsetOffsetMin >= -720 &&
      onsetOffsetMin <= 720 &&
      wakeOffsetMin >= -180 &&
      wakeOffsetMin <= 1440 &&
      period.wakeMs > period.onsetMs
    );
  });
  if (candidates.length === 0) return undefined;

  let best = candidates[0];
  for (let i = 1; i < candidates.length; i += 1) {
    const candidate = candidates[i];
    if (!candidate || !best) continue;
    if (
      candidate.durationMin > best.durationMin ||
      (candidate.durationMin === best.durationMin && candidate.wakeMs > best.wakeMs)
    ) {
      best = candidate;
    }
  }
  if (!best) return undefined;
  return {
    period: best,
    summary: {
      onsetMs: best.onsetMs,
      wakeMs: best.wakeMs,
      durationMin: best.durationMin,
      ...(best.awakenings !== undefined ? { awakenings: best.awakenings } : {}),
      inBedMin: best.inBedMin,
    },
  };
}

interface DayActivityBucket {
  stepsSum: number;
  nightStepsSum: number;
  activeMinSum: number;
  hasActiveMinutes: boolean;
  coveredIntervals: Array<{ readonly startMs: number; readonly endMs: number }>;
  wearable: boolean;
  deviceLabel?: string;
}

function createActivityBucket(): DayActivityBucket {
  return {
    stepsSum: 0,
    nightStepsSum: 0,
    activeMinSum: 0,
    hasActiveMinutes: false,
    coveredIntervals: [],
    wearable: false,
  };
}

function computeUnionCoverageMs(
  intervals: ReadonlyArray<{ readonly startMs: number; readonly endMs: number }>,
): number {
  if (intervals.length === 0) return 0;
  const sorted = [...intervals].toSorted((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
  let total = 0;
  let currentStart = sorted[0]?.startMs ?? 0;
  let currentEnd = sorted[0]?.endMs ?? 0;
  for (let i = 1; i < sorted.length; i += 1) {
    const item = sorted[i];
    if (!item) continue;
    if (item.startMs <= currentEnd) {
      if (item.endMs > currentEnd) currentEnd = item.endMs;
    } else {
      total += Math.max(0, currentEnd - currentStart);
      currentStart = item.startMs;
      currentEnd = item.endMs;
    }
  }
  total += Math.max(0, currentEnd - currentStart);
  return total;
}

function accumulateStepInterval(
  buckets: Map<number, DayActivityBucket>,
  interval: RawStepInterval,
  tzOffsetMin: number,
  startDayMs: number,
  endDayMs: number,
): void {
  if (
    !isValidUnixMs(interval.startMs) ||
    !isValidUnixMs(interval.endMs) ||
    interval.endMs < interval.startMs ||
    !Number.isFinite(interval.steps) ||
    interval.steps < 0
  ) {
    return;
  }

  const isWearableRecord =
    interval.wearable === true ||
    isKnownWearableText(interval.sourceApp) ||
    isKnownWearableText(interval.deviceLabel);
  const label = cleanDeviceLabel(interval.deviceLabel);

  const firstDay = localDayStartMs(interval.startMs, tzOffsetMin);
  const lastBound = interval.endMs > interval.startMs ? interval.endMs - 1 : interval.endMs;
  const lastDay = localDayStartMs(lastBound, tzOffsetMin);
  const totalSpan = interval.endMs - interval.startMs;

  for (let dayMs = firstDay; dayMs <= lastDay; dayMs += MS_PER_DAY) {
    if (dayMs < startDayMs || dayMs > endDayMs) continue;

    const dayEndMs = dayMs + MS_PER_DAY;
    const overlapStart = Math.max(interval.startMs, dayMs);
    const overlapEnd = totalSpan === 0 ? overlapStart : Math.min(interval.endMs, dayEndMs);
    const dayFraction = totalSpan === 0 ? 1 : Math.max(0, overlapEnd - overlapStart) / totalSpan;
    if (dayFraction <= 0) continue;

    let bucket = buckets.get(dayMs);
    if (!bucket) {
      bucket = createActivityBucket();
      buckets.set(dayMs, bucket);
    }

    bucket.stepsSum += interval.steps * dayFraction;

    const nightEndMs = dayMs + NIGHT_WINDOW_MS;
    if (totalSpan === 0) {
      if (interval.startMs >= dayMs && interval.startMs < nightEndMs) {
        bucket.nightStepsSum += interval.steps;
      }
    } else {
      const nightOverlap = Math.max(
        0,
        Math.min(interval.endMs, nightEndMs) - Math.max(interval.startMs, dayMs),
      );
      if (nightOverlap > 0) {
        bucket.nightStepsSum += interval.steps * (nightOverlap / totalSpan);
      }
    }

    if (interval.activeMinutes !== undefined && Number.isFinite(interval.activeMinutes)) {
      bucket.hasActiveMinutes = true;
      bucket.activeMinSum += Math.max(0, interval.activeMinutes) * dayFraction;
    }

    if (overlapEnd > overlapStart) {
      bucket.coveredIntervals.push({ startMs: overlapStart, endMs: overlapEnd });
    }

    if (isWearableRecord) bucket.wearable = true;
    if (!bucket.deviceLabel && label) bucket.deviceLabel = label;
  }
}

interface ValidHrSample {
  readonly index: number;
  readonly atMs: number;
  readonly bpm: number;
  readonly duringSleep?: boolean;
  readonly resting?: boolean;
  readonly wearable: boolean;
  readonly deviceLabel?: string;
}

function collectValidHrSamples(samples: readonly RawHeartRateSample[]): readonly ValidHrSample[] {
  const result: ValidHrSample[] = [];
  for (let i = 0; i < samples.length; i += 1) {
    const sample = samples[i];
    if (!sample) continue;
    if (
      !isValidUnixMs(sample.atMs) ||
      !Number.isFinite(sample.bpm) ||
      sample.bpm < 25 ||
      sample.bpm > 220
    ) {
      continue;
    }
    const deviceLabel = cleanDeviceLabel(sample.deviceLabel);
    result.push({
      index: i,
      atMs: sample.atMs,
      bpm: sample.bpm,
      ...(sample.duringSleep !== undefined ? { duringSleep: sample.duringSleep } : {}),
      ...(sample.resting !== undefined ? { resting: sample.resting } : {}),
      wearable:
        sample.wearable === true ||
        sample.wearable === undefined ||
        isKnownWearableText(sample.sourceApp) ||
        isKnownWearableText(sample.deviceLabel),
      ...(deviceLabel !== undefined ? { deviceLabel } : {}),
    });
  }
  return result;
}

export interface AggregateRawHealthOptions {
  readonly raw: RawHealthReadResult;
  readonly fromMs: number;
  readonly toMs: number;
  readonly tzOffsetMin: number;
  readonly nowMs: number;
}

/**
 * Pure aggregator converting raw platform sleep, step, and heart-rate samples into validated,
 * idempotent `PassiveDailySummary` records keyed by local midnight `dayStartMs`.
 */
export function aggregateRawHealthToDailySummaries(
  options: AggregateRawHealthOptions,
): readonly PassiveDailySummary[] {
  const { raw, fromMs, toMs, nowMs } = options;
  const tzOffsetMin = clamp(Math.trunc(options.tzOffsetMin), -720, 840);
  if (!isValidUnixMs(fromMs) || !isValidUnixMs(toMs) || toMs < fromMs) {
    return [];
  }
  const capturedAtMs = clamp(Math.round(nowMs), MIN_UNIX_MS, MAX_UNIX_MS);

  const startDayMs = localDayStartMs(fromMs, tzOffsetMin);
  const endBoundMs = toMs > fromMs ? toMs - 1 : toMs;
  const endDayMs = localDayStartMs(endBoundMs, tzOffsetMin);

  const candidateDays = new Set<number>();

  // 1. Sleep periods attributed to local wake day.
  const mergedSleep = mergeSleepClusters(raw.sleepSessions);
  const sleepByDay = new Map<number, MergedSleepPeriod[]>();
  for (const period of mergedSleep) {
    const wakeDayMs = localDayStartMs(period.wakeMs, tzOffsetMin);
    if (wakeDayMs < startDayMs || wakeDayMs > endDayMs) continue;
    const list = sleepByDay.get(wakeDayMs);
    if (list) list.push(period);
    else sleepByDay.set(wakeDayMs, [period]);
  }

  const selectedSleepByDay = new Map<
    number,
    { readonly summary: PassiveSleepSummary; readonly period: MergedSleepPeriod }
  >();
  for (const [dayMs, periods] of sleepByDay) {
    const selected = selectMainSleepForDay(periods, dayMs);
    if (selected) {
      selectedSleepByDay.set(dayMs, selected);
      candidateDays.add(dayMs);
    }
  }

  // 2. Step intervals bucketed by local calendar day (splitting midnight-crossing intervals).
  const activityByDay = new Map<number, DayActivityBucket>();
  for (const interval of raw.stepIntervals) {
    accumulateStepInterval(activityByDay, interval, tzOffsetMin, startDayMs, endDayMs);
  }
  for (const dayMs of activityByDay.keys()) {
    candidateDays.add(dayMs);
  }

  // 3. Heart-rate samples: match sleep window first, then daytime/resting per local day.
  const hrSamples = collectValidHrSamples(raw.heartRateSamples);
  const sleepSampleIndices = new Set<number>();
  const sleepHrByDay = new Map<number, ValidHrSample[]>();

  for (const [dayMs, { summary }] of selectedSleepByDay) {
    const matched: ValidHrSample[] = [];
    for (const sample of hrSamples) {
      if (sample.atMs >= summary.onsetMs && sample.atMs <= summary.wakeMs) {
        matched.push(sample);
        sleepSampleIndices.add(sample.index);
      }
    }
    if (matched.length > 0) {
      sleepHrByDay.set(dayMs, matched);
      candidateDays.add(dayMs);
    }
  }

  const dayHrBuckets = new Map<number, ValidHrSample[]>();
  for (const sample of hrSamples) {
    const dayMs = localDayStartMs(sample.atMs, tzOffsetMin);
    if (dayMs < startDayMs || dayMs > endDayMs) continue;
    if (sample.duringSleep === true && !sleepSampleIndices.has(sample.index)) {
      const existing = sleepHrByDay.get(dayMs);
      if (existing) existing.push(sample);
      else sleepHrByDay.set(dayMs, [sample]);
      sleepSampleIndices.add(sample.index);
      candidateDays.add(dayMs);
      continue;
    }
    const list = dayHrBuckets.get(dayMs);
    if (list) list.push(sample);
    else dayHrBuckets.set(dayMs, [sample]);
    candidateDays.add(dayMs);
  }

  // 4. Assemble validated summaries per candidate day.
  const summaries: PassiveDailySummary[] = [];

  for (const dayMs of [...candidateDays].toSorted((a, b) => a - b)) {
    const sleepEntry = selectedSleepByDay.get(dayMs);
    const activityBucket = activityByDay.get(dayMs);
    const sleepHrSamples = sleepHrByDay.get(dayMs) ?? [];
    const dayHrSamples = dayHrBuckets.get(dayMs) ?? [];

    let activity: PassiveActivitySummary | undefined;
    if (activityBucket) {
      const steps = clamp(Math.round(activityBucket.stepsSum), 0, MAX_DAILY_STEPS);
      const nightSteps = clamp(
        Math.round(activityBucket.nightStepsSum),
        0,
        Math.min(steps, MAX_NIGHT_STEPS),
      );
      const activeMinutes = activityBucket.hasActiveMinutes
        ? clamp(Math.round(activityBucket.activeMinSum), 0, MAX_ACTIVE_MINUTES)
        : undefined;
      activity = {
        steps,
        nightSteps,
        ...(activeMinutes !== undefined ? { activeMinutes } : {}),
      };
    }

    const sleepMeanRaw = computeMean(sleepHrSamples.map((s) => s.bpm));
    const sleepMeanHr =
      sleepMeanRaw !== undefined ? clamp(round1(sleepMeanRaw), 25, 220) : undefined;

    const explicitResting = dayHrSamples.filter((s) => s.resting === true).map((s) => s.bpm);
    let restingRaw: number | undefined;
    if (explicitResting.length > 0) {
      restingRaw = computeMedian(explicitResting);
    } else {
      const daytimeBpm = dayHrSamples
        .filter((s) => s.duringSleep !== true && !sleepSampleIndices.has(s.index))
        .map((s) => s.bpm)
        .toSorted((a, b) => a - b);
      if (daytimeBpm.length > 0) {
        const lowestCount = Math.max(1, Math.ceil(daytimeBpm.length * 0.1));
        restingRaw = computeMean(daytimeBpm.slice(0, lowestCount));
      }
    }
    const restingHr = restingRaw !== undefined ? clamp(round1(restingRaw), 25, 220) : undefined;

    const cardio: PassiveCardioSummary | undefined =
      sleepMeanHr !== undefined || restingHr !== undefined
        ? {
            ...(restingHr !== undefined ? { restingHr } : {}),
            ...(sleepMeanHr !== undefined ? { sleepMeanHr } : {}),
          }
        : undefined;

    if (!sleepEntry && !activity && !cardio) {
      continue;
    }

    const wearableConnected = Boolean(
      sleepEntry ||
        cardio ||
        activityBucket?.wearable ||
        sleepHrSamples.some((s) => s.wearable) ||
        dayHrSamples.some((s) => s.wearable),
    );

    const deviceLabel =
      sleepEntry?.period.deviceLabel ??
      sleepHrSamples.find((s) => s.deviceLabel)?.deviceLabel ??
      dayHrSamples.find((s) => s.deviceLabel)?.deviceLabel ??
      activityBucket?.deviceLabel;

    let completeness: number;
    if (wearableConnected) {
      let score = 0;
      if (sleepEntry) score += 0.45;
      if (activity) score += 0.35;
      if (cardio) score += 0.2;
      completeness = clamp(round2(score), 0, 1);
    } else {
      const coveredMs = activityBucket
        ? computeUnionCoverageMs(activityBucket.coveredIntervals)
        : 0;
      const ratio = Math.min(1, coveredMs / PHONE_COVERAGE_FULL_MS);
      completeness = activity ? clamp(round2(0.5 + 0.3 * ratio), 0, 0.8) : 0;
    }

    const summary = parsePassiveDailySummary({
      kind: 'passive_daily',
      dayStartMs: dayMs,
      tzOffsetMin,
      source: raw.source,
      wearableConnected,
      ...(deviceLabel ? { deviceLabel } : {}),
      completeness,
      ...(sleepEntry ? { sleep: sleepEntry.summary } : {}),
      ...(activity ? { activity } : {}),
      ...(cardio ? { cardio } : {}),
      capturedAtMs,
    });
    summaries.push(summary);
  }

  return mergePassiveDailySummaries([], summaries);
}

/** Enables or disables periodic Android WorkManager background health sync (safe no-op on PWA/iOS). */
export async function setBackgroundHealthSync(enabled: boolean): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  try {
    if (enabled) {
      const res = await LocalMedHealthTelemetry.scheduleBackgroundSync?.();
      return res?.scheduled === true;
    }
    await LocalMedHealthTelemetry.clearBackgroundUpload?.();
    const res = await LocalMedHealthTelemetry.cancelBackgroundSync?.();
    return res?.cancelled === true;
  } catch {
    return false;
  }
}

/** Supplies the native Android background worker with E2EE credentials for closed-app delivery. */
export async function configureBackgroundHealthUpload(
  config: BackgroundTelemetryUploadConfig,
): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  try {
    const res = await LocalMedHealthTelemetry.configureBackgroundUpload?.(config);
    return res?.configured === true;
  } catch {
    return false;
  }
}

/** Immediately wipes closed-app E2EE upload credentials from Android native storage. */
export async function clearBackgroundHealthUpload(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await LocalMedHealthTelemetry.clearBackgroundUpload?.();
  } catch {
    // Best-effort wipe; never blocks logout or consent withdrawal.
  }
}

/**
 * Whether the patient home screen should show the one-time wearable detection nudge.
 * Only shown on patient devices (not carers) when passive telemetry is still off, not dismissed,
 * and a wearable companion app was detected locally on the phone.
 */
export function shouldShowWearableNudge(options: {
  readonly isCarer: boolean;
  readonly enabled: boolean;
  readonly dismissed: boolean;
  readonly status: HealthTelemetryStatus | undefined;
}): boolean {
  if (options.isCarer || options.enabled || options.dismissed) return false;
  const s = options.status;
  if (!s) return false;
  if (s.status === 'pwa_fallback' || s.status === 'unsupported') return false;
  return s.wearableDetected === true;
}

/** Whether Android Health Connect still needs `READ_HEALTH_DATA_IN_BACKGROUND` for closed-app sync. */
export function needsBackgroundHealthPermission(
  status: HealthTelemetryStatus | undefined,
): boolean {
  if (!status || status.status !== 'available') return false;
  if (status.backgroundReadSupported === true && status.backgroundReadGranted !== true) return true;
  return status.lastBackgroundStatus === 'background_permission_denied';
}

/**
 * Consumes any background-cached raw telemetry collected by Android WorkManager and aggregates it
 * into validated `PassiveDailySummary[]` (returns `[]` on PWA or when cache is empty).
 */
export async function consumeCachedPassiveDailyTelemetry(options: {
  readonly tzOffsetMin: number;
  readonly nowMs: number;
}): Promise<readonly PassiveDailySummary[]> {
  if (!Capacitor.isNativePlatform()) return [];
  try {
    const cached = await LocalMedHealthTelemetry.consumeCachedTelemetry?.();
    if (!cached?.hasCached) return [];
    const toMs = cached.cachedAtMs ?? options.nowMs;
    const fromMs = toMs - 7 * MS_PER_DAY;
    return aggregateRawHealthToDailySummaries({
      raw: {
        source: cached.source ?? 'health_connect',
        sleepSessions: cached.sleepSessions ?? [],
        stepIntervals: cached.stepIntervals ?? [],
        heartRateSamples: cached.heartRateSamples ?? [],
      },
      fromMs,
      toMs,
      tzOffsetMin: options.tzOffsetMin,
      nowMs: options.nowMs,
    });
  } catch {
    return [];
  }
}
