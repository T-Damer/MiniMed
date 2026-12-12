import { expect, it } from 'vitest';
import {
  articleSources,
  residual,
  sectionsFor,
  stageDetails,
  stages,
} from '@/features/narcology/clinicalGuide';
import { plotsFor } from '@/features/narcology/elimination';
import { profileFor, profiles } from '@/features/narcology/kinetics';
import { molecules } from '@/features/narcology/molecules';
import { substances } from '@/features/narcology/substances';

it('covers every inventory row exactly once and binds stages, forms, structures and sources', () => {
  const all = sectionsFor('');
  expect(all).toHaveLength(10);
  expect(all.flatMap((s) => s.rows.map((r) => r.row))).toEqual(
    Array.from({ length: 47 }, (_, i) => i + 2),
  );
  for (const item of substances) {
    expect(item.routes.length).toBeGreaterThan(0);
    expect(stageDetails(item)).toHaveLength(stages.length);
    if (item.cid) expect(molecules[item.cid].smiles.length).toBeGreaterThan(0);
    const sources = articleSources(item);
    expect(sources.every((s) => s.url?.startsWith('https://'))).toBe(true);
    expect(sources.some((s) => s.publisher === 'PubChem')).toBe(Boolean(item.cid));
    const profile = profileFor(item.kinetics);
    expect(Boolean(profile)).toBe(!item.kineticsGap);
    if (!profile) continue;
    expect(profile.sources.length).toBeGreaterThan(0);
    for (const source of profile.sources) expect(sources).toContainEqual(source);
    for (const plot of plotsFor(profile)) {
      expect(plot.end).toBeGreaterThan(0);
      expect(plot.line ?? plot.samples).toBeDefined();
      expect(JSON.stringify(plot)).not.toMatch(/NaN|Infinity|null/);
    }
  }
});
it('matches slang and classes without deriving a molecule or clearance for mixtures', () => {
  expect(sectionsFor('  СПАЙС ')[0]?.rows).toMatchObject([
    { cid: null, name: 'Синтетические каннабиноиды' },
  ]);
  expect(sectionsFor('опиоиды')[0]?.rows).toHaveLength(7);
  expect(sectionsFor('no such agent')).toEqual([]);
  expect(substances.filter((s) => !s.kinetics).map((s) => s.name)).toEqual([
    'Меткатинон',
    '1,2-Дихлорэтан',
    'Освежители воздуха',
    'Бутан',
  ]);
  expect(new Set(substances.flatMap((s) => (s.kinetics ? [s.kinetics] : [])))).toEqual(
    new Set(Object.keys(profiles)),
  );
  expect(profiles.solvent.subject).toContain('Только толуол');
  expect(profiles.psilocin.subject).toBe('Свободный псилоцин');
});
it('models superposition only after the second peak without a clearance cutoff', () => {
  expect(residual(0, true)).toBe(1);
  expect(residual(1, false)).toBe(0.5);
  expect(residual(1, true)).toBe(1.5);
  expect(residual(2, true)).toBe(0.75);
  expect(residual(5, false)).toBeCloseTo(0.03125);
});
it('scales the range and the second exposure in physical time', () => {
  const [heroin] = plotsFor(profiles.heroin);
  expect(heroin).toMatchObject({ unit: 'мин', end: 24, title: 'T½ 2–6 мин' });
  expect(heroin?.line).toContain('L99.50 80.00');
  expect(heroin?.band).toContain('L99.50 104.00');
  expect(heroin?.repeat).toMatch(/^M99\.5 80 L99\.50 16\.00/);
  expect(plotsFor(profiles.thc).map((p) => [p.end, p.unit])).toEqual([
    [228, 'ч'],
    [52, 'сут'],
  ]);
  expect(plotsFor(profiles.ketamine).map((p) => p.end)).toEqual([68, 744]);
  for (const profile of [
    profiles.mdma,
    profiles.ghb,
    profiles.toluene,
    profiles.jwh,
    profiles.thc,
  ]) {
    expect(plotsFor(profile).every((p) => !p.repeat)).toBe(true);
  }
});
it('keeps zero-order decline and measured samples distinct from extrapolation', () => {
  const [ethanol] = plotsFor(profiles.ethanol);
  expect(ethanol).toMatchObject({ end: 2, ceiling: 70, suffix: '' });
  expect(ethanol?.line).toContain('L161.00 64.00');
  expect(ethanol?.band).toContain('L284.00 84.57');
  const [drops] = plotsFor(profiles.tropicamide);
  expect(drops?.line).toBeUndefined();
  expect(drops?.samples?.map((p) => [p.minutes, p.label])).toEqual([
    [5, '2,8'],
    [60, '0,46'],
    [120, '<0,24'],
  ]);
});
