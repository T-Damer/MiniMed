/**
 * Pure, deterministic telemetry data-quality and shift-to-event research metrics for clinical
 * pilot evaluation and dissertation cohort exports.
 *
 * Scientific invariants:
 *   - All timestamps are Unix epoch milliseconds; calendar-day alignment uses `localDayIndex`.
 *   - Zero `Date.now()`, zero DOM, zero network or storage dependencies.
 *   - Sustained shifts are coalesced across consecutive active days into distinct episodes so a
 *     multi-day shift counts as 1 episode rather than 1 per trailing day.
 *   - Lead times measure positive calendar-day intervals (`1..leadWindowMaxDays`) from the closest
 *     preceding physiological shift episode's `detectedAtMs` to each clinical event.
 */
import type { PassiveDailySummary } from '@localmed/contracts';

import {
  analyzePassiveTelemetry,
  type BaselineConfig,
  DEFAULT_BASELINE_CONFIG,
  median,
  type PassiveShiftFlag,
  type PassiveShiftKind,
} from './baseline';
import { localDayIndex, MS_PER_DAY, MS_PER_MINUTE } from './passive-daily';

const DEFAULT_LEAD_WINDOW_MAX_DAYS = 21;
const DAYS_PER_PATIENT_MONTH = 30;
const WEEKDAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;

type WeekdayKey = (typeof WEEKDAY_KEYS)[number];

export interface WeekdayMissingness {
  readonly mon: number;
  readonly tue: number;
  readonly wed: number;
  readonly thu: number;
  readonly fri: number;
  readonly sat: number;
  readonly sun: number;
}

export interface ShiftEpisode {
  readonly kind: PassiveShiftKind;
  readonly startMs: number;
  readonly detectedAtMs: number;
  readonly endMs: number;
  readonly days: number;
}

export interface PatientTelemetryQuality {
  readonly observedDays: number;
  readonly validDays: number;
  readonly validPct: number;
  readonly wearableDays: number;
  readonly phoneOnlyDays: number;
  readonly sleepValidDays: number;
  readonly hrValidDays: number;
  readonly missingByWeekdayPct: WeekdayMissingness;
  readonly shiftEpisodes: readonly ShiftEpisode[];
  readonly shiftsPerPatientMonth: number;
  readonly leadTimeDays: readonly number[];
  readonly medianLeadTimeDays: number | null;
}

export interface CohortTelemetrySummary {
  readonly patientCount: number;
  readonly totalObservedDays: number;
  readonly totalValidDays: number;
  readonly validPct: number;
  readonly wearablePct: number;
  readonly totalShiftEpisodes: number;
  readonly shiftsPerPatientMonth: number;
  readonly medianLeadTimeDays: number | null;
  readonly missingByWeekdayPct: WeekdayMissingness;
}

export interface ComputePatientTelemetryQualityInput {
  readonly summaries: readonly PassiveDailySummary[];
  readonly diaryEntryTimesMs?: readonly number[];
  readonly clinicalEventTimesMs?: readonly number[];
  readonly startMs: number;
  readonly endMs: number;
  readonly tzOffsetMin?: number;
  readonly config?: Partial<BaselineConfig>;
  readonly leadWindowMaxDays?: number;
}

const ZERO_WEEKDAY_MISSINGNESS: WeekdayMissingness = {
  mon: 0,
  tue: 0,
  wed: 0,
  thu: 0,
  fri: 0,
  sat: 0,
  sun: 0,
};

const PHYSIOLOGICAL_SHIFT_KINDS: ReadonlySet<PassiveShiftKind> = new Set([
  'sleep_shortening',
  'sleep_phase_shift',
  'activity_drop',
  'resting_hr_rise',
]);

function assertValidUnixMs(value: number, name: string): void {
  if (!Number.isFinite(value)) {
    throw new RangeError(`Invalid Unix timestamp for ${name}: ${value}`);
  }
}

function round1(value: number): number {
  const rounded = Math.round(value * 10) / 10;
  return rounded === 0 ? 0 : rounded;
}

function round2(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return rounded === 0 ? 0 : rounded;
}

function weekdayFromDayIndex(dayIdx: number): WeekdayKey {
  // 1970-01-01 (dayIdx 0) was Thursday -> index 3 in Mon(0)..Sun(6).
  const index = (((dayIdx + 3) % 7) + 7) % 7;
  return WEEKDAY_KEYS[index] ?? 'mon';
}

function dayStartMsFromDayIndex(dayIdx: number, tzOffsetMin: number): number {
  return dayIdx * MS_PER_DAY - Math.trunc(tzOffsetMin) * MS_PER_MINUTE;
}

function preferSummary(existing: PassiveDailySummary, incoming: PassiveDailySummary): boolean {
  if (incoming.capturedAtMs > existing.capturedAtMs) return true;
  if (incoming.capturedAtMs < existing.capturedAtMs) return false;
  if (incoming.completeness > existing.completeness) return true;
  if (incoming.completeness < existing.completeness) return false;
  return incoming.wearableConnected && !existing.wearableConnected;
}

function indexSummariesByDay(
  summaries: readonly PassiveDailySummary[],
): ReadonlyMap<number, PassiveDailySummary> {
  const byDay = new Map<number, PassiveDailySummary>();
  for (const summary of summaries) {
    const dayIdx = localDayIndex(summary.dayStartMs, summary.tzOffsetMin);
    const current = byDay.get(dayIdx);
    if (!current || preferSummary(current, summary)) {
      byDay.set(dayIdx, summary);
    }
  }
  return byDay;
}

function hasValidHr(summary: PassiveDailySummary): boolean {
  const hr = summary.cardio?.sleepMeanHr ?? summary.cardio?.restingHr;
  return hr !== undefined && Number.isFinite(hr);
}

interface MutableShiftEpisode {
  readonly kind: PassiveShiftKind;
  readonly startMs: number;
  readonly detectedAtMs: number;
  endMs: number;
  days: number;
}

function coalesceShiftEpisodes(
  sortedSummaries: readonly PassiveDailySummary[],
  diaryEntryTimesMs: readonly number[],
  startDayIdx: number,
  endDayIdx: number,
  tzOffsetMin: number,
  config: Partial<BaselineConfig> | undefined,
): readonly ShiftEpisode[] {
  const completed: ShiftEpisode[] = [];
  const activeByKind = new Map<PassiveShiftKind, MutableShiftEpisode>();

  for (let dayIdx = startDayIdx; dayIdx <= endDayIdx; dayIdx += 1) {
    const asOfMs = dayStartMsFromDayIndex(dayIdx, tzOffsetMin);
    const scopedSummaries = sortedSummaries.filter(
      (summary) => localDayIndex(summary.dayStartMs, summary.tzOffsetMin) <= dayIdx,
    );
    const analysis = analyzePassiveTelemetry({
      summaries: scopedSummaries,
      diaryEntryTimesMs,
      asOfMs,
      tzOffsetMin,
      ...(config ? { config } : {}),
    });

    const activeKindsToday = new Set<PassiveShiftKind>();
    for (const flag of analysis.flags) {
      activeKindsToday.add(flag.kind);
      updateActiveEpisode(activeByKind, flag, asOfMs);
    }

    for (const [kind, episode] of activeByKind.entries()) {
      if (!activeKindsToday.has(kind)) {
        completed.push({ ...episode });
        activeByKind.delete(kind);
      }
    }
  }

  for (const episode of activeByKind.values()) {
    completed.push({ ...episode });
  }

  return completed.toSorted(
    (left, right) =>
      left.detectedAtMs - right.detectedAtMs ||
      left.startMs - right.startMs ||
      left.kind.localeCompare(right.kind),
  );
}

function updateActiveEpisode(
  activeByKind: Map<PassiveShiftKind, MutableShiftEpisode>,
  flag: PassiveShiftFlag,
  detectedAtMs: number,
): void {
  const existing = activeByKind.get(flag.kind);
  if (existing) {
    existing.endMs = Math.max(existing.endMs, flag.endMs);
    existing.days = Math.max(existing.days, flag.days);
    return;
  }
  activeByKind.set(flag.kind, {
    kind: flag.kind,
    startMs: flag.startMs,
    detectedAtMs,
    endMs: flag.endMs,
    days: flag.days,
  });
}

function computeLeadTimes(
  episodes: readonly ShiftEpisode[],
  clinicalEventTimesMs: readonly number[],
  tzOffsetMin: number,
  leadWindowMaxDays: number,
): readonly number[] {
  const physiologicalDetectedDays = episodes
    .filter((episode) => PHYSIOLOGICAL_SHIFT_KINDS.has(episode.kind))
    .map((episode) => localDayIndex(episode.detectedAtMs, tzOffsetMin));

  if (physiologicalDetectedDays.length === 0 || clinicalEventTimesMs.length === 0) {
    return [];
  }

  const sortedEvents = [...clinicalEventTimesMs].toSorted((left, right) => left - right);
  const leadTimes: number[] = [];

  for (const eventMs of sortedEvents) {
    const eventDayIdx = localDayIndex(eventMs, tzOffsetMin);
    let shortestLead: number | null = null;
    for (const detectedDayIdx of physiologicalDetectedDays) {
      const diffDays = eventDayIdx - detectedDayIdx;
      if (diffDays < 1 || diffDays > leadWindowMaxDays) continue;
      if (shortestLead === null || diffDays < shortestLead) {
        shortestLead = diffDays;
      }
    }
    if (shortestLead !== null) {
      leadTimes.push(shortestLead);
    }
  }

  return leadTimes;
}

/**
 * Computes pure, deterministic telemetry coverage, weekday missingness, coalesced sustained-shift
 * episodes, and shift-to-event lead times for a single patient over `[startMs, endMs]`.
 */
export function computePatientTelemetryQuality(
  input: ComputePatientTelemetryQualityInput,
): PatientTelemetryQuality {
  assertValidUnixMs(input.startMs, 'startMs');
  assertValidUnixMs(input.endMs, 'endMs');

  const diaryEntryTimesMs = input.diaryEntryTimesMs ?? [];
  for (const entryMs of diaryEntryTimesMs) {
    assertValidUnixMs(entryMs, 'diaryEntryTimesMs');
  }
  const clinicalEventTimesMs = input.clinicalEventTimesMs ?? [];
  for (const eventMs of clinicalEventTimesMs) {
    assertValidUnixMs(eventMs, 'clinicalEventTimesMs');
  }

  const byDay = indexSummariesByDay(input.summaries);
  const sortedSummaries = [...byDay.values()].toSorted(
    (left, right) => left.dayStartMs - right.dayStartMs,
  );
  const tzOffsetMin = Math.trunc(input.tzOffsetMin ?? sortedSummaries.at(-1)?.tzOffsetMin ?? 0);
  const minCompleteness = input.config?.minCompleteness ?? DEFAULT_BASELINE_CONFIG.minCompleteness;
  const leadWindowMaxDays = Math.max(
    0,
    Math.trunc(input.leadWindowMaxDays ?? DEFAULT_LEAD_WINDOW_MAX_DAYS),
  );

  const startDayIdx = localDayIndex(input.startMs, tzOffsetMin);
  const endDayIdx = localDayIndex(input.endMs, tzOffsetMin);
  if (endDayIdx < startDayIdx) {
    return {
      observedDays: 0,
      validDays: 0,
      validPct: 0,
      wearableDays: 0,
      phoneOnlyDays: 0,
      sleepValidDays: 0,
      hrValidDays: 0,
      missingByWeekdayPct: { ...ZERO_WEEKDAY_MISSINGNESS },
      shiftEpisodes: [],
      shiftsPerPatientMonth: 0,
      leadTimeDays: [],
      medianLeadTimeDays: null,
    };
  }

  const observedDays = endDayIdx - startDayIdx + 1;
  let validDays = 0;
  let wearableDays = 0;
  let phoneOnlyDays = 0;
  let sleepValidDays = 0;
  let hrValidDays = 0;

  const weekdayTotal: Record<WeekdayKey, number> = {
    mon: 0,
    tue: 0,
    wed: 0,
    thu: 0,
    fri: 0,
    sat: 0,
    sun: 0,
  };
  const weekdayMissing: Record<WeekdayKey, number> = {
    mon: 0,
    tue: 0,
    wed: 0,
    thu: 0,
    fri: 0,
    sat: 0,
    sun: 0,
  };

  for (let dayIdx = startDayIdx; dayIdx <= endDayIdx; dayIdx += 1) {
    const weekday = weekdayFromDayIndex(dayIdx);
    weekdayTotal[weekday] += 1;

    const summary = byDay.get(dayIdx);
    const isValid = summary !== undefined && summary.completeness >= minCompleteness;
    if (!isValid) {
      weekdayMissing[weekday] += 1;
      continue;
    }

    validDays += 1;
    if (summary.wearableConnected) {
      wearableDays += 1;
    } else {
      phoneOnlyDays += 1;
    }
    if (summary.sleep) {
      sleepValidDays += 1;
    }
    if (hasValidHr(summary)) {
      hrValidDays += 1;
    }
  }

  const missingByWeekdayPct: WeekdayMissingness = {
    mon: weekdayTotal.mon > 0 ? round1((weekdayMissing.mon / weekdayTotal.mon) * 100) : 0,
    tue: weekdayTotal.tue > 0 ? round1((weekdayMissing.tue / weekdayTotal.tue) * 100) : 0,
    wed: weekdayTotal.wed > 0 ? round1((weekdayMissing.wed / weekdayTotal.wed) * 100) : 0,
    thu: weekdayTotal.thu > 0 ? round1((weekdayMissing.thu / weekdayTotal.thu) * 100) : 0,
    fri: weekdayTotal.fri > 0 ? round1((weekdayMissing.fri / weekdayTotal.fri) * 100) : 0,
    sat: weekdayTotal.sat > 0 ? round1((weekdayMissing.sat / weekdayTotal.sat) * 100) : 0,
    sun: weekdayTotal.sun > 0 ? round1((weekdayMissing.sun / weekdayTotal.sun) * 100) : 0,
  };

  const shiftEpisodes = coalesceShiftEpisodes(
    sortedSummaries,
    diaryEntryTimesMs,
    startDayIdx,
    endDayIdx,
    tzOffsetMin,
    input.config,
  );
  const leadTimeDays = computeLeadTimes(
    shiftEpisodes,
    clinicalEventTimesMs,
    tzOffsetMin,
    leadWindowMaxDays,
  );

  return {
    observedDays,
    validDays,
    validPct: observedDays > 0 ? round1((validDays / observedDays) * 100) : 0,
    wearableDays,
    phoneOnlyDays,
    sleepValidDays,
    hrValidDays,
    missingByWeekdayPct,
    shiftEpisodes,
    shiftsPerPatientMonth:
      observedDays > 0 ? round2((shiftEpisodes.length * DAYS_PER_PATIENT_MONTH) / observedDays) : 0,
    leadTimeDays,
    medianLeadTimeDays: median(leadTimeDays),
  };
}

/**
 * Aggregates patient-level telemetry quality and shift-to-event metrics into a cohort summary.
 */
export function summarizeCohortTelemetryQuality(
  patients: readonly PatientTelemetryQuality[],
): CohortTelemetrySummary {
  const patientCount = patients.length;
  if (patientCount === 0) {
    return {
      patientCount: 0,
      totalObservedDays: 0,
      totalValidDays: 0,
      validPct: 0,
      wearablePct: 0,
      totalShiftEpisodes: 0,
      shiftsPerPatientMonth: 0,
      medianLeadTimeDays: null,
      missingByWeekdayPct: { ...ZERO_WEEKDAY_MISSINGNESS },
    };
  }

  let totalObservedDays = 0;
  let totalValidDays = 0;
  let totalWearableDays = 0;
  let totalShiftEpisodes = 0;
  const allLeadTimes: number[] = [];
  const weightedWeekdayMissing: Record<WeekdayKey, number> = {
    mon: 0,
    tue: 0,
    wed: 0,
    thu: 0,
    fri: 0,
    sat: 0,
    sun: 0,
  };

  for (const patient of patients) {
    totalObservedDays += patient.observedDays;
    totalValidDays += patient.validDays;
    totalWearableDays += patient.wearableDays;
    totalShiftEpisodes += patient.shiftEpisodes.length;
    for (const lead of patient.leadTimeDays) {
      allLeadTimes.push(lead);
    }
    if (patient.observedDays > 0) {
      for (const key of WEEKDAY_KEYS) {
        weightedWeekdayMissing[key] += patient.missingByWeekdayPct[key] * patient.observedDays;
      }
    }
  }

  const missingByWeekdayPct: WeekdayMissingness =
    totalObservedDays > 0
      ? {
          mon: round1(weightedWeekdayMissing.mon / totalObservedDays),
          tue: round1(weightedWeekdayMissing.tue / totalObservedDays),
          wed: round1(weightedWeekdayMissing.wed / totalObservedDays),
          thu: round1(weightedWeekdayMissing.thu / totalObservedDays),
          fri: round1(weightedWeekdayMissing.fri / totalObservedDays),
          sat: round1(weightedWeekdayMissing.sat / totalObservedDays),
          sun: round1(weightedWeekdayMissing.sun / totalObservedDays),
        }
      : { ...ZERO_WEEKDAY_MISSINGNESS };

  return {
    patientCount,
    totalObservedDays,
    totalValidDays,
    validPct: totalObservedDays > 0 ? round1((totalValidDays / totalObservedDays) * 100) : 0,
    wearablePct: totalObservedDays > 0 ? round1((totalWearableDays / totalObservedDays) * 100) : 0,
    totalShiftEpisodes,
    shiftsPerPatientMonth:
      totalObservedDays > 0
        ? round2((totalShiftEpisodes * DAYS_PER_PATIENT_MONTH) / totalObservedDays)
        : 0,
    medianLeadTimeDays: median(allLeadTimes),
    missingByWeekdayPct,
  };
}
