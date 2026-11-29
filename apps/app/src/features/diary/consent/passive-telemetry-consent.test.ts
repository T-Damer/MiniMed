import type { PassiveDailySummary } from '@localmed/contracts';
import { describe, expect, it } from 'vitest';

import {
  buildDoctorTelemetryPreview,
  PASSIVE_TELEMETRY_CONSENT,
  PASSIVE_TELEMETRY_CONSENT_VERSION,
} from '@/features/diary/consent/passive-telemetry-consent';
import {
  localDayStartMs,
  MS_PER_DAY,
  MS_PER_MINUTE,
} from '@/features/diary/telemetry/passive-daily';

const TZ_MSK = 180; // UTC+3
const NOW_MS = Date.UTC(2026, 10, 29, 9, 30) - TZ_MSK * MS_PER_MINUTE; // 2026-11-29 09:30 MSK
const TODAY_START_MS = localDayStartMs(NOW_MS, TZ_MSK);

function makeSummary(
  daysAgo: number,
  overrides: Partial<PassiveDailySummary> = {},
): PassiveDailySummary {
  const dayStartMs = TODAY_START_MS - daysAgo * MS_PER_DAY;
  return {
    kind: 'passive_daily',
    dayStartMs,
    tzOffsetMin: TZ_MSK,
    source: 'health_connect',
    wearableConnected: true,
    completeness: 0.9,
    capturedAtMs: dayStartMs + 21 * 60 * MS_PER_MINUTE,
    ...overrides,
  };
}

describe('passive telemetry consent constants', () => {
  it('exports the expected version and plain-Russian consent facts', () => {
    expect(PASSIVE_TELEMETRY_CONSENT_VERSION).toBe('passive-2026-11-29');
    expect(PASSIVE_TELEMETRY_CONSENT.title).toBe('Данные браслета и шагомера');
    expect(PASSIVE_TELEMETRY_CONSENT.summary).toContain('зашифрованном');
    expect(PASSIVE_TELEMETRY_CONSENT.summary).toContain('отключить в любой момент');
    expect(PASSIVE_TELEMETRY_CONSENT.setupSteps.map((step) => step.id)).toEqual([
      'android',
      'ios',
      'pwa',
    ]);
  });
});

describe('buildDoctorTelemetryPreview', () => {
  it('orders the last 7 local calendar days newest first and keeps missing channels as "—"', () => {
    const today = makeSummary(0, {
      deviceLabel: 'Xiaomi Smart Band 9',
      completeness: 0.94,
      sleep: {
        onsetMs: TODAY_START_MS - 30 * MS_PER_MINUTE,
        wakeMs: TODAY_START_MS + 410 * MS_PER_MINUTE,
        durationMin: 440,
      },
      activity: { steps: 7420 },
      cardio: { sleepMeanHr: 58, restingHr: 62 },
    });

    const twoDaysAgoZeroStepsNoSleepOrCardio = makeSummary(2, {
      source: 'phone_steps',
      wearableConnected: false,
      completeness: 0.5,
      activity: { steps: 0 },
    });

    const sixDaysAgoPhoneOnly = makeSummary(6, {
      source: 'phone_steps',
      wearableConnected: false,
      completeness: 0.72,
      activity: { steps: 5100 },
    });

    // Outside the 7-day window: must not appear in preview.
    const sevenDaysAgo = makeSummary(7, {
      deviceLabel: 'Old Band',
      activity: { steps: 9999 },
    });

    const preview = buildDoctorTelemetryPreview(
      [sixDaysAgoPhoneOnly, sevenDaysAgo, today, twoDaysAgoZeroStepsNoSleepOrCardio],
      NOW_MS,
      TZ_MSK,
    );

    expect(preview).toHaveLength(7);
    expect(preview.map((row) => row.dateLabel)).toEqual([
      '29 ноя',
      '28 ноя',
      '27 ноя',
      '26 ноя',
      '25 ноя',
      '24 ноя',
      '23 ноя',
    ]);

    // Today (full wearable data)
    expect(preview[0]).toMatchObject({
      dayKey: '2026-11-29',
      dateLabel: '29 ноя',
      hasData: true,
      wearableConnected: true,
      sourceLabel: 'Xiaomi Smart Band 9',
      sleepText: '7 ч 20 мин · с 23:30',
      stepsText: '7 420 шагов',
      hrText: '58 уд/мин',
      completenessPct: 94,
    });

    // Yesterday (no summary at all)
    expect(preview[1]).toMatchObject({
      dayKey: '2026-11-28',
      dateLabel: '28 ноя',
      hasData: false,
      wearableConnected: false,
      sourceLabel: 'Нет данных',
      sleepText: '—',
      stepsText: '—',
      hrText: '—',
      completenessPct: null,
    });

    // Two days ago: explicit 0 steps vs missing sleep/cardio
    expect(preview[2]).toMatchObject({
      dayKey: '2026-11-27',
      hasData: true,
      wearableConnected: false,
      sourceLabel: 'Только телефон',
      sleepText: '—',
      stepsText: '0 шагов',
      hrText: '—',
      completenessPct: 50,
    });
  });

  it('formats midnight-crossing sleep onset timestamps accurately (23:30, 00:40, 02:15)', () => {
    const day0 = makeSummary(0, {
      sleep: {
        onsetMs: TODAY_START_MS - 30 * MS_PER_MINUTE, // 23:30 previous evening
        wakeMs: TODAY_START_MS + 410 * MS_PER_MINUTE,
        durationMin: 440,
      },
    });
    const day1Start = TODAY_START_MS - MS_PER_DAY;
    const day1 = makeSummary(1, {
      sleep: {
        onsetMs: day1Start + 40 * MS_PER_MINUTE, // 00:40
        wakeMs: day1Start + 400 * MS_PER_MINUTE,
        durationMin: 360,
      },
    });
    const day2Start = TODAY_START_MS - 2 * MS_PER_DAY;
    const day2 = makeSummary(2, {
      sleep: {
        onsetMs: day2Start + 135 * MS_PER_MINUTE, // 02:15
        wakeMs: day2Start + 445 * MS_PER_MINUTE,
        durationMin: 310,
      },
    });

    const preview = buildDoctorTelemetryPreview([day0, day1, day2], NOW_MS, TZ_MSK);

    expect(preview[0]?.sleepText).toBe('7 ч 20 мин · с 23:30');
    expect(preview[1]?.sleepText).toBe('6 ч · с 00:40');
    expect(preview[2]?.sleepText).toBe('5 ч 10 мин · с 02:15');
  });

  it('distinguishes wearable deviceLabel, generic wearable fallback, and phone-only source labels', () => {
    const withDeviceLabel = makeSummary(0, {
      wearableConnected: true,
      deviceLabel: 'Amazfit Band 7',
    });
    const wearableNoLabel = makeSummary(1, {
      source: 'apple_health',
      wearableConnected: true,
      deviceLabel: undefined,
    });
    const phoneOnly = makeSummary(2, {
      source: 'phone_steps',
      wearableConnected: false,
      deviceLabel: undefined,
    });

    const preview = buildDoctorTelemetryPreview(
      [withDeviceLabel, wearableNoLabel, phoneOnly],
      NOW_MS,
      TZ_MSK,
    );

    expect(preview[0]?.sourceLabel).toBe('Amazfit Band 7');
    expect(preview[0]?.wearableConnected).toBe(true);
    expect(preview[1]?.sourceLabel).toBe('Браслет');
    expect(preview[1]?.wearableConnected).toBe(true);
    expect(preview[2]?.sourceLabel).toBe('Только телефон');
    expect(preview[2]?.wearableConnected).toBe(false);
    expect(preview[3]?.sourceLabel).toBe('Нет данных');
  });

  it('uses proper Russian pluralization for шаг / шага / шагов', () => {
    const counts = [0, 1, 2, 4, 5, 11, 21];
    const summaries = counts.map((steps, index) =>
      makeSummary(index, {
        activity: { steps },
      }),
    );

    const preview = buildDoctorTelemetryPreview(summaries, NOW_MS, TZ_MSK);

    expect(preview.map((row) => row.stepsText)).toEqual([
      '0 шагов',
      '1 шаг',
      '2 шага',
      '4 шага',
      '5 шагов',
      '11 шагов',
      '21 шаг',
    ]);
  });

  it('falls back to restingHr when sleepMeanHr is absent and prefers newer capturedAtMs on duplicates', () => {
    const older = makeSummary(0, {
      capturedAtMs: TODAY_START_MS + 10 * 60 * MS_PER_MINUTE,
      completeness: 0.4,
      activity: { steps: 1200 },
      cardio: { restingHr: 64 },
    });
    const newer = makeSummary(0, {
      capturedAtMs: TODAY_START_MS + 20 * 60 * MS_PER_MINUTE,
      completeness: 0.92,
      activity: { steps: 8345 },
      cardio: { restingHr: 61 },
    });

    const preview = buildDoctorTelemetryPreview([older, newer], NOW_MS, TZ_MSK);

    expect(preview[0]?.stepsText).toBe('8 345 шагов');
    expect(preview[0]?.hrText).toBe('61 уд/мин');
    expect(preview[0]?.completenessPct).toBe(92);
  });
});
