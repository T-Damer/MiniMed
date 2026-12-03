import { PassiveDailySummarySchema } from '@localmed/contracts';
import { describe, expect, it } from 'vitest';

import {
  aggregateRawHealthToDailySummaries,
  clearBackgroundHealthUpload,
  configureBackgroundHealthUpload,
  getHealthTelemetryStatus,
  type LocalMedHealthTelemetryPlugin,
  needsBackgroundHealthPermission,
  type RawHealthReadResult,
  readPassiveDailyTelemetry,
  requestHealthTelemetryPermissions,
  shouldShowWearableNudge,
} from '@/features/diary/telemetry/health-plugin';
import {
  localDayStartMs,
  MS_PER_DAY,
  MS_PER_MINUTE,
} from '@/features/diary/telemetry/passive-daily';

const TZ_UTC3 = 180;

function localMs(year: number, month: number, day: number, hour: number, min = 0): number {
  return Date.UTC(year, month - 1, day, hour, min, 0) - TZ_UTC3 * MS_PER_MINUTE;
}

describe('health-plugin web/PWA fallback', () => {
  it('returns pwa_fallback without throwing on web', async () => {
    const status = await getHealthTelemetryStatus();
    expect(status).toEqual({
      status: 'pwa_fallback',
      source: 'none',
      grantedPermissions: [],
    });

    const requested = await requestHealthTelemetryPermissions();
    expect(requested).toEqual({
      status: 'pwa_fallback',
      source: 'none',
      grantedPermissions: [],
    });

    const fromMs = localMs(2026, 11, 10, 0, 0);
    const toMs = fromMs + MS_PER_DAY;
    const read = await readPassiveDailyTelemetry({
      fromMs,
      toMs,
      tzOffsetMin: TZ_UTC3,
      nowMs: toMs,
    });
    expect(read).toEqual({
      status: 'pwa_fallback',
      summaries: [],
      intradayDays: [],
    });
  });

  it('aggregates native-mocked telemetry through readPassiveDailyTelemetry when available', async () => {
    const dayStart = localDayStartMs(localMs(2026, 11, 12, 12, 0), TZ_UTC3);
    const mockPlugin: LocalMedHealthTelemetryPlugin = {
      async getStatus() {
        return {
          status: 'available',
          source: 'health_connect',
          grantedPermissions: ['READ_SLEEP', 'READ_STEPS'],
        };
      },
      async requestPermissions() {
        return {
          status: 'available',
          source: 'health_connect',
          grantedPermissions: ['READ_SLEEP', 'READ_STEPS'],
        };
      },
      async readRawTelemetry() {
        return {
          source: 'health_connect',
          sleepSessions: [
            {
              startMs: localMs(2026, 11, 11, 23, 30),
              endMs: localMs(2026, 11, 12, 7, 15),
              sourceApp: 'com.xiaomi.wearable',
              deviceLabel: 'Xiaomi Smart Band 9',
            },
          ],
          stepIntervals: [
            {
              startMs: localMs(2026, 11, 12, 9, 0),
              endMs: localMs(2026, 11, 12, 18, 0),
              steps: 6420,
              activeMinutes: 42,
              sourceApp: 'com.xiaomi.wearable',
            },
          ],
          heartRateSamples: [],
        };
      },
    };

    const result = await readPassiveDailyTelemetry({
      fromMs: dayStart,
      toMs: dayStart + MS_PER_DAY,
      tzOffsetMin: TZ_UTC3,
      nowMs: dayStart + 20 * 3_600_000,
      plugin: mockPlugin,
    });

    expect(result.status).toBe('available');
    expect(result.summaries).toHaveLength(1);
    const summary = result.summaries[0];
    expect(summary?.dayStartMs).toBe(dayStart);
    expect(summary?.sleep?.durationMin).toBe(465);
    expect(summary?.activity?.steps).toBe(6420);
    expect(summary?.cardio).toBeUndefined();
    expect(summary?.wearableConnected).toBe(true);
    expect(summary?.deviceLabel).toBe('Xiaomi Smart Band 9');
  });
});

describe('aggregateRawHealthToDailySummaries', () => {
  it('attributes midnight-crossing sleep (23:20 -> 07:10) to the wake day with onsetMs < dayStartMs', () => {
    const wakeDayStart = localDayStartMs(localMs(2026, 11, 15, 7, 10), TZ_UTC3);
    const onsetMs = localMs(2026, 11, 14, 23, 20);
    const wakeMs = localMs(2026, 11, 15, 7, 10);

    const raw: RawHealthReadResult = {
      source: 'apple_health',
      sleepSessions: [
        {
          startMs: onsetMs,
          endMs: wakeMs,
          awakenings: 1,
          wearable: true,
          deviceLabel: 'Apple Watch Series 9',
        },
      ],
      stepIntervals: [],
      heartRateSamples: [],
    };

    const summaries = aggregateRawHealthToDailySummaries({
      raw,
      fromMs: wakeDayStart - MS_PER_DAY,
      toMs: wakeDayStart + MS_PER_DAY,
      tzOffsetMin: TZ_UTC3,
      nowMs: wakeMs + 3_600_000,
    });

    expect(summaries).toHaveLength(1);
    const summary = summaries[0];
    expect(summary?.dayStartMs).toBe(wakeDayStart);
    expect(summary?.sleep).toEqual({
      onsetMs,
      wakeMs,
      durationMin: 470,
      inBedMin: 470,
      awakenings: 1,
    });
    expect(summary?.sleep?.onsetMs).toBeLessThan(wakeDayStart);
    expect(summary?.sleep?.wakeMs).toBeGreaterThan(wakeDayStart);
    expect(summary?.activity).toBeUndefined();
    expect(summary?.cardio).toBeUndefined();
    expect(summary?.completeness).toBe(0.45);
    expect(() => PassiveDailySummarySchema.parse(summary)).not.toThrow();
  });

  it('merges adjacent sleep fragments within a 90-minute gap and ignores short naps < 60 min', () => {
    const dayStart = localDayStartMs(localMs(2026, 11, 16, 8, 0), TZ_UTC3);
    const raw: RawHealthReadResult = {
      source: 'health_connect',
      sleepSessions: [
        {
          startMs: localMs(2026, 11, 15, 23, 0),
          endMs: localMs(2026, 11, 16, 2, 0),
          wearable: true,
        },
        {
          startMs: localMs(2026, 11, 16, 2, 25),
          endMs: localMs(2026, 11, 16, 6, 45),
          wearable: true,
        },
        // Short 30-min afternoon nap should be ignored and not replace main sleep
        {
          startMs: localMs(2026, 11, 16, 14, 0),
          endMs: localMs(2026, 11, 16, 14, 30),
          wearable: true,
        },
      ],
      stepIntervals: [],
      heartRateSamples: [],
    };

    const summaries = aggregateRawHealthToDailySummaries({
      raw,
      fromMs: dayStart,
      toMs: dayStart + MS_PER_DAY,
      tzOffsetMin: TZ_UTC3,
      nowMs: dayStart + 16 * 3_600_000,
    });

    expect(summaries).toHaveLength(1);
    const sleep = summaries[0]?.sleep;
    expect(sleep?.onsetMs).toBe(localMs(2026, 11, 15, 23, 0));
    expect(sleep?.wakeMs).toBe(localMs(2026, 11, 16, 6, 45));
    expect(sleep?.inBedMin).toBe(465);
    expect(sleep?.durationMin).toBe(440);
    expect(sleep?.awakenings).toBe(1);
  });

  it('computes nightSteps for intervals overlapping local 00:00..05:00 and activeMinutes', () => {
    const dayStart = localDayStartMs(localMs(2026, 11, 17, 12, 0), TZ_UTC3);
    const raw: RawHealthReadResult = {
      source: 'health_connect',
      sleepSessions: [],
      stepIntervals: [
        // Wholly inside 00:00..05:00
        {
          startMs: localMs(2026, 11, 17, 2, 10),
          endMs: localMs(2026, 11, 17, 2, 20),
          steps: 140,
          activeMinutes: 4,
          sourceApp: 'com.huami.watch.hmwatchmanager',
        },
        // Half inside 00:00..05:00 (04:30..05:30, 200 steps -> 100 nightSteps)
        {
          startMs: localMs(2026, 11, 17, 4, 30),
          endMs: localMs(2026, 11, 17, 5, 30),
          steps: 200,
          activeMinutes: 10,
          sourceApp: 'com.huami.watch.hmwatchmanager',
        },
        // Daytime interval
        {
          startMs: localMs(2026, 11, 17, 12, 0),
          endMs: localMs(2026, 11, 17, 13, 0),
          steps: 4500,
          activeMinutes: 35,
          sourceApp: 'com.huami.watch.hmwatchmanager',
        },
      ],
      heartRateSamples: [],
    };

    const summaries = aggregateRawHealthToDailySummaries({
      raw,
      fromMs: dayStart,
      toMs: dayStart + MS_PER_DAY,
      tzOffsetMin: TZ_UTC3,
      nowMs: dayStart + 20 * 3_600_000,
    });

    expect(summaries).toHaveLength(1);
    const summary = summaries[0];
    expect(summary?.activity).toEqual({
      steps: 4840,
      nightSteps: 240,
      activeMinutes: 49,
    });
    expect(summary?.wearableConnected).toBe(true);
    expect(summary?.completeness).toBe(0.35);
    expect(summary?.sleep).toBeUndefined();
    expect(summary?.cardio).toBeUndefined();
  });

  it('keeps missing channels undefined while preserving explicit 0 steps on a valid interval', () => {
    const dayStart = localDayStartMs(localMs(2026, 11, 18, 12, 0), TZ_UTC3);
    const raw: RawHealthReadResult = {
      source: 'phone_steps',
      sleepSessions: [],
      stepIntervals: [
        {
          startMs: localMs(2026, 11, 18, 8, 0),
          endMs: localMs(2026, 11, 18, 16, 0),
          steps: 0,
          wearable: false,
        },
      ],
      heartRateSamples: [],
    };

    const summaries = aggregateRawHealthToDailySummaries({
      raw,
      fromMs: dayStart,
      toMs: dayStart + MS_PER_DAY,
      tzOffsetMin: TZ_UTC3,
      nowMs: dayStart + 18 * 3_600_000,
    });

    expect(summaries).toHaveLength(1);
    const summary = summaries[0];
    expect(summary?.wearableConnected).toBe(false);
    expect(summary?.activity).toEqual({ steps: 0, nightSteps: 0 });
    expect(summary?.sleep).toBeUndefined();
    expect(summary?.cardio).toBeUndefined();
    expect(summary?.completeness).toBe(0.8);
    expect(() => PassiveDailySummarySchema.parse(summary)).not.toThrow();
  });

  it('computes sleepMeanHr and restingHr from explicit resting or lowest 10% daytime samples', () => {
    const day1 = localDayStartMs(localMs(2026, 11, 19, 12, 0), TZ_UTC3);
    const day2 = day1 + MS_PER_DAY;

    const raw: RawHealthReadResult = {
      source: 'health_connect',
      sleepSessions: [
        {
          startMs: localMs(2026, 11, 18, 23, 30),
          endMs: localMs(2026, 11, 19, 7, 0),
          sourceApp: 'com.garmin.android.apps.connectmobile',
          deviceLabel: 'Garmin Venu 3',
        },
      ],
      stepIntervals: [
        {
          startMs: localMs(2026, 11, 19, 9, 0),
          endMs: localMs(2026, 11, 19, 19, 0),
          steps: 8200,
          sourceApp: 'com.garmin.android.apps.connectmobile',
        },
      ],
      heartRateSamples: [
        // Day 1 sleep window samples (including 23:45 on previous calendar date)
        { atMs: localMs(2026, 11, 18, 23, 45), bpm: 56 },
        { atMs: localMs(2026, 11, 19, 3, 0), bpm: 54 },
        { atMs: localMs(2026, 11, 19, 6, 0), bpm: 58 },
        // Day 1 daytime samples (10 samples -> lowest 10% = 1 sample = 61)
        { atMs: localMs(2026, 11, 19, 9, 0), bpm: 61 },
        { atMs: localMs(2026, 11, 19, 10, 0), bpm: 78 },
        { atMs: localMs(2026, 11, 19, 11, 0), bpm: 82 },
        { atMs: localMs(2026, 11, 19, 12, 0), bpm: 90 },
        { atMs: localMs(2026, 11, 19, 13, 0), bpm: 88 },
        { atMs: localMs(2026, 11, 19, 14, 0), bpm: 74 },
        { atMs: localMs(2026, 11, 19, 15, 0), bpm: 85 },
        { atMs: localMs(2026, 11, 19, 16, 0), bpm: 92 },
        { atMs: localMs(2026, 11, 19, 17, 0), bpm: 76 },
        { atMs: localMs(2026, 11, 19, 18, 0), bpm: 71 },
        // Day 2 explicit resting HR + duringSleep samples
        { atMs: localMs(2026, 11, 20, 2, 0), bpm: 55, duringSleep: true },
        { atMs: localMs(2026, 11, 20, 4, 0), bpm: 57, duringSleep: true },
        { atMs: localMs(2026, 11, 20, 8, 0), bpm: 62, resting: true },
        { atMs: localMs(2026, 11, 20, 12, 0), bpm: 95 },
      ],
    };

    const summaries = aggregateRawHealthToDailySummaries({
      raw,
      fromMs: day1,
      toMs: day2 + MS_PER_DAY,
      tzOffsetMin: TZ_UTC3,
      nowMs: day2 + 20 * 3_600_000,
    });

    expect(summaries).toHaveLength(2);
    const first = summaries[0];
    expect(first?.cardio).toEqual({ sleepMeanHr: 56, restingHr: 61 });
    expect(first?.completeness).toBe(1);
    expect(first?.deviceLabel).toBe('Garmin Venu 3');

    const second = summaries[1];
    expect(second?.cardio).toEqual({ sleepMeanHr: 56, restingHr: 62 });
    expect(second?.sleep).toBeUndefined();
    expect(second?.activity).toBeUndefined();
    expect(second?.completeness).toBe(0.2);

    for (const item of summaries) {
      expect(() => PassiveDailySummarySchema.parse(item)).not.toThrow();
    }
  });

  it('produces identical idempotent output when aggregated twice with the same inputs', () => {
    const dayStart = localDayStartMs(localMs(2026, 11, 21, 10, 0), TZ_UTC3);
    const raw: RawHealthReadResult = {
      source: 'health_connect',
      sleepSessions: [
        {
          startMs: localMs(2026, 11, 20, 23, 15),
          endMs: localMs(2026, 11, 21, 7, 0),
          wearable: true,
        },
      ],
      stepIntervals: [
        {
          startMs: localMs(2026, 11, 21, 10, 0),
          endMs: localMs(2026, 11, 21, 11, 0),
          steps: 3100,
          sourceApp: 'com.sec.android.app.shealth',
        },
      ],
      heartRateSamples: [{ atMs: localMs(2026, 11, 21, 3, 0), bpm: 59 }],
    };

    const nowMs = dayStart + 18 * 3_600_000;
    const first = aggregateRawHealthToDailySummaries({
      raw,
      fromMs: dayStart,
      toMs: dayStart + MS_PER_DAY,
      tzOffsetMin: TZ_UTC3,
      nowMs,
    });
    const second = aggregateRawHealthToDailySummaries({
      raw,
      fromMs: dayStart,
      toMs: dayStart + MS_PER_DAY,
      tzOffsetMin: TZ_UTC3,
      nowMs,
    });

    expect(first).toEqual(second);
    expect(first).toHaveLength(1);
    expect(() => PassiveDailySummarySchema.parse(first[0])).not.toThrow();
  });
});

describe('background health permission and wearable detection helpers', () => {
  it('flags missing READ_HEALTH_DATA_IN_BACKGROUND when supported or previously denied', () => {
    expect(
      needsBackgroundHealthPermission({
        status: 'available',
        source: 'health_connect',
        grantedPermissions: ['READ_SLEEP', 'READ_STEPS'],
        backgroundReadSupported: true,
        backgroundReadGranted: false,
      }),
    ).toBe(true);

    expect(
      needsBackgroundHealthPermission({
        status: 'available',
        source: 'health_connect',
        grantedPermissions: ['READ_SLEEP', 'READ_STEPS'],
        backgroundReadSupported: false,
        lastBackgroundStatus: 'background_permission_denied',
      }),
    ).toBe(true);

    expect(
      needsBackgroundHealthPermission({
        status: 'available',
        source: 'health_connect',
        grantedPermissions: ['READ_SLEEP', 'READ_HEALTH_DATA_IN_BACKGROUND'],
        backgroundReadSupported: true,
        backgroundReadGranted: true,
        lastBackgroundStatus: 'ok',
      }),
    ).toBe(false);

    expect(
      needsBackgroundHealthPermission({
        status: 'permission_required',
        source: 'none',
        grantedPermissions: [],
        backgroundReadSupported: true,
        backgroundReadGranted: false,
      }),
    ).toBe(false);
  });

  it('shows wearable detection nudge only for patients with a detected wearable and telemetry off', () => {
    const detected = {
      status: 'permission_required' as const,
      source: 'none' as const,
      grantedPermissions: [],
      wearableDetected: true,
      detectedWearableApps: ['Mi Fitness'],
    };

    expect(
      shouldShowWearableNudge({
        isCarer: false,
        enabled: false,
        dismissed: false,
        status: detected,
      }),
    ).toBe(true);

    expect(
      shouldShowWearableNudge({
        isCarer: true,
        enabled: false,
        dismissed: false,
        status: detected,
      }),
    ).toBe(false);

    expect(
      shouldShowWearableNudge({
        isCarer: false,
        enabled: true,
        dismissed: false,
        status: detected,
      }),
    ).toBe(false);

    expect(
      shouldShowWearableNudge({
        isCarer: false,
        enabled: false,
        dismissed: true,
        status: detected,
      }),
    ).toBe(false);

    expect(
      shouldShowWearableNudge({
        isCarer: false,
        enabled: false,
        dismissed: false,
        status: { ...detected, status: 'pwa_fallback' },
      }),
    ).toBe(false);
  });

  it('safely no-ops background upload config helpers on web/PWA', async () => {
    const configured = await configureBackgroundHealthUpload({
      apiBase: 'https://med.1damer.com',
      patientId: 'patient1234567890abcd',
      deviceId: 'device1234567890abcd',
      token: 'tok',
      epoch: 1,
      dataKey: 'AAAA',
      signKeyPkcs8: 'BBBB',
      cursor: 0,
      revs: {},
    });
    expect(configured).toBe(false);
    await expect(clearBackgroundHealthUpload()).resolves.toBeUndefined();
  });
});
