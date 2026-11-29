import { type PassiveDailySummary, PassiveDailySummarySchema } from '@localmed/contracts';
import { describe, expect, it } from 'vitest';

import {
  PassiveTelemetryImportError,
  parsePassiveTelemetryFile,
} from '@/features/diary/telemetry/gadgetbridge-import';
import {
  localDayStartMs,
  MS_PER_MINUTE,
  mergePassiveDailySummaries,
} from '@/features/diary/telemetry/passive-daily';

const TZ_UTC3 = 180;

function localMs(year: number, month: number, day: number, hour: number, min = 0): number {
  return Date.UTC(year, month - 1, day, hour, min, 0) - TZ_UTC3 * MS_PER_MINUTE;
}

function toUnixSec(ms: number): number {
  return Math.floor(ms / 1000);
}

describe('parsePassiveTelemetryFile', () => {
  it('imports Gadgetbridge comma CSV with midnight-crossing sleep (112/121/122/123/1), daytime+night steps, and HR hygiene', () => {
    const lines: string[] = ['TIMESTAMP,RAW_INTENSITY,STEPS,RAW_KIND,HEART_RATE,DEVICE_ID'];

    // Sleep from 23:20 on 2026-11-14 to 07:10 on 2026-11-15 (470 minutes)
    const sleepStart = localMs(2026, 11, 14, 23, 20);
    const sleepCodes = [112, 121, 122, 123, 1];
    for (let i = 0; i < 470; i += 1) {
      const t = sleepStart + i * MS_PER_MINUTE;
      const code = sleepCodes[i % sleepCodes.length] ?? 112;
      // Inject valid nocturnal HR (54-60) and sentinels (255, 0, 24, 221, NaN)
      let hr = '255';
      if (i % 10 === 0) hr = String(54 + (i % 7));
      else if (i % 10 === 1) hr = '0';
      else if (i % 10 === 2) hr = '24';
      else if (i % 10 === 3) hr = '221';
      else if (i % 10 === 4) hr = 'NaN';

      // Inject 120 night steps between 02:00 and 02:02 on 2026-11-15 (within 00:00-05:00)
      const isNightWalk = t === localMs(2026, 11, 15, 2, 0) || t === localMs(2026, 11, 15, 2, 1);
      const steps = isNightWalk ? 60 : 0;
      const rawKind = isNightWalk ? 90 : code;

      lines.push(`${toUnixSec(t)},10,${steps},${rawKind},${hr},1`);
    }

    // Wake/not-worn codes during morning & afternoon (should NOT become sleep)
    const wakeSamples: ReadonlyArray<{
      readonly at: number;
      readonly steps: number;
      readonly kind: number;
      readonly hr: number;
    }> = [
      { at: localMs(2026, 11, 15, 8, 0), steps: 0, kind: 80, hr: 68 },
      { at: localMs(2026, 11, 15, 8, 5), steps: 0, kind: 90, hr: 70 },
      { at: localMs(2026, 11, 15, 9, 0), steps: 1500, kind: 96, hr: 95 },
      { at: localMs(2026, 11, 15, 12, 0), steps: 2500, kind: 99, hr: 110 },
      { at: localMs(2026, 11, 15, 15, 0), steps: 0, kind: 115, hr: 255 }, // not worn -> ignored
      { at: localMs(2026, 11, 15, 18, 0), steps: 1000, kind: 83, hr: 72 },
      { at: localMs(2026, 11, 15, 20, 0), steps: 0, kind: 0, hr: 0 },
      { at: localMs(2026, 11, 15, 20, 5), steps: 0, kind: 3, hr: 0 },
      { at: localMs(2026, 11, 15, 20, 10), steps: 0, kind: 4, hr: 0 },
    ];
    for (const s of wakeSamples) {
      lines.push(`${toUnixSec(s.at)},20,${s.steps},${s.kind},${s.hr},1`);
    }

    const nowMs = localMs(2026, 11, 15, 21, 0);
    const result = parsePassiveTelemetryFile(lines.join('\n'), {
      tzOffsetMin: TZ_UTC3,
      nowMs,
      defaultDeviceLabel: 'Xiaomi Smart Band 9',
    });

    expect(result.format).toBe('gadgetbridge_csv');
    expect(result.sampleCount).toBe(479);
    expect(result.warnings).toEqual([]);
    expect(result.summaries).toHaveLength(1);

    const wakeDayStart = localDayStartMs(localMs(2026, 11, 15, 7, 10), TZ_UTC3);
    const summary = result.summaries[0];
    expect(summary).toBeDefined();
    expect(() => PassiveDailySummarySchema.parse(summary)).not.toThrow();

    expect(summary?.dayStartMs).toBe(wakeDayStart);
    expect(summary?.source).toBe('gadgetbridge_import');
    expect(summary?.wearableConnected).toBe(true);
    expect(summary?.deviceLabel).toBe('Xiaomi Smart Band 9');

    // Sleep: 23:20 -> 07:10 (470 min), bridged over the 2-minute walk gap (<= 15 min)
    expect(summary?.sleep?.onsetMs).toBe(sleepStart);
    expect(summary?.sleep?.wakeMs).toBe(localMs(2026, 11, 15, 7, 10));
    expect(summary?.sleep?.durationMin).toBe(470);
    expect(summary?.sleep).not.toHaveProperty('remMin');
    expect(summary?.sleep).not.toHaveProperty('deepMin');

    // Steps: 120 night + 5000 daytime = 5120
    expect(summary?.activity?.steps).toBe(5120);
    expect(summary?.activity?.nightSteps).toBe(120);

    // Cardio: sleepMeanHr from valid nocturnal readings, restingHr from lowest daytime readings
    expect(summary?.cardio?.sleepMeanHr).toBeGreaterThanOrEqual(54);
    expect(summary?.cardio?.sleepMeanHr).toBeLessThanOrEqual(60);
    expect(summary?.cardio?.restingHr).toBe(68);
  });

  it('supports Gadgetbridge semicolon CSV with BOM, CRLF, descriptive DEVICE_ID, and <= 15m sleep bridging', () => {
    const lines: string[] = ['\uFEFFtimestamp;raw_intensity;steps;raw_kind;heart_rate;device_id'];
    // 23:30..01:29 (120m), 10m gap (01:30..01:39), 01:40..06:39 (300m) -> total 07:10 span (430m)
    const start1 = localMs(2026, 11, 18, 23, 30);
    for (let i = 0; i < 120; i += 1) {
      lines.push(`${toUnixSec(start1 + i * MS_PER_MINUTE)};0;0;112;58;"Amazfit Band 7"`);
    }
    const start2 = localMs(2026, 11, 19, 1, 40);
    for (let i = 0; i < 300; i += 1) {
      lines.push(`${toUnixSec(start2 + i * MS_PER_MINUTE)};0;0;121;56;"Amazfit Band 7"`);
    }

    const result = parsePassiveTelemetryFile(lines.join('\r\n'), {
      tzOffsetMin: TZ_UTC3,
      nowMs: localMs(2026, 11, 19, 9, 0),
    });

    expect(result.format).toBe('gadgetbridge_csv');
    expect(result.summaries).toHaveLength(1);
    const summary = result.summaries[0];
    expect(summary?.deviceLabel).toBe('Amazfit Band 7');
    expect(summary?.sleep?.onsetMs).toBe(start1);
    expect(summary?.sleep?.wakeMs).toBe(localMs(2026, 11, 19, 6, 40));
    expect(summary?.sleep?.durationMin).toBe(430);
    // No step intervals (all sleep rows had steps=0 and raw_kind=112/121) -> activity stays undefined
    expect(summary?.activity).toBeUndefined();
  });

  it('imports Gadgetbridge JSON array with mixed Unix seconds and Unix ms timestamps and leaves missing channels undefined', () => {
    const dayStart = localDayStartMs(localMs(2026, 11, 20, 12, 0), TZ_UTC3);
    const payload = [
      // Unix seconds (10 digits), explicit 0 steps with worn activity raw_kind=90
      {
        timestamp: toUnixSec(localMs(2026, 11, 20, 9, 0)),
        steps: 0,
        raw_kind: 90,
        device: 'Xiaomi Smart Band 8',
      },
      // Unix ms (13 digits), uppercase aliases
      {
        TIMESTAMP: localMs(2026, 11, 20, 10, 15),
        STEPS: 420,
        RAW_KIND: 96,
        HEART_RATE: 255, // invalid sentinel -> ignored
      },
      // Short alias `ts` and `kind`
      {
        ts: toUnixSec(localMs(2026, 11, 20, 11, 0)),
        steps: 0,
        kind: 115, // not worn -> ignored
      },
    ];

    const result = parsePassiveTelemetryFile(JSON.stringify(payload), {
      tzOffsetMin: TZ_UTC3,
      nowMs: localMs(2026, 11, 20, 18, 0),
    });

    expect(result.format).toBe('gadgetbridge_json');
    expect(result.sampleCount).toBe(3);
    expect(result.summaries).toHaveLength(1);
    const summary = result.summaries[0];
    expect(summary?.dayStartMs).toBe(dayStart);
    expect(summary?.source).toBe('gadgetbridge_import');
    expect(summary?.wearableConnected).toBe(true);
    expect(summary?.deviceLabel).toBe('Xiaomi Smart Band 8');
    expect(summary?.activity).toEqual({ steps: 420, nightSteps: 0 });
    expect(summary?.sleep).toBeUndefined();
    expect(summary?.cardio).toBeUndefined();
  });

  it('preserves explicit zero steps when worn activity raw_kind is present, and omits activity when only HR is present', () => {
    const wornZeroJson = JSON.stringify([
      {
        ts: toUnixSec(localMs(2026, 11, 21, 10, 0)),
        steps: 0,
        kind: 80,
      },
    ]);
    const wornZero = parsePassiveTelemetryFile(wornZeroJson, {
      tzOffsetMin: TZ_UTC3,
      nowMs: localMs(2026, 11, 21, 12, 0),
    });
    expect(wornZero.summaries[0]?.activity).toEqual({ steps: 0, nightSteps: 0 });
    expect(wornZero.summaries[0]?.deviceLabel).toBe('Gadgetbridge');

    const hrOnlyJson = JSON.stringify([
      {
        timestamp: localMs(2026, 11, 21, 14, 0),
        heartRate: 64,
      },
    ]);
    const hrOnly = parsePassiveTelemetryFile(hrOnlyJson, {
      tzOffsetMin: TZ_UTC3,
      nowMs: localMs(2026, 11, 21, 16, 0),
    });
    expect(hrOnly.summaries[0]?.activity).toBeUndefined();
    expect(hrOnly.summaries[0]?.sleep).toBeUndefined();
    expect(hrOnly.summaries[0]?.cardio).toEqual({ restingHr: 64 });
  });

  it('round-trips Signum JSON arrays and { passiveDaily: [...] } envelopes without mutating fields', () => {
    const day1: PassiveDailySummary = {
      kind: 'passive_daily',
      dayStartMs: localDayStartMs(localMs(2026, 11, 10, 0, 0), TZ_UTC3),
      tzOffsetMin: TZ_UTC3,
      source: 'health_connect',
      wearableConnected: true,
      deviceLabel: 'Garmin Venu',
      completeness: 0.8,
      sleep: {
        onsetMs: localMs(2026, 11, 9, 23, 30),
        wakeMs: localMs(2026, 11, 10, 7, 0),
        durationMin: 450,
        inBedMin: 450,
      },
      activity: {
        steps: 7800,
        nightSteps: 0,
      },
      capturedAtMs: localMs(2026, 11, 10, 8, 0),
    };
    const day2: PassiveDailySummary = {
      kind: 'passive_daily',
      dayStartMs: localDayStartMs(localMs(2026, 11, 11, 0, 0), TZ_UTC3),
      tzOffsetMin: TZ_UTC3,
      source: 'phone_steps',
      wearableConnected: false,
      completeness: 0.65,
      activity: {
        steps: 4100,
      },
      capturedAtMs: localMs(2026, 11, 11, 20, 0),
    };

    const arrayResult = parsePassiveTelemetryFile(JSON.stringify([day2, day1]), {
      tzOffsetMin: TZ_UTC3,
      nowMs: localMs(2026, 11, 12, 9, 0),
    });
    expect(arrayResult.format).toBe('signum_json');
    expect(arrayResult.sampleCount).toBe(2);
    expect(arrayResult.summaries).toEqual([day1, day2]);
    expect(arrayResult.summaries[0]?.cardio).toBeUndefined();
    expect(arrayResult.summaries[1]?.sleep).toBeUndefined();

    const envelopeResult = parsePassiveTelemetryFile(
      JSON.stringify({ exportedAt: '2026-11-12', passiveDaily: [day1, day2] }),
      {
        tzOffsetMin: TZ_UTC3,
        nowMs: localMs(2026, 11, 12, 9, 0),
      },
    );
    expect(envelopeResult.format).toBe('signum_json');
    expect(envelopeResult.summaries).toEqual([day1, day2]);
  });

  it('is strictly idempotent when importing the same file twice through mergePassiveDailySummaries', () => {
    const csv = [
      'TIMESTAMP,RAW_INTENSITY,STEPS,RAW_KIND,HEART_RATE',
      `${toUnixSec(localMs(2026, 11, 22, 9, 0))},10,320,96,88`,
      `${toUnixSec(localMs(2026, 11, 22, 9, 1))},12,180,96,92`,
      // Duplicate timestamp row in the same export should also not double-count
      `${toUnixSec(localMs(2026, 11, 22, 9, 1))},12,180,96,92`,
    ].join('\n');

    const nowMs = localMs(2026, 11, 22, 18, 0);
    const first = parsePassiveTelemetryFile(csv, { tzOffsetMin: TZ_UTC3, nowMs });
    const second = parsePassiveTelemetryFile(csv, { tzOffsetMin: TZ_UTC3, nowMs });

    const mergedOnce = mergePassiveDailySummaries([], first.summaries);
    const mergedTwice = mergePassiveDailySummaries(mergedOnce, second.summaries);

    expect(mergedOnce).toHaveLength(1);
    expect(mergedOnce[0]?.activity?.steps).toBe(500);
    expect(mergedTwice).toEqual(mergedOnce);
  });

  it('throws PassiveTelemetryImportError on empty, oversized, or malformed files', () => {
    const opts = { tzOffsetMin: TZ_UTC3, nowMs: localMs(2026, 11, 22, 12, 0) };

    expect(() => parsePassiveTelemetryFile('', opts)).toThrow(PassiveTelemetryImportError);
    expect(() => parsePassiveTelemetryFile('   \uFEFF \n ', opts)).toThrow(
      PassiveTelemetryImportError,
    );
    expect(() => parsePassiveTelemetryFile('x'.repeat(15 * 1024 * 1024 + 1), opts)).toThrow(
      PassiveTelemetryImportError,
    );
    expect(() => parsePassiveTelemetryFile('{broken json', opts)).toThrow(
      PassiveTelemetryImportError,
    );
    expect(() => parsePassiveTelemetryFile('[]', opts)).toThrow(PassiveTelemetryImportError);
    expect(() => parsePassiveTelemetryFile('{"passiveDaily":[]}', opts)).toThrow(
      PassiveTelemetryImportError,
    );
    expect(() => parsePassiveTelemetryFile('{"unexpected":true}', opts)).toThrow(
      PassiveTelemetryImportError,
    );
    expect(() =>
      parsePassiveTelemetryFile(JSON.stringify([{ kind: 'passive_daily', dayStartMs: 123 }]), opts),
    ).toThrow(PassiveTelemetryImportError);
    expect(() => parsePassiveTelemetryFile('DATE,STEPS\n2026-11-22,100', opts)).toThrow(
      PassiveTelemetryImportError,
    );
    expect(() => parsePassiveTelemetryFile('TIMESTAMP,STEPS,HEART_RATE', opts)).toThrow(
      PassiveTelemetryImportError,
    );
    expect(() => parsePassiveTelemetryFile('TIMESTAMP,STEPS\ninvalid,100', opts)).toThrow(
      PassiveTelemetryImportError,
    );
  });
});
