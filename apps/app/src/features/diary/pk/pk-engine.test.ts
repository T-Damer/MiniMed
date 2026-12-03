import { describe, expect, it } from 'vitest';
import { CARE_DOSE_FIELD } from '@/features/diary/diary-care';
import type { DiaryEntry, DiaryInvitation } from '@/features/diary/diary-model';
import { PSYCHOTROPIC_PHARMACOLOGY_PROFILES } from '@/features/medications/pharmacology/psychotropic-pharmacology';
import {
  batemanNormalized,
  batemanTmax,
  batemanValue,
  buildPkTimeline,
  depotCascadeValue,
  estimateKaFromTmax,
  fractionRemainingInBody,
  interpolateTrackLevel,
  keFromHalfLifeHours,
  MS_PER_HOUR,
  resolveItemPk,
} from './pk-engine';

describe('pk-engine math', () => {
  it('inverts Tmax accurately to ka and hits peak at Tmax', () => {
    const ke = keFromHalfLifeHours(12);
    const targetTmax = 2.0;
    const ka = estimateKaFromTmax(targetTmax, ke);
    expect(ka).toBeGreaterThan(ke);
    expect(batemanTmax(ke, ka)).toBeCloseTo(targetTmax, 3);
    expect(batemanNormalized(targetTmax, ke, ka)).toBeCloseTo(1.0, 5);
    expect(batemanNormalized(targetTmax * 0.5, ke, ka)).toBeLessThan(1.0);
    expect(batemanNormalized(targetTmax * 3, ke, ka)).toBeLessThan(1.0);
  });

  it("handles ka ≈ ke singularity via L'Hopital limit cleanly", () => {
    const ke = 0.2;
    const val = batemanValue(5, ke, ke);
    expect(val).toBeCloseTo(ke * 5 * Math.exp(-ke * 5), 6);
    expect(fractionRemainingInBody(5, ke, ke)).toBeCloseTo((1 + ke * 5) * Math.exp(-ke * 5), 6);
  });

  it('fractionRemainingInBody decreases monotonically from 1 toward 0', () => {
    const ke = keFromHalfLifeHours(8);
    const ka = estimateKaFromTmax(1.5, ke);
    const samples = [0, 0.5, 1.5, 4, 8, 24, 72].map((t) => fractionRemainingInBody(t, ke, ka));
    expect(samples[0]).toBe(1);
    for (let i = 1; i < samples.length; i += 1) {
      expect(samples[i]).toBeLessThan(samples[i - 1] ?? 1);
      expect(samples[i]).toBeGreaterThanOrEqual(0);
    }
  });

  it('computes non-negative smooth flip-flop depot cascade', () => {
    const k1 = keFromHalfLifeHours(600);
    const k2 = k1 * 5;
    const k3 = k2 * 3;
    expect(depotCascadeValue(0, k1, k2, k3)).toBeCloseTo(0, 6);
    const day3 = depotCascadeValue(72, k1, k2, k3);
    const day7 = depotCascadeValue(168, k1, k2, k3);
    const day60 = depotCascadeValue(1440, k1, k2, k3);
    expect(day3).toBeGreaterThan(0);
    expect(day7).toBeGreaterThan(day3 * 0.5);
    expect(day60).toBeLessThan(day7);
  });
});

describe('psychotropic pkModel coverage and resolution', () => {
  it('populates structured pkModel for all 42 curated psychotropic profiles', () => {
    expect(PSYCHOTROPIC_PHARMACOLOGY_PROFILES.length).toBeGreaterThanOrEqual(42);
    for (const profile of PSYCHOTROPIC_PHARMACOLOGY_PROFILES) {
      const model = profile.pk.pkModel;
      expect(model, `Missing pkModel for ${profile.inns[0]}`).toBeDefined();
      expect(model?.halfLifeHours[0]).toBeGreaterThan(0);
      expect(model?.halfLifeHours[1]).toBeGreaterThanOrEqual(model?.halfLifeHours[0] ?? 0);
      expect(model?.tmaxHours[0]).toBeGreaterThan(0);
      expect(model?.tmaxHours[1]).toBeGreaterThanOrEqual(model?.tmaxHours[0] ?? 0);
      expect(model?.sourceRef.length).toBeGreaterThan(3);
    }
  });

  it('applies XR form overrides and food effects cleanly', () => {
    const ir = resolveItemPk({ name: 'Кветиапин', form: 'таблетки' });
    const xr = resolveItemPk({ name: 'Кветиапин пролонг XR', form: 'таблетки пролонг' });
    expect(ir.modeled).toBe(true);
    expect(xr.modeled).toBe(true);
    if (ir.modeled && xr.modeled) {
      expect(xr.median.tmaxHours).toBeGreaterThan(ir.median.tmaxHours);
      expect(xr.formLabel).toContain('XR');
    }

    const luraFast = resolveItemPk({ name: 'Луразидон' }, 'before');
    const luraFed = resolveItemPk({ name: 'Луразидон' }, 'with');
    expect(luraFast.modeled && luraFed.modeled).toBe(true);
    if (luraFast.modeled && luraFed.modeled) {
      expect(luraFed.median.amplitudeFactor).toBeGreaterThan(luraFast.median.amplitudeFactor);
    }
  });

  it('detects depot LAI formulations', () => {
    const depot = resolveItemPk({ name: 'Палиперидон', form: 'Ксеплион суспензия депо в/м' });
    expect(depot.modeled).toBe(true);
    if (depot.modeled) {
      expect(depot.isDepot).toBe(true);
      expect(depot.median.halfLifeHours).toBeGreaterThan(500);
    }
  });

  it('returns honest unmodeled fallback for unknown substances', () => {
    const unknown = resolveItemPk({ name: 'Неизвестный витамин Х' });
    expect(unknown.modeled).toBe(false);
  });
});

describe('buildPkTimeline superposition & interpolation', () => {
  const baseDay = Date.parse('2026-11-30T00:00:00+03:00');
  const invitation: DiaryInvitation = {
    v: 2,
    id: 'test-diary-pk',
    template: 'custom',
    title: 'Дневник',
    issuedAt: '2026-11-25T08:00:00+03:00',
    fields: [],
    plan: [
      {
        id: 'med-quet',
        name: 'Кветиапин',
        dose: '50 мг',
        times: [{ time: '22:00' }],
      },
      {
        id: 'med-sertraline',
        name: 'Сертралин',
        dose: '50 мг',
        times: [{ time: '09:00', meal: 'with' }],
      },
      {
        id: 'med-unknown',
        name: 'Магний B6',
        dose: '1 таб',
        times: [{ time: '09:00' }],
      },
    ],
  };

  const entries: DiaryEntry[] = [
    {
      id: 'e-prev-sert',
      at: new Date(baseDay - 15 * MS_PER_HOUR).toISOString(), // Yesterday 09:00
      values: {
        [CARE_DOSE_FIELD]: { item: 'med-sertraline', slot: '09:00', done: true, dose: '50 мг' },
      },
    },
    {
      id: 'e-today-sert',
      at: new Date(baseDay + 9 * MS_PER_HOUR).toISOString(), // Today 09:00
      values: {
        [CARE_DOSE_FIELD]: { item: 'med-sertraline', slot: '09:00', done: true, dose: '50 мг' },
      },
    },
    {
      id: 'e-today-quet',
      at: new Date(baseDay + 21 * MS_PER_HOUR).toISOString(), // Today 21:00
      values: { [CARE_DOSE_FIELD]: { item: 'med-quet', slot: '22:00', done: true, dose: '50 мг' } },
    },
    {
      id: 'e-today-mg',
      at: new Date(baseDay + 9 * MS_PER_HOUR).toISOString(),
      values: {
        [CARE_DOSE_FIELD]: { item: 'med-unknown', slot: '09:00', done: true, dose: '1 таб' },
      },
    },
  ];

  it('builds modeled curves with carryover and marker-only track for unmodeled items', () => {
    const timeline = buildPkTimeline({
      invitation,
      entries,
      windowStartMs: baseDay,
      windowEndMs: baseDay + 24 * MS_PER_HOUR,
      stepMinutes: 15,
      referenceNowMs: baseDay + 15 * MS_PER_HOUR,
    });

    expect(timeline.tracks).toHaveLength(3);
    const sert = timeline.tracks.find((t) => t.itemId === 'med-sertraline');
    const quet = timeline.tracks.find((t) => t.itemId === 'med-quet');
    const mg = timeline.tracks.find((t) => t.itemId === 'med-unknown');

    expect(sert?.modeled).toBe(true);
    // Sertraline carryover from yesterday's dose should be > 0 at midnight.
    expect(sert?.samples[0]?.median).toBeGreaterThan(0.2);
    // Level rises after 09:00 dose toward peak around 15:00.
    const at8am = sert ? interpolateTrackLevel(sert, baseDay + 8 * MS_PER_HOUR) : undefined;
    const at3pm = sert ? interpolateTrackLevel(sert, baseDay + 15 * MS_PER_HOUR) : undefined;
    expect(at3pm?.median).toBeGreaterThan(at8am?.median ?? 1);
    expect(sert?.phaseAtNow).toBe('peak');

    // Quetiapine has no prior dose so level at 08:00 is 0, then peaks after 21:00.
    const quetAt8am = quet ? interpolateTrackLevel(quet, baseDay + 8 * MS_PER_HOUR) : undefined;
    const quetAt2230 = quet ? interpolateTrackLevel(quet, baseDay + 22.5 * MS_PER_HOUR) : undefined;
    expect(quetAt8am?.median).toBe(0);
    expect(quetAt2230?.median).toBeGreaterThan(0.8);

    // Magnesium stays marker-only.
    expect(mg?.modeled).toBe(false);
    expect(mg?.samples).toHaveLength(0);
    expect(mg?.events).toHaveLength(1);
  });
});
