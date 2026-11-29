/**
 * Pure, deterministic personal-baseline calibration and sustained-shift analytics for passive
 * daily telemetry (`PassiveDailySummary`).
 *
 * Scientific and safety invariants:
 *   - All timestamps are Unix epoch milliseconds (`asOfMs`, `dayStartMs`, `startMs`, `endMs`).
 *   - No DOM, no SolidJS, no system clock calls (`asOfMs` is explicit).
 *   - Missing channels (`null` / `undefined`) and low-completeness days (`completeness < minCompleteness`)
 *     are excluded and NEVER treated as `0`. Explicit `activity.steps === 0` on a valid day IS `0`.
 *   - Sleep onset times use 1440-minute circular arithmetic relative to `dayStartMs` so midnight
 *     crossings (`23:30` -> `00:20`) never distort medians, IQR, regularity scores, or shift detection.
 *   - Anti-alert-fatigue: physiological flags require `>= sustainedDays` (default 4) consecutive
 *     valid observations; 1–3 day blips never trigger flags.
 *   - Output copy is strictly neutral and descriptive (no diagnoses, no alarmist wording).
 */
import type { PassiveDailySummary } from '@localmed/contracts';

import {
  localDayIndex,
  localDayKeyFromMs,
  localDayStartMs,
  MS_PER_DAY,
  mergePassiveDailySummaries,
  sleepOnsetOffsetMin,
} from './passive-daily';

const MINUTES_PER_DAY = 1440;
const HALF_DAY_MIN = 720;

export interface BaselineConfig {
  readonly minCalibrationDays: number;
  readonly calibrationWindowDays: number;
  readonly minCompleteness: number;
  readonly sustainedDays: number;
  readonly sleepShorteningMin: number;
  readonly sleepPhaseShiftMin: number;
  readonly activityDropRatio: number;
  readonly restingHrRiseBpm: number;
  readonly engagementGapDays: number;
}

export const DEFAULT_BASELINE_CONFIG: BaselineConfig = {
  minCalibrationDays: 10,
  calibrationWindowDays: 28,
  minCompleteness: 0.6,
  sustainedDays: 4,
  sleepShorteningMin: 90,
  sleepPhaseShiftMin: 90,
  activityDropRatio: 0.5,
  restingHrRiseBpm: 8,
  engagementGapDays: 5,
};

export interface SleepRegularity {
  readonly nights: number;
  readonly iqrMin: number;
  readonly sdMin: number;
  readonly score: number;
}

export interface MetricBaseline {
  readonly median: number | null;
  readonly iqr: number | null;
  readonly validDays: number;
}

export interface PersonalBaseline {
  readonly calibrated: boolean;
  readonly validDays: number;
  readonly minCalibrationDays: number;
  readonly calibrationWindowDays: number;
  readonly windowStartMs: number | null;
  readonly windowEndMs: number | null;
  readonly excludedRecentDays: number;
  readonly sleepDurationMin: MetricBaseline;
  readonly sleepOnsetMin: MetricBaseline;
  readonly steps: MetricBaseline;
  readonly restingHr: MetricBaseline;
}

export interface CalibrateBaselineOptions {
  readonly asOfMs?: number;
  readonly tzOffsetMin?: number;
  readonly excludeRecentDays?: number;
  readonly config?: Partial<BaselineConfig>;
}

export type PassiveShiftKind =
  | 'sleep_shortening'
  | 'sleep_phase_shift'
  | 'activity_drop'
  | 'resting_hr_rise'
  | 'engagement_gap';

export interface PassiveShiftFlag {
  readonly kind: PassiveShiftKind;
  readonly label: string;
  readonly description: string;
  readonly days: number;
  readonly startMs: number;
  readonly endMs: number;
  readonly baselineValue: number | null;
  readonly recentMedian: number | null;
}

export interface RecentCoverage7d {
  readonly validDays: number;
  readonly totalDays: 7;
  readonly wearableDays: number;
  readonly phoneOnlyDays: number;
}

export interface PassiveTelemetryAnalysis {
  readonly asOfMs: number;
  readonly baseline: PersonalBaseline;
  readonly flags: readonly PassiveShiftFlag[];
  readonly sleepRegularity7d: SleepRegularity | null;
  readonly recentCoverage7d: RecentCoverage7d;
}

export interface AnalyzePassiveTelemetryInput {
  readonly summaries: readonly PassiveDailySummary[];
  /** Unix timestamps (ms) of patient diary entries. */
  readonly diaryEntryTimesMs?: readonly number[];
  /** Reference Unix timestamp (ms). */
  readonly asOfMs: number;
  /** Local UTC offset in minutes for `asOfMs` (defaults to latest summary's `tzOffsetMin`, or `0`). */
  readonly tzOffsetMin?: number;
  readonly config?: Partial<BaselineConfig>;
}

function resolveConfig(config?: Partial<BaselineConfig>): BaselineConfig {
  return {
    minCalibrationDays: config?.minCalibrationDays ?? DEFAULT_BASELINE_CONFIG.minCalibrationDays,
    calibrationWindowDays:
      config?.calibrationWindowDays ?? DEFAULT_BASELINE_CONFIG.calibrationWindowDays,
    minCompleteness: config?.minCompleteness ?? DEFAULT_BASELINE_CONFIG.minCompleteness,
    sustainedDays: config?.sustainedDays ?? DEFAULT_BASELINE_CONFIG.sustainedDays,
    sleepShorteningMin: config?.sleepShorteningMin ?? DEFAULT_BASELINE_CONFIG.sleepShorteningMin,
    sleepPhaseShiftMin: config?.sleepPhaseShiftMin ?? DEFAULT_BASELINE_CONFIG.sleepPhaseShiftMin,
    activityDropRatio: config?.activityDropRatio ?? DEFAULT_BASELINE_CONFIG.activityDropRatio,
    restingHrRiseBpm: config?.restingHrRiseBpm ?? DEFAULT_BASELINE_CONFIG.restingHrRiseBpm,
    engagementGapDays: config?.engagementGapDays ?? DEFAULT_BASELINE_CONFIG.engagementGapDays,
  };
}

function assertValidUnixMs(value: number, name: string): void {
  if (!Number.isFinite(value)) {
    throw new RangeError(`Invalid Unix timestamp for ${name}: ${value}`);
  }
}

function pluralizeRu(count: number, one: string, few: string, many: string): string {
  const abs = Math.abs(Math.trunc(count));
  const mod100 = abs % 100;
  if (mod100 >= 11 && mod100 <= 19) return many;
  const mod10 = abs % 10;
  if (mod10 === 1) return one;
  if (mod10 >= 2 && mod10 <= 4) return few;
  return many;
}

function formatClockFromOnsetMin(onsetMin: number): string {
  const normalized = ((Math.round(onsetMin) % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  const hours = Math.floor(normalized / 60);
  const mins = normalized % 60;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

function summaryDayIndex(summary: PassiveDailySummary): number {
  return localDayIndex(summary.dayStartMs, summary.tzOffsetMin);
}

/** Computes the median of finite numbers, or `null` if none are present. */
export function median(values: readonly number[]): number | null {
  const finite = values.filter(Number.isFinite).toSorted((left, right) => left - right);
  const length = finite.length;
  if (length === 0) return null;
  if (length % 2 === 1) {
    return finite[(length - 1) / 2] ?? null;
  }
  const left = finite[length / 2 - 1];
  const right = finite[length / 2];
  if (left === undefined || right === undefined) return null;
  return (left + right) / 2;
}

function linearQuantile(sorted: readonly number[], p: number): number | null {
  const length = sorted.length;
  if (length === 0) return null;
  if (length === 1) return sorted[0] ?? null;
  const index = p * (length - 1);
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  const lowerVal = sorted[lower];
  const upperVal = sorted[upper];
  if (lowerVal === undefined || upperVal === undefined) return null;
  if (lower === upper) return lowerVal;
  return lowerVal + (upperVal - lowerVal) * (index - lower);
}

/** Computes the interquartile range (Q3 - Q1) of finite numbers, or `null` if empty. */
export function iqr(values: readonly number[]): number | null {
  const sorted = values.filter(Number.isFinite).toSorted((left, right) => left - right);
  if (sorted.length === 0) return null;
  const q1 = linearQuantile(sorted, 0.25);
  const q3 = linearQuantile(sorted, 0.75);
  if (q1 === null || q3 === null) return null;
  const spread = q3 - q1;
  return spread <= 0 ? 0 : spread;
}

/**
 * Signed shortest difference `aMin - bMin` on a 1440-minute clock in `(-720, +720]`.
 * Example: `23:30` (-30) to `00:20` (+20) => `+50` min; reverse => `-50` min.
 */
export function circularOnsetDiffMin(aMin: number, bMin: number): number {
  const mod = (((aMin - bMin) % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  const diff = mod > HALF_DAY_MIN ? mod - MINUTES_PER_DAY : mod;
  return diff === 0 ? 0 : diff;
}

/**
 * Midnight-safe circular median of sleep onset minutes in `[-720, 720]`.
 * Unwraps onsets around their circular mean angle before taking the linear median/midpoint.
 */
export function circularOnsetMedianMin(onsets: readonly number[]): number | null {
  const finite = onsets.filter(Number.isFinite);
  if (finite.length === 0) return null;
  if (finite.length === 1) {
    const only = finite[0];
    return only === undefined ? null : circularOnsetDiffMin(only, 0);
  }

  let sinSum = 0;
  let cosSum = 0;
  for (const value of finite) {
    const angle = (value * 2 * Math.PI) / MINUTES_PER_DAY;
    sinSum += Math.sin(angle);
    cosSum += Math.cos(angle);
  }
  const resultant = Math.hypot(sinSum, cosSum);
  const refMin =
    resultant > 1e-9 ? (Math.atan2(sinSum, cosSum) * MINUTES_PER_DAY) / (2 * Math.PI) : 0;

  const unwrapped = finite
    .map((raw) => ({ raw, diff: circularOnsetDiffMin(raw, refMin) }))
    .toSorted((left, right) => left.diff - right.diff);

  const length = unwrapped.length;
  if (length % 2 === 1) {
    const middle = unwrapped[(length - 1) / 2];
    return middle ? circularOnsetDiffMin(middle.raw, 0) : null;
  }
  const lower = unwrapped[length / 2 - 1];
  const upper = unwrapped[length / 2];
  if (!lower || !upper) return null;
  const step = circularOnsetDiffMin(upper.raw, lower.raw);
  return circularOnsetDiffMin(lower.raw + step / 2, 0);
}

function buildLinearMetricBaseline(values: readonly number[]): MetricBaseline {
  return {
    median: median(values),
    iqr: iqr(values),
    validDays: values.length,
  };
}

function buildCircularOnsetBaseline(onsets: readonly number[]): MetricBaseline {
  const med = circularOnsetMedianMin(onsets);
  if (med === null) {
    return { median: null, iqr: null, validDays: 0 };
  }
  const diffs = onsets.map((value) => circularOnsetDiffMin(value, med));
  return {
    median: med,
    iqr: iqr(diffs),
    validDays: onsets.length,
  };
}

function computeSleepRegularity(
  sortedSummaries: readonly PassiveDailySummary[],
  anchorDayIndex: number,
  cfg: BaselineConfig,
): SleepRegularity | null {
  const windowStartIndex = anchorDayIndex - 6;
  const onsets: number[] = [];
  for (const summary of sortedSummaries) {
    const dayIdx = summaryDayIndex(summary);
    if (dayIdx < windowStartIndex || dayIdx > anchorDayIndex) continue;
    if (summary.completeness < cfg.minCompleteness) continue;
    const onsetMin = sleepOnsetOffsetMin(summary);
    if (onsetMin === null) continue;
    onsets.push(onsetMin);
  }
  if (onsets.length < 2) return null;

  const med = circularOnsetMedianMin(onsets);
  if (med === null) return null;
  const diffs = onsets.map((value) => circularOnsetDiffMin(value, med));
  const iqrMin = iqr(diffs) ?? 0;
  const meanDiff = diffs.reduce((sum, value) => sum + value, 0) / diffs.length;
  const variance =
    diffs.reduce((sum, value) => sum + (value - meanDiff) ** 2, 0) / (diffs.length - 1);
  const sdMin = Math.sqrt(variance);
  const score = Math.round(Math.max(0, Math.min(100, 100 * (1 - sdMin / 150))));

  return {
    nights: onsets.length,
    iqrMin,
    sdMin,
    score,
  };
}

/**
 * Computes 7-day midnight-safe sleep onset regularity (`iqrMin`, `sdMin`, `nights`, `score` 0..100)
 * using only valid sleep nights (`completeness >= minCompleteness && sleep != null`).
 * Returns `null` when fewer than 2 valid sleep nights exist in the 7-day window.
 */
export function sleepRegularityIndex(
  summaries: readonly PassiveDailySummary[],
  config?: Partial<BaselineConfig>,
): SleepRegularity | null {
  const cfg = resolveConfig(config);
  const sorted = mergePassiveDailySummaries([], summaries);
  const latest = sorted.at(-1);
  if (!latest) return null;
  return computeSleepRegularity(sorted, summaryDayIndex(latest), cfg);
}

/**
 * Calibrates robust personal baselines (median, IQR, validDays) from valid passive summaries.
 * Low-completeness days and missing channels are excluded (never coerced to `0`).
 */
export function calibrateBaseline(
  summaries: readonly PassiveDailySummary[],
  options?: CalibrateBaselineOptions,
): PersonalBaseline {
  const cfg = resolveConfig(options?.config);
  const excludeRecentDays = Math.max(0, Math.trunc(options?.excludeRecentDays ?? 0));
  const asOfMs = options?.asOfMs;
  if (asOfMs !== undefined) {
    assertValidUnixMs(asOfMs, 'asOfMs');
  }

  const sortedAll = mergePassiveDailySummaries([], summaries);
  const refTz = options?.tzOffsetMin ?? sortedAll.at(-1)?.tzOffsetMin ?? 0;
  const asOfDayIdx = asOfMs !== undefined ? localDayIndex(asOfMs, refTz) : undefined;
  const scoped =
    asOfDayIdx !== undefined
      ? sortedAll.filter((summary) => summaryDayIndex(summary) <= asOfDayIdx)
      : sortedAll;
  const latestScoped = scoped.at(-1);
  const anchorDayIdx = asOfDayIdx ?? (latestScoped ? summaryDayIndex(latestScoped) : undefined);
  const cutoffDayIdx =
    anchorDayIdx !== undefined && excludeRecentDays > 0
      ? anchorDayIdx - excludeRecentDays
      : anchorDayIdx;

  const validSummaries = scoped.filter(
    (summary) =>
      summary.completeness >= cfg.minCompleteness &&
      (cutoffDayIdx === undefined || summaryDayIndex(summary) <= cutoffDayIdx),
  );

  const windowSummaries =
    cfg.calibrationWindowDays > 0 ? validSummaries.slice(-cfg.calibrationWindowDays) : [];

  const sleepDurations: number[] = [];
  const sleepOnsets: number[] = [];
  const stepCounts: number[] = [];
  const restingHrs: number[] = [];

  for (const summary of windowSummaries) {
    if (summary.sleep) {
      sleepDurations.push(summary.sleep.durationMin);
      const onsetMin = sleepOnsetOffsetMin(summary);
      if (onsetMin !== null) sleepOnsets.push(onsetMin);
    }
    if (summary.activity) {
      stepCounts.push(summary.activity.steps);
    }
    const hr = summary.cardio?.sleepMeanHr ?? summary.cardio?.restingHr;
    if (hr !== undefined && Number.isFinite(hr)) {
      restingHrs.push(hr);
    }
  }

  const windowStartMs = windowSummaries[0]?.dayStartMs ?? null;
  const windowEndMs = windowSummaries.at(-1)?.dayStartMs ?? null;

  return {
    calibrated: windowSummaries.length >= cfg.minCalibrationDays,
    validDays: windowSummaries.length,
    minCalibrationDays: cfg.minCalibrationDays,
    calibrationWindowDays: cfg.calibrationWindowDays,
    windowStartMs,
    windowEndMs,
    excludedRecentDays: excludeRecentDays,
    sleepDurationMin: buildLinearMetricBaseline(sleepDurations),
    sleepOnsetMin: buildCircularOnsetBaseline(sleepOnsets),
    steps: buildLinearMetricBaseline(stepCounts),
    restingHr: buildLinearMetricBaseline(restingHrs),
  };
}

interface MetricObservation {
  readonly dayIdx: number;
  readonly dayStartMs: number;
  readonly value: number;
}

function trailingStreak(
  observations: readonly MetricObservation[],
  asOfDayIdx: number,
  sustainedDays: number,
  matches: (value: number) => boolean,
): readonly MetricObservation[] | null {
  const latest = observations.at(-1);
  if (!latest) return null;
  // Require the latest valid observation to be recent (within 2 calendar days of asOf).
  if (asOfDayIdx - latest.dayIdx > 2) return null;

  const streak: MetricObservation[] = [];
  let nextDayIdx: number | null = null;
  for (let index = observations.length - 1; index >= 0; index -= 1) {
    const current = observations[index];
    if (!current) continue;
    if (nextDayIdx !== null && nextDayIdx - current.dayIdx > 2) {
      break;
    }
    if (!matches(current.value)) {
      break;
    }
    streak.push(current);
    nextDayIdx = current.dayIdx;
  }

  if (streak.length < sustainedDays) return null;
  return streak.toReversed();
}

function detectEngagementGap(
  sortedSummaries: readonly PassiveDailySummary[],
  diaryEntryTimesMs: readonly number[],
  asOfDayIdx: number,
  asOfDayStartMs: number,
  tzOffsetMin: number,
  cfg: BaselineConfig,
): PassiveShiftFlag | null {
  const activeDayIndices = new Set<number>();
  for (const entryMs of diaryEntryTimesMs) {
    assertValidUnixMs(entryMs, 'diaryEntryTimesMs');
    const idx = localDayIndex(entryMs, tzOffsetMin);
    if (idx <= asOfDayIdx) {
      activeDayIndices.add(idx);
    }
  }
  for (const summary of sortedSummaries) {
    if (summary.completeness >= cfg.minCompleteness) {
      activeDayIndices.add(summaryDayIndex(summary));
    }
  }

  const hasAnySignal = activeDayIndices.size > 0 || sortedSummaries.length > 0;
  if (!hasAnySignal) return null;

  let silentDays: number;
  if (activeDayIndices.size > 0) {
    let lastActiveIdx = -Infinity;
    for (const idx of activeDayIndices) {
      if (idx > lastActiveIdx) lastActiveIdx = idx;
    }
    silentDays = asOfDayIdx - lastActiveIdx;
  } else {
    const earliestSummary = sortedSummaries[0];
    if (!earliestSummary) return null;
    silentDays = asOfDayIdx - summaryDayIndex(earliestSummary) + 1;
  }

  if (silentDays < cfg.engagementGapDays) return null;

  const startMs = asOfDayStartMs - (silentDays - 1) * MS_PER_DAY;
  const startLabel = localDayKeyFromMs(startMs, tzOffsetMin);
  const endLabel = localDayKeyFromMs(asOfDayStartMs, tzOffsetMin);
  const daysWord = pluralizeRu(silentDays, 'день', 'дня', 'дней');
  return {
    kind: 'engagement_gap',
    label: `Нет записей дневника и данных датчика ${silentDays} ${daysWord} подряд`,
    description: `За период ${startLabel} — ${endLabel} нет записей дневника и валидных данных датчика.`,
    days: silentDays,
    startMs,
    endMs: asOfDayStartMs,
    baselineValue: null,
    recentMedian: null,
  };
}

function computeRecentCoverage7d(
  sortedSummaries: readonly PassiveDailySummary[],
  asOfDayIdx: number,
  cfg: BaselineConfig,
): RecentCoverage7d {
  const windowStartIdx = asOfDayIdx - 6;
  let validDays = 0;
  let wearableDays = 0;
  let phoneOnlyDays = 0;
  for (const summary of sortedSummaries) {
    const idx = summaryDayIndex(summary);
    if (idx < windowStartIdx || idx > asOfDayIdx) continue;
    if (summary.completeness < cfg.minCompleteness) continue;
    validDays += 1;
    if (summary.wearableConnected) {
      wearableDays += 1;
    } else {
      phoneOnlyDays += 1;
    }
  }
  return {
    validDays,
    totalDays: 7,
    wearableDays,
    phoneOnlyDays,
  };
}

/**
 * Calibrates a personal baseline (excluding the recent `sustainedDays` window when enough earlier
 * valid days exist) and detects sustained multi-day physiological or engagement shifts.
 */
export function analyzePassiveTelemetry(
  input: AnalyzePassiveTelemetryInput,
): PassiveTelemetryAnalysis {
  const cfg = resolveConfig(input.config);
  assertValidUnixMs(input.asOfMs, 'asOfMs');

  const mergedAll = mergePassiveDailySummaries([], input.summaries);
  const tzOffsetMin = input.tzOffsetMin ?? mergedAll.at(-1)?.tzOffsetMin ?? 0;
  const asOfDayIdx = localDayIndex(input.asOfMs, tzOffsetMin);
  const asOfDayStartMs = localDayStartMs(input.asOfMs, tzOffsetMin);
  const sorted = mergedAll.filter((summary) => summaryDayIndex(summary) <= asOfDayIdx);

  const withoutRecent = calibrateBaseline(sorted, {
    asOfMs: input.asOfMs,
    tzOffsetMin,
    excludeRecentDays: cfg.sustainedDays,
    config: cfg,
  });
  const baseline = withoutRecent.calibrated
    ? withoutRecent
    : calibrateBaseline(sorted, {
        asOfMs: input.asOfMs,
        tzOffsetMin,
        excludeRecentDays: 0,
        config: cfg,
      });

  const sleepRegularity7d = computeSleepRegularity(sorted, asOfDayIdx, cfg);
  const recentCoverage7d = computeRecentCoverage7d(sorted, asOfDayIdx, cfg);
  const flags: PassiveShiftFlag[] = [];

  if (baseline.calibrated) {
    const validSleepDuration: MetricObservation[] = [];
    const validSleepOnset: MetricObservation[] = [];
    const validActivity: MetricObservation[] = [];
    const validHr: MetricObservation[] = [];

    for (const summary of sorted) {
      if (summary.completeness < cfg.minCompleteness) continue;
      const dayIdx = summaryDayIndex(summary);
      if (summary.sleep) {
        validSleepDuration.push({
          dayIdx,
          dayStartMs: summary.dayStartMs,
          value: summary.sleep.durationMin,
        });
        const onsetMin = sleepOnsetOffsetMin(summary);
        if (onsetMin !== null) {
          validSleepOnset.push({
            dayIdx,
            dayStartMs: summary.dayStartMs,
            value: onsetMin,
          });
        }
      }
      if (summary.activity) {
        validActivity.push({
          dayIdx,
          dayStartMs: summary.dayStartMs,
          value: summary.activity.steps,
        });
      }
      const hr = summary.cardio?.sleepMeanHr ?? summary.cardio?.restingHr;
      if (hr !== undefined && Number.isFinite(hr)) {
        validHr.push({
          dayIdx,
          dayStartMs: summary.dayStartMs,
          value: hr,
        });
      }
    }

    const baseDuration = baseline.sleepDurationMin.median;
    if (baseDuration !== null && baseline.sleepDurationMin.validDays >= cfg.minCalibrationDays) {
      const streak = trailingStreak(
        validSleepDuration,
        asOfDayIdx,
        cfg.sustainedDays,
        (duration) => baseDuration - duration >= cfg.sleepShorteningMin,
      );
      if (streak) {
        const recentMed = median(streak.map((obs) => obs.value));
        const days = streak.length;
        const nightsWord = pluralizeRu(days, 'ночь', 'ночи', 'ночей');
        flags.push({
          kind: 'sleep_shortening',
          label: `Сон короче обычного ${days} ${nightsWord} подряд`,
          description: `Медиана за последние ${days} ${nightsWord}: ${Math.round(recentMed ?? 0)} мин при базовой ${Math.round(baseDuration)} мин.`,
          days,
          startMs: streak[0]?.dayStartMs ?? asOfDayStartMs,
          endMs: streak.at(-1)?.dayStartMs ?? asOfDayStartMs,
          baselineValue: baseDuration,
          recentMedian: recentMed,
        });
      }
    }

    const baseOnset = baseline.sleepOnsetMin.median;
    if (baseOnset !== null && baseline.sleepOnsetMin.validDays >= cfg.minCalibrationDays) {
      const streak = trailingStreak(
        validSleepOnset,
        asOfDayIdx,
        cfg.sustainedDays,
        (onset) => Math.abs(circularOnsetDiffMin(onset, baseOnset)) >= cfg.sleepPhaseShiftMin,
      );
      if (streak) {
        const recentMed = circularOnsetMedianMin(streak.map((obs) => obs.value));
        const shiftMin =
          recentMed !== null ? Math.round(Math.abs(circularOnsetDiffMin(recentMed, baseOnset))) : 0;
        const days = streak.length;
        const nightsWord = pluralizeRu(days, 'ночь', 'ночи', 'ночей');
        flags.push({
          kind: 'sleep_phase_shift',
          label: `Сдвиг времени засыпания ${days} ${nightsWord} подряд`,
          description: `Время засыпания сместилось относительно обычного (${formatClockFromOnsetMin(baseOnset)}) на ${shiftMin} мин.`,
          days,
          startMs: streak[0]?.dayStartMs ?? asOfDayStartMs,
          endMs: streak.at(-1)?.dayStartMs ?? asOfDayStartMs,
          baselineValue: baseOnset,
          recentMedian: recentMed,
        });
      }
    }

    const baseSteps = baseline.steps.median;
    if (baseSteps !== null && baseSteps > 0 && baseline.steps.validDays >= cfg.minCalibrationDays) {
      const streak = trailingStreak(
        validActivity,
        asOfDayIdx,
        cfg.sustainedDays,
        (steps) => steps < baseSteps * cfg.activityDropRatio,
      );
      if (streak) {
        const recentMed = median(streak.map((obs) => obs.value));
        const days = streak.length;
        const daysWord = pluralizeRu(days, 'день', 'дня', 'дней');
        const roundedBaseSteps = Math.round(baseSteps);
        const stepsWord = pluralizeRu(roundedBaseSteps, 'шаг', 'шага', 'шагов');
        flags.push({
          kind: 'activity_drop',
          label: `Снижение числа шагов ${days} ${daysWord} подряд`,
          description: `Медиана за последние ${days} ${daysWord}: ${Math.round(recentMed ?? 0)} при базовой ${roundedBaseSteps} ${stepsWord}.`,
          days,
          startMs: streak[0]?.dayStartMs ?? asOfDayStartMs,
          endMs: streak.at(-1)?.dayStartMs ?? asOfDayStartMs,
          baselineValue: baseSteps,
          recentMedian: recentMed,
        });
      }
    }

    const baseHr = baseline.restingHr.median;
    if (baseHr !== null && baseline.restingHr.validDays >= cfg.minCalibrationDays) {
      const streak = trailingStreak(
        validHr,
        asOfDayIdx,
        cfg.sustainedDays,
        (hr) => hr >= baseHr + cfg.restingHrRiseBpm,
      );
      if (streak) {
        const recentMed = median(streak.map((obs) => obs.value));
        const days = streak.length;
        const nightsWord = pluralizeRu(days, 'ночь', 'ночи', 'ночей');
        flags.push({
          kind: 'resting_hr_rise',
          label: `Повышение ночного пульса покоя ${days} ${nightsWord} подряд`,
          description: `Медиана за последние ${days} ${nightsWord}: ${Math.round(recentMed ?? 0)} уд/мин при базовой ${Math.round(baseHr)} уд/мин.`,
          days,
          startMs: streak[0]?.dayStartMs ?? asOfDayStartMs,
          endMs: streak.at(-1)?.dayStartMs ?? asOfDayStartMs,
          baselineValue: baseHr,
          recentMedian: recentMed,
        });
      }
    }
  }

  const gapFlag = detectEngagementGap(
    sorted,
    input.diaryEntryTimesMs ?? [],
    asOfDayIdx,
    asOfDayStartMs,
    tzOffsetMin,
    cfg,
  );
  if (gapFlag) {
    flags.push(gapFlag);
  }

  return {
    asOfMs: input.asOfMs,
    baseline,
    flags,
    sleepRegularity7d,
    recentCoverage7d,
  };
}
