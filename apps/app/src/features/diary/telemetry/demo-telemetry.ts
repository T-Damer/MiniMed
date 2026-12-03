/**
 * Deterministic 30-day synthetic passive telemetry generator for demo patients.
 * Pure — zero network, zero storage, zero `Date.now()`; takes explicit `now`, `days`, and `seed`.
 * Uses Unix epoch milliseconds for all timestamps (`dayStartMs`, `onsetMs`, `wakeMs`, `capturedAtMs`).
 */
import type {
  PassiveActivitySummary,
  PassiveBloodPressurePoint,
  PassiveCardioSummary,
  PassiveDailySummary,
  PassiveIntradayDay,
  PassiveIntradayHrBucket,
  PassiveSleepSummary,
  TelemetrySource,
} from '@localmed/contracts';
import {
  localDayStartMs,
  MS_PER_DAY,
  MS_PER_MINUTE,
  parsePassiveDailySummary,
} from '@/features/diary/telemetry/passive-daily';
import {
  INTRADAY_BUCKET_MS,
  parsePassiveIntradayDay,
} from '@/features/diary/telemetry/passive-intraday';

export type DemoTelemetryPattern = 'stable' | 'sleep_shift' | 'activity_drop' | 'phone_only_gap';

export interface DemoTelemetryInput {
  readonly pattern: DemoTelemetryPattern;
  readonly now: Date;
  readonly days?: number;
  readonly seed: number;
  readonly tzOffsetMin?: number;
  readonly trailingGapDays?: number;
}

const DEFAULT_DAYS = 30;
const SHIFT_WINDOW_DAYS = 6;

type Random = () => number;

function mulberry32(seed: number): Random {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function between(random: Random, low: number, high: number): number {
  return low + random() * (high - low);
}

function roundInt(random: Random, low: number, high: number): number {
  return Math.round(between(random, low, high));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function defaultTzOffsetMin(now: Date): number {
  const offset = -now.getTimezoneOffset();
  return offset === 0 ? 0 : offset;
}

function buildSleep(
  random: Random,
  dayStartMs: number,
  onsetLow: number,
  onsetHigh: number,
  durationLow: number,
  durationHigh: number,
  awakeningsLow: number,
  awakeningsHigh: number,
): PassiveSleepSummary {
  const onsetMin = roundInt(random, onsetLow, onsetHigh);
  const durationMin = roundInt(random, durationLow, durationHigh);
  const awakenings = roundInt(random, awakeningsLow, awakeningsHigh);
  const inBedMin = durationMin + awakenings * 3 + roundInt(random, 6, 16);
  const onsetMs = dayStartMs + onsetMin * MS_PER_MINUTE;
  const wakeMs = onsetMs + inBedMin * MS_PER_MINUTE;
  return {
    onsetMs,
    wakeMs,
    durationMin,
    awakenings,
    inBedMin,
  };
}

function skippedWearIndices(random: Random, totalDays: number): ReadonlySet<number> {
  if (totalDays < 10) return new Set();
  if (totalDays < 20) {
    return new Set([roundInt(random, 2, totalDays - 3)]);
  }
  const first = roundInt(random, 3, Math.floor(totalDays * 0.45));
  const second = roundInt(random, Math.floor(totalDays * 0.55), totalDays - 3);
  return new Set([first, second]);
}

interface DayTelemetrySample {
  readonly source: TelemetrySource;
  readonly wearableConnected: boolean;
  readonly deviceLabel?: string;
  readonly completeness: number;
  readonly sleep?: PassiveSleepSummary;
  readonly activity?: PassiveActivitySummary;
  readonly cardio?: PassiveCardioSummary;
}

function sampleDay(
  pattern: DemoTelemetryPattern,
  random: Random,
  dayStartMs: number,
  index: number,
  totalDays: number,
  skippedDays: ReadonlySet<number>,
): DayTelemetrySample {
  const shiftStart = Math.max(0, totalDays - SHIFT_WINDOW_DAYS);
  const inRecentWindow = index >= shiftStart;

  switch (pattern) {
    case 'stable': {
      if (skippedDays.has(index)) {
        return {
          source: 'health_connect',
          wearableConnected: true,
          deviceLabel: 'Xiaomi Smart Band 9',
          completeness: 0.3,
          activity: {
            steps: roundInt(random, 5800, 7400),
            activeMinutes: roundInt(random, 28, 48),
          },
        };
      }
      return {
        source: 'health_connect',
        wearableConnected: true,
        deviceLabel: 'Xiaomi Smart Band 9',
        completeness: round2(between(random, 0.85, 1.0)),
        sleep: buildSleep(random, dayStartMs, -30, 15, 440, 470, 0, 2),
        activity: {
          steps: roundInt(random, 6800, 8500),
          nightSteps: roundInt(random, 0, 45),
          activeMinutes: roundInt(random, 45, 75),
        },
        cardio: {
          restingHr: roundInt(random, 61, 65),
          sleepMeanHr: roundInt(random, 57, 61),
          hrvRmssd: roundInt(random, 42, 56),
        },
      };
    }

    case 'sleep_shift': {
      if (inRecentWindow) {
        return {
          source: 'health_connect',
          wearableConnected: true,
          deviceLabel: 'Xiaomi Smart Band 9',
          completeness: round2(between(random, 0.88, 1.0)),
          sleep: buildSleep(random, dayStartMs, 110, 150, 290, 330, 2, 5),
          activity: {
            steps: roundInt(random, 7800, 10400),
            nightSteps: roundInt(random, 250, 650),
            activeMinutes: roundInt(random, 65, 100),
          },
          cardio: {
            restingHr: roundInt(random, 70, 74),
            sleepMeanHr: roundInt(random, 66, 70),
            hrvRmssd: roundInt(random, 30, 40),
          },
        };
      }
      return {
        source: 'health_connect',
        wearableConnected: true,
        deviceLabel: 'Xiaomi Smart Band 9',
        completeness: round2(between(random, 0.88, 1.0)),
        sleep: buildSleep(random, dayStartMs, -30, -10, 435, 465, 0, 2),
        activity: {
          steps: roundInt(random, 6000, 7100),
          nightSteps: roundInt(random, 10, 60),
          activeMinutes: roundInt(random, 38, 60),
        },
        cardio: {
          restingHr: roundInt(random, 65, 68),
          sleepMeanHr: roundInt(random, 61, 64),
          hrvRmssd: roundInt(random, 38, 50),
        },
      };
    }

    case 'activity_drop': {
      if (inRecentWindow) {
        return {
          source: 'health_connect',
          wearableConnected: true,
          deviceLabel: 'Amazfit Band 7',
          completeness: round2(between(random, 0.82, 0.96)),
          sleep: buildSleep(random, dayStartMs, -15, 30, 445, 495, 2, 5),
          activity: {
            steps: roundInt(random, 1800, 2600),
            nightSteps: roundInt(random, 5, 35),
            activeMinutes: roundInt(random, 8, 18),
          },
          cardio: {
            restingHr: roundInt(random, 78, 81),
            sleepMeanHr: roundInt(random, 74, 77),
            hrvRmssd: roundInt(random, 24, 32),
          },
        };
      }
      return {
        source: 'health_connect',
        wearableConnected: true,
        deviceLabel: 'Amazfit Band 7',
        completeness: round2(between(random, 0.85, 0.98)),
        sleep: buildSleep(random, dayStartMs, -25, 10, 425, 455, 1, 3),
        activity: {
          steps: roundInt(random, 6300, 7300),
          nightSteps: roundInt(random, 10, 50),
          activeMinutes: roundInt(random, 40, 60),
        },
        cardio: {
          restingHr: roundInt(random, 67, 69),
          sleepMeanHr: roundInt(random, 63, 65),
          hrvRmssd: roundInt(random, 36, 46),
        },
      };
    }

    case 'phone_only_gap': {
      return {
        source: 'phone_steps',
        wearableConnected: false,
        completeness: round2(between(random, 0.7, 0.85)),
        activity: {
          steps: roundInt(random, 4200, 7600),
        },
      };
    }
  }
}

/**
 * Generates deterministic daily passive telemetry summaries sorted oldest → newest.
 * Every summary is validated via `parsePassiveDailySummary`.
 */
export function generateDemoPassiveTelemetry(
  input: DemoTelemetryInput,
): readonly PassiveDailySummary[] {
  const totalDays = Math.max(0, Math.floor(input.days ?? DEFAULT_DAYS));
  const trailingGapDays = Math.max(0, Math.min(totalDays, Math.floor(input.trailingGapDays ?? 0)));
  const emittedDays = totalDays - trailingGapDays;
  if (emittedDays === 0) return [];

  const random = mulberry32(input.seed);
  const tzOffsetMin = input.tzOffsetMin ?? defaultTzOffsetMin(input.now);
  const nowMs = input.now.getTime();
  const todayStartMs = localDayStartMs(nowMs, tzOffsetMin);
  const firstDayStartMs = todayStartMs - (totalDays - 1) * MS_PER_DAY;
  const skippedDays =
    input.pattern === 'stable' ? skippedWearIndices(random, totalDays) : new Set<number>();

  const summaries: PassiveDailySummary[] = [];
  for (let index = 0; index < emittedDays; index += 1) {
    const dayStartMs = firstDayStartMs + index * MS_PER_DAY;
    const sample = sampleDay(input.pattern, random, dayStartMs, index, totalDays, skippedDays);
    const eveningMs = dayStartMs + (22 * 60 + roundInt(random, 0, 55)) * MS_PER_MINUTE;
    const capturedAtMs = Math.min(nowMs, eveningMs);

    const candidate: PassiveDailySummary = {
      kind: 'passive_daily',
      dayStartMs,
      tzOffsetMin,
      source: sample.source,
      wearableConnected: sample.wearableConnected,
      ...(sample.deviceLabel ? { deviceLabel: sample.deviceLabel } : {}),
      completeness: sample.completeness,
      ...(sample.sleep ? { sleep: sample.sleep } : {}),
      ...(sample.activity ? { activity: sample.activity } : {}),
      ...(sample.cardio ? { cardio: sample.cardio } : {}),
      capturedAtMs,
    };

    summaries.push(parsePassiveDailySummary(candidate));
  }

  return summaries;
}

/**
 * Generates deterministic 14-day intraday 15-min HR buckets + sparse BP points for demo patients
 * with wearables, including realistic circadian baseline, post-dose mild autonomic drift, and an
 * occasional marked workout interval so exercise exclusion can be inspected on the timeline.
 */
export function generateDemoIntradayTelemetry(
  dailySummaries: readonly PassiveDailySummary[],
  seed: number,
  now: Date = new Date(),
): readonly PassiveIntradayDay[] {
  const wearableDays = dailySummaries.filter((summary) => summary.wearableConnected).slice(-14);
  if (wearableDays.length === 0) return [];

  const random = mulberry32(seed ^ 0x5a17_c3b1);
  const nowMs = now.getTime();
  const output: PassiveIntradayDay[] = [];

  for (let dayIdx = 0; dayIdx < wearableDays.length; dayIdx += 1) {
    const summary = wearableDays[dayIdx];
    if (!summary) continue;
    const baseResting = summary.cardio?.restingHr ?? summary.cardio?.sleepMeanHr ?? 64;
    const hrBuckets: PassiveIntradayHrBucket[] = [];
    // Insert a 45-min afternoon workout every 3rd day so workout dimming & exclusion are visible.
    const hasWorkout = dayIdx % 3 === 1;
    const workoutStartSlot = 72; // 18:00
    const workoutEndSlot = 75; // 18:45
    // Insert a realistic 1-hour charging gap mid-afternoon every 4th day to verify gap breaking.
    const hasChargingGap = dayIdx % 4 === 2;

    for (let slot = 0; slot < 96; slot += 1) {
      const bucketStartMs = summary.dayStartMs + slot * INTRADAY_BUCKET_MS;
      if (bucketStartMs > nowMs) break;
      if (hasChargingGap && slot >= 58 && slot <= 61) continue;

      const hour = slot / 4;
      const inSleep =
        summary.sleep != null
          ? bucketStartMs >= summary.sleep.onsetMs && bucketStartMs < summary.sleep.wakeMs
          : hour < 6.5 || hour >= 23.25;
      const inWorkout = hasWorkout && slot >= workoutStartSlot && slot < workoutEndSlot;

      let targetBpm: number;
      if (inWorkout) {
        targetBpm = 136 + between(random, -6, 14);
      } else if (inSleep) {
        targetBpm = baseResting - 4 + Math.sin(hour * 0.7) * 2.5 + between(random, -2, 2);
      } else {
        // Circadian curve + mild late-morning & evening dose-window elevation.
        const circadian = 9 + 5 * Math.sin(((hour - 8) / 14) * Math.PI);
        const morningWindow = hour >= 10 && hour <= 14 ? 6.5 : 0;
        const eveningWindow = hour >= 21.5 && hour <= 23.5 ? 5.0 : 0;
        targetBpm =
          baseResting + circadian + morningWindow + eveningWindow + between(random, -3.5, 4);
      }

      const meanBpm = Math.round(Math.max(42, Math.min(185, targetBpm)) * 10) / 10;
      const spread = inWorkout ? 8 : inSleep ? 2.5 : 4.5;
      const minBpm = Math.round(Math.max(38, meanBpm - spread) * 10) / 10;
      const maxBpm = Math.round(Math.min(200, meanBpm + spread) * 10) / 10;
      hrBuckets.push({
        bucketStartMs,
        meanBpm,
        minBpm,
        maxBpm,
        sampleCount: inWorkout ? 15 : 3,
        ...(inWorkout ? { inWorkout: true } : {}),
        ...(inSleep ? { inSleep: true } : {}),
      });
    }

    const bpPoints: PassiveBloodPressurePoint[] = [];
    const morningBpAt = summary.dayStartMs + 8.5 * 60 * MS_PER_MINUTE;
    const eveningBpAt = summary.dayStartMs + 21.5 * 60 * MS_PER_MINUTE;
    if (morningBpAt <= nowMs) {
      bpPoints.push({
        atMs: Math.trunc(morningBpAt),
        systolic: roundInt(random, 114, 124),
        diastolic: roundInt(random, 72, 80),
      });
    }
    if (eveningBpAt <= nowMs) {
      bpPoints.push({
        atMs: Math.trunc(eveningBpAt),
        systolic: roundInt(random, 110, 122),
        diastolic: roundInt(random, 68, 78),
      });
    }

    if (hrBuckets.length > 0 || bpPoints.length > 0) {
      output.push(
        parsePassiveIntradayDay({
          kind: 'passive_intraday',
          dayStartMs: summary.dayStartMs,
          tzOffsetMin: summary.tzOffsetMin,
          source: summary.source,
          ...(summary.deviceLabel ? { deviceLabel: summary.deviceLabel } : {}),
          bucketMinutes: 15,
          hrBuckets,
          ...(bpPoints.length > 0 ? { bpPoints } : {}),
          restingHr: Math.round(baseResting * 10) / 10,
          capturedAtMs: summary.capturedAtMs,
        }),
      );
    }
  }

  return output;
}
