/**
 * Pure intraday vitals trace builder and descriptive phase–vitals correlation engine.
 *
 * Combines opt-in 15-min wearable vitals (`PassiveIntradayDay`) with manual `DiaryEntry`
 * pulse/BP measurements on the same Unix-ms axis. Splits HR traces cleanly at sampling gaps,
 * marks workout segments so they are visually dimmed and excluded from dose-phase averages,
 * and emits strictly descriptive (non-diagnostic) summaries across PK windows.
 */
import type { PassiveDailySummary, PassiveIntradayDay } from '@localmed/contracts';
import type { DiaryEntry } from '@/features/diary/diary-model';
import {
  MS_PER_HOUR,
  MS_PER_MINUTE,
  type PkTimelineModel,
  type TimelineDoseEvent,
} from '@/features/diary/pk/pk-engine';

/** Maximum gap between consecutive HR points before the trace breaks cleanly (45 min). */
export const MAX_HR_GAP_MS = 45 * MS_PER_MINUTE;

export interface TimelineHrPoint {
  readonly atMs: number;
  readonly meanBpm: number;
  readonly minBpm: number;
  readonly maxBpm: number;
  readonly inWorkout: boolean;
  readonly inSleep: boolean;
  readonly source: 'wearable' | 'manual';
}

export interface TimelineBpPoint {
  readonly atMs: number;
  readonly systolic: number;
  readonly diastolic: number;
  readonly source: 'wearable' | 'manual';
}

export interface TimelineVitalsTrace {
  readonly points: readonly TimelineHrPoint[];
  /** Contiguous HR segments broken at gaps > `MAX_HR_GAP_MS`. */
  readonly runs: readonly (readonly TimelineHrPoint[])[];
  readonly bpPoints: readonly TimelineBpPoint[];
  /** Personal resting HR reference (from intraday/daily telemetry), if known. */
  readonly restingHr?: number | undefined;
  /** Fixed bpm scale `[low, high]` snapped to 10-bpm steps (at least 20 bpm wide). */
  readonly hrAxis: readonly [number, number];
  readonly workoutBucketCount: number;
  readonly hasWearableData: boolean;
}

export interface DosePhaseVitalsSummary {
  readonly eventId: string;
  readonly itemId: string;
  readonly drugName: string;
  readonly doseAtMs: number;
  readonly tmaxHours: number;
  readonly preDoseMeanBpm?: number | undefined;
  readonly peakWindowMeanBpm?: number | undefined;
  readonly declineWindowMeanBpm?: number | undefined;
  readonly deltaPeakVsPre?: number | undefined;
  readonly deltaPeakVsResting?: number | undefined;
  readonly workoutExcludedCount: number;
  readonly sampleCountInPeak: number;
}

export interface DrugWindowCorrelationOverview {
  readonly itemId: string;
  readonly drugName: string;
  readonly observationDays: number;
  readonly daysWithPeakElevation: number;
  readonly meanDeltaPeakVsPre?: number | undefined;
  readonly meanDeltaPeakVsResting?: number | undefined;
  readonly meanPeakBpm?: number | undefined;
  readonly workoutExcludedTotal: number;
  /** Concise, strictly descriptive Russian line (zero diagnostic claims). */
  readonly summaryText: string;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function meanOf(values: readonly number[]): number | undefined {
  if (values.length === 0) return undefined;
  let sum = 0;
  for (const v of values) sum += v;
  return sum / values.length;
}

/**
 * Extracts and merges intraday wearable vitals and manual diary measurements inside
 * `[windowStartMs, windowEndMs]`.
 */
export function buildTimelineVitalsTrace(input: {
  readonly intradayDays?: readonly PassiveIntradayDay[] | undefined;
  readonly dailySummaries?: readonly PassiveDailySummary[] | undefined;
  readonly entries: readonly DiaryEntry[];
  readonly windowStartMs: number;
  readonly windowEndMs: number;
}): TimelineVitalsTrace {
  const { intradayDays = [], dailySummaries = [], entries, windowStartMs, windowEndMs } = input;
  const points: TimelineHrPoint[] = [];
  const bpPoints: TimelineBpPoint[] = [];
  const restingCandidates: number[] = [];
  let hasWearableData = false;

  for (const day of intradayDays) {
    if (day.restingHr !== undefined && Number.isFinite(day.restingHr)) {
      restingCandidates.push(day.restingHr);
    }
    for (const bucket of day.hrBuckets) {
      const centerMs = bucket.bucketStartMs + Math.round((day.bucketMinutes * MS_PER_MINUTE) / 2);
      if (centerMs < windowStartMs || centerMs > windowEndMs) continue;
      hasWearableData = true;
      points.push({
        atMs: centerMs,
        meanBpm: bucket.meanBpm,
        minBpm: bucket.minBpm,
        maxBpm: bucket.maxBpm,
        inWorkout: bucket.inWorkout === true,
        inSleep: bucket.inSleep === true,
        source: 'wearable',
      });
    }
    for (const bp of day.bpPoints ?? []) {
      if (bp.atMs < windowStartMs || bp.atMs > windowEndMs) continue;
      bpPoints.push({
        atMs: bp.atMs,
        systolic: bp.systolic,
        diastolic: bp.diastolic,
        source: 'wearable',
      });
    }
  }

  for (const summary of dailySummaries) {
    const hr = summary.cardio?.restingHr ?? summary.cardio?.sleepMeanHr;
    if (hr !== undefined && Number.isFinite(hr)) {
      restingCandidates.push(hr);
    }
  }

  // Merge manual pulse and blood-pressure entries from the diary so PWA users get vitals too.
  for (const entry of entries) {
    const atMs = Date.parse(entry.at);
    if (!Number.isFinite(atMs) || atMs < windowStartMs || atMs > windowEndMs) continue;
    const pulse = entry.values['pulse'];
    if (typeof pulse === 'number' && Number.isFinite(pulse) && pulse >= 25 && pulse <= 240) {
      points.push({
        atMs,
        meanBpm: round1(pulse),
        minBpm: round1(pulse),
        maxBpm: round1(pulse),
        inWorkout: false,
        inSleep: false,
        source: 'manual',
      });
    }
    const sys = entry.values['systolic'];
    const dia = entry.values['diastolic'];
    if (
      typeof sys === 'number' &&
      typeof dia === 'number' &&
      Number.isFinite(sys) &&
      Number.isFinite(dia) &&
      sys >= 50 &&
      sys <= 280 &&
      dia >= 30 &&
      dia < sys
    ) {
      bpPoints.push({
        atMs,
        systolic: Math.round(sys),
        diastolic: Math.round(dia),
        source: 'manual',
      });
    }
  }

  const sortedPoints = points.toSorted((a, b) => a.atMs - b.atMs);
  const sortedBp = bpPoints.toSorted((a, b) => a.atMs - b.atMs);

  // Split into contiguous runs broken at gaps > MAX_HR_GAP_MS.
  const runs: TimelineHrPoint[][] = [];
  let currentRun: TimelineHrPoint[] = [];
  for (const pt of sortedPoints) {
    const prev = currentRun[currentRun.length - 1];
    if (prev && pt.atMs - prev.atMs > MAX_HR_GAP_MS) {
      runs.push(currentRun);
      currentRun = [pt];
    } else {
      currentRun.push(pt);
    }
  }
  if (currentRun.length > 0) runs.push(currentRun);

  const restingHr = restingCandidates.length
    ? round1(
        restingCandidates.slice(-7).reduce((s, v) => s + v, 0) /
          Math.min(7, restingCandidates.length),
      )
    : undefined;

  let minBpm = Number.POSITIVE_INFINITY;
  let maxBpm = Number.NEGATIVE_INFINITY;
  let workoutBucketCount = 0;
  for (const pt of sortedPoints) {
    if (pt.inWorkout) workoutBucketCount += 1;
    if (pt.minBpm < minBpm) minBpm = pt.minBpm;
    if (pt.maxBpm > maxBpm) maxBpm = pt.maxBpm;
  }
  if (restingHr !== undefined) {
    if (restingHr < minBpm) minBpm = restingHr;
    if (restingHr > maxBpm) maxBpm = restingHr;
  }

  let axisLow = 50;
  let axisHigh = 110;
  if (Number.isFinite(minBpm) && Number.isFinite(maxBpm)) {
    axisLow = Math.max(30, Math.floor((minBpm - 6) / 10) * 10);
    axisHigh = Math.min(220, Math.ceil((maxBpm + 6) / 10) * 10);
    if (axisHigh - axisLow < 20) axisHigh = axisLow + 20;
  }

  return {
    points: sortedPoints,
    runs,
    bpPoints: sortedBp,
    restingHr,
    hrAxis: [axisLow, axisHigh],
    workoutBucketCount,
    hasWearableData,
  };
}

/** O(log n) lookup of nearest HR point inside a contiguous run (returns undefined inside gaps). */
export function hrAtTimestamp(
  trace: TimelineVitalsTrace,
  atMs: number,
): TimelineHrPoint | undefined {
  for (const run of trace.runs) {
    const first = run[0];
    const last = run[run.length - 1];
    if (!first || !last) continue;
    if (atMs < first.atMs - 10 * MS_PER_MINUTE || atMs > last.atMs + 10 * MS_PER_MINUTE) continue;
    let best = first;
    let bestDist = Math.abs(first.atMs - atMs);
    for (const pt of run) {
      const dist = Math.abs(pt.atMs - atMs);
      if (dist < bestDist) {
        best = pt;
        bestDist = dist;
      }
    }
    return bestDist <= MAX_HR_GAP_MS / 2 ? best : undefined;
  }
  return undefined;
}

/**
 * Evaluates descriptive heart-rate changes across pre-dose, Tmax peak window, and decline window
 * for one modeled intake event. Excludes workout buckets strictly.
 */
export function evaluateDosePhaseVitals(
  event: TimelineDoseEvent,
  trace: TimelineVitalsTrace,
): DosePhaseVitalsSummary | undefined {
  if (event.state !== 'taken' || !event.pk.modeled) return undefined;
  const tmaxHours = event.pk.median.tmaxHours;
  const halfLifeHours = event.pk.median.halfLifeHours;
  const preStart = event.atMs - 2 * MS_PER_HOUR;
  const peakStart = event.atMs + Math.max(0.25, tmaxHours * 0.4) * MS_PER_HOUR;
  const peakEndHours = Math.min(8, Math.max(1.5, tmaxHours * 1.6));
  const peakEnd = event.atMs + peakEndHours * MS_PER_HOUR;
  const declineEnd = event.atMs + Math.min(12, Math.max(peakEndHours, halfLifeHours)) * MS_PER_HOUR;

  const preValues: number[] = [];
  const peakValues: number[] = [];
  const declineValues: number[] = [];
  let workoutExcludedCount = 0;

  for (const pt of trace.points) {
    if (pt.atMs < preStart || pt.atMs > declineEnd) continue;
    if (pt.inWorkout) {
      workoutExcludedCount += 1;
      continue;
    }
    if (pt.atMs < event.atMs) {
      preValues.push(pt.meanBpm);
    } else if (pt.atMs >= peakStart && pt.atMs <= peakEnd) {
      peakValues.push(pt.meanBpm);
    } else if (pt.atMs > peakEnd) {
      declineValues.push(pt.meanBpm);
    }
  }

  const preMean = meanOf(preValues);
  const peakMean = meanOf(peakValues);
  const declineMean = meanOf(declineValues);
  const deltaPeakVsPre =
    peakMean !== undefined && preMean !== undefined ? round1(peakMean - preMean) : undefined;
  const deltaPeakVsResting =
    peakMean !== undefined && trace.restingHr !== undefined
      ? round1(peakMean - trace.restingHr)
      : undefined;

  return {
    eventId: event.id,
    itemId: event.itemId,
    drugName: event.drugName,
    doseAtMs: event.atMs,
    tmaxHours,
    preDoseMeanBpm: preMean !== undefined ? round1(preMean) : undefined,
    peakWindowMeanBpm: peakMean !== undefined ? round1(peakMean) : undefined,
    declineWindowMeanBpm: declineMean !== undefined ? round1(declineMean) : undefined,
    deltaPeakVsPre,
    deltaPeakVsResting,
    workoutExcludedCount,
    sampleCountInPeak: peakValues.length,
  };
}

/** Evaluates phase-vitals summaries for all modeled taken doses inside the timeline. */
export function summarizeTimelinePhaseVitals(
  timeline: PkTimelineModel,
  trace: TimelineVitalsTrace,
): readonly DosePhaseVitalsSummary[] {
  const summaries: DosePhaseVitalsSummary[] = [];
  for (const event of timeline.allEvents) {
    const summary = evaluateDosePhaseVitals(event, trace);
    if (
      summary &&
      (summary.peakWindowMeanBpm !== undefined || summary.preDoseMeanBpm !== undefined)
    ) {
      summaries.push(summary);
    }
  }
  return summaries;
}

/** Aggregates per-drug descriptive observations across one or more days of summaries. */
export function buildDrugCorrelationOverviews(
  summaries: readonly DosePhaseVitalsSummary[],
): readonly DrugWindowCorrelationOverview[] {
  const byDrug = new Map<string, DosePhaseVitalsSummary[]>();
  for (const s of summaries) {
    const list = byDrug.get(s.itemId) ?? [];
    list.push(s);
    byDrug.set(s.itemId, list);
  }
  const overviews: DrugWindowCorrelationOverview[] = [];
  for (const [itemId, list] of byDrug) {
    const first = list[0];
    if (!first) continue;
    const peakBpms = list
      .map((s) => s.peakWindowMeanBpm)
      .filter((v): v is number => v !== undefined);
    const deltasPre = list.map((s) => s.deltaPeakVsPre).filter((v): v is number => v !== undefined);
    const deltasRest = list
      .map((s) => s.deltaPeakVsResting)
      .filter((v): v is number => v !== undefined);
    const workoutExcludedTotal = list.reduce((sum, s) => sum + s.workoutExcludedCount, 0);
    const daysWithPeakElevation = deltasPre.filter((d) => d >= 5).length;

    const meanPeak = meanOf(peakBpms);
    const meanPre = meanOf(deltasPre);
    const meanRest = meanOf(deltasRest);

    const parts: string[] = [];
    if (meanPeak !== undefined) parts.push(`окно Tmax: ${Math.round(meanPeak)} уд/мин`);
    if (meanPre !== undefined) {
      const sign = meanPre > 0 ? '+' : '';
      parts.push(`${sign}${round1(meanPre)} к предприёму`);
    } else if (meanRest !== undefined) {
      const sign = meanRest > 0 ? '+' : '';
      parts.push(`${sign}${round1(meanRest)} к покою`);
    }
    if (workoutExcludedTotal > 0) parts.push('тренировки исключены');

    if (parts.length === 0) continue;
    overviews.push({
      itemId,
      drugName: first.drugName,
      observationDays: list.length,
      daysWithPeakElevation,
      meanDeltaPeakVsPre: meanPre !== undefined ? round1(meanPre) : undefined,
      meanDeltaPeakVsResting: meanRest !== undefined ? round1(meanRest) : undefined,
      meanPeakBpm: meanPeak !== undefined ? round1(meanPeak) : undefined,
      workoutExcludedTotal,
      summaryText: parts.join(' · '),
    });
  }
  return overviews;
}
