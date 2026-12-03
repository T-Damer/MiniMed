import type { PassiveIntradayDay } from '@localmed/contracts';
import { describe, expect, it } from 'vitest';
import { CARE_DOSE_FIELD } from '@/features/diary/diary-care';
import type { DiaryEntry, DiaryInvitation } from '@/features/diary/diary-model';
import { buildPkTimeline, MS_PER_HOUR, MS_PER_MINUTE } from './pk-engine';
import { evaluatePlanDrugNames, evaluateTimelineInteractions } from './pk-timeline-interactions';
import {
  buildDrugCorrelationOverviews,
  buildTimelineVitalsTrace,
  hrAtTimestamp,
  summarizeTimelinePhaseVitals,
} from './pk-vitals-correlation';

describe('pk-vitals-correlation & overlap-aware interactions', () => {
  const baseDay = Date.parse('2026-11-30T00:00:00+03:00');
  const invitation: DiaryInvitation = {
    v: 2,
    id: 'test-corr',
    template: 'custom',
    title: 'Дневник',
    issuedAt: '2026-11-25T08:00:00+03:00',
    fields: [],
    plan: [
      { id: 'd1', name: 'Сертралин', dose: '50 мг', times: [{ time: '09:00' }] },
      { id: 'd2', name: 'Флувоксамин', dose: '50 мг', times: [{ time: '09:00' }] },
      { id: 'd3', name: 'Оланзапин', dose: '5 мг', times: [{ time: '21:00' }] },
    ],
  };

  const entries: DiaryEntry[] = [
    {
      id: 'e1',
      at: new Date(baseDay + 9 * MS_PER_HOUR).toISOString(),
      values: { [CARE_DOSE_FIELD]: { item: 'd1', slot: '09:00', done: true, dose: '50 мг' } },
    },
    {
      id: 'e2',
      at: new Date(baseDay + 9 * MS_PER_HOUR).toISOString(),
      values: { [CARE_DOSE_FIELD]: { item: 'd2', slot: '09:00', done: true, dose: '50 мг' } },
    },
    {
      id: 'e3',
      at: new Date(baseDay + 21 * MS_PER_HOUR).toISOString(),
      values: { [CARE_DOSE_FIELD]: { item: 'd3', slot: '21:00', done: true, dose: '5 мг' } },
    },
    {
      id: 'e-bp',
      at: new Date(baseDay + 14 * MS_PER_HOUR).toISOString(),
      values: { systolic: 122, diastolic: 78, pulse: 84 },
    },
  ];

  const intraday: PassiveIntradayDay = {
    kind: 'passive_intraday',
    dayStartMs: baseDay,
    tzOffsetMin: 180,
    source: 'apple_health',
    bucketMinutes: 15,
    restingHr: 64,
    hrBuckets: [
      // Pre-dose 07:30–08:30 (~70 bpm)
      {
        bucketStartMs: baseDay + 7.5 * MS_PER_HOUR,
        meanBpm: 70,
        minBpm: 68,
        maxBpm: 72,
        sampleCount: 3,
      },
      {
        bucketStartMs: baseDay + 8.0 * MS_PER_HOUR,
        meanBpm: 71,
        minBpm: 69,
        maxBpm: 73,
        sampleCount: 3,
      },
      // Gap > 45 min, then peak window ~13:00–15:00 (~82 bpm) + workout spike at 14:30 (150 bpm, must be excluded!)
      {
        bucketStartMs: baseDay + 13.0 * MS_PER_HOUR,
        meanBpm: 82,
        minBpm: 79,
        maxBpm: 85,
        sampleCount: 3,
      },
      {
        bucketStartMs: baseDay + 13.5 * MS_PER_HOUR,
        meanBpm: 84,
        minBpm: 81,
        maxBpm: 86,
        sampleCount: 3,
      },
      {
        bucketStartMs: baseDay + 14.5 * MS_PER_HOUR,
        meanBpm: 150,
        minBpm: 140,
        maxBpm: 160,
        sampleCount: 10,
        inWorkout: true,
      },
    ],
    capturedAtMs: baseDay + 23 * MS_PER_HOUR,
  };

  it('splits HR runs across gaps, excludes workouts from peak-window means, and merges manual BP', () => {
    const timeline = buildPkTimeline({
      invitation,
      entries,
      windowStartMs: baseDay,
      windowEndMs: baseDay + 24 * MS_PER_HOUR,
    });
    const trace = buildTimelineVitalsTrace({
      intradayDays: [intraday],
      entries,
      windowStartMs: baseDay,
      windowEndMs: baseDay + 24 * MS_PER_HOUR,
    });

    expect(trace.runs.length).toBeGreaterThanOrEqual(2);
    expect(trace.workoutBucketCount).toBe(1);
    expect(trace.bpPoints).toHaveLength(1);
    // Inside the 09:00–12:00 gap, hrAtTimestamp must return undefined.
    expect(hrAtTimestamp(trace, baseDay + 10.5 * MS_PER_HOUR)).toBeUndefined();
    // Near 13:07, hrAtTimestamp resolves the 13:00 bucket.
    expect(hrAtTimestamp(trace, baseDay + 13 * MS_PER_HOUR + 7 * MS_PER_MINUTE)?.meanBpm).toBe(82);

    const summaries = summarizeTimelinePhaseVitals(timeline, trace);
    const sertSummary = summaries.find((s) => s.itemId === 'd1');
    expect(sertSummary).toBeDefined();
    expect(sertSummary?.workoutExcludedCount).toBe(1);
    // Workout 150 bpm MUST be excluded, leaving ~83 bpm peak average vs ~70.5 pre-dose.
    expect(sertSummary?.peakWindowMeanBpm).toBeLessThan(90);
    expect(sertSummary?.deltaPeakVsPre).toBeGreaterThan(10);

    const overviews = buildDrugCorrelationOverviews(summaries);
    expect(overviews[0]?.summaryText).toContain('тренировки исключены');
  });

  it('separates overlapping PD advisories from readout-only CYP modulation notes', () => {
    const timeline = buildPkTimeline({
      invitation,
      entries,
      windowStartMs: baseDay,
      windowEndMs: baseDay + 24 * MS_PER_HOUR,
    });
    const report = evaluateTimelineInteractions(timeline);

    // Sertraline + Fluvoxamine overlap on SERT (PD advisory).
    expect(report.pharmacodynamic.some((item) => item.tags.includes('SERT'))).toBe(true);
    // Fluvoxamine (CYP1A2 inhibitor) + Olanzapine (CYP1A2 substrate) → readout-only CYP note.
    expect(report.metabolicReadouts.some((item) => item.enzymes.includes('CYP1A2'))).toBe(true);

    // Plan-draft helper works without timeline events.
    const draftReport = evaluatePlanDrugNames(['Флувоксамин', 'Оланзапин']);
    expect(draftReport.metabolicReadouts.length).toBeGreaterThan(0);
  });
});
