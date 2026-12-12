import { expect, it } from 'vitest';
import {
  articleSources,
  residual,
  sectionsFor,
  stageDetails,
  stages,
} from '@/features/narcology/clinicalGuide';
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
    expect(sources.some((s) => s.url?.includes('arupconsult.com'))).toBe(Boolean(item.halfLife));
  }
});
it('matches slang and classes without deriving a molecule or clearance for mixtures', () => {
  expect(sectionsFor('  СПАЙС ')[0]?.rows).toMatchObject([
    { cid: null, name: 'Синтетические каннабиноиды' },
  ]);
  expect(sectionsFor('опиоиды')[0]?.rows).toHaveLength(7);
  expect(sectionsFor('no such agent')).toEqual([]);
  expect(substances.filter((s) => s.halfLife)).toHaveLength(13);
  expect(substances.filter((s) => s.halfLife && !s.cid)).toHaveLength(0);
});
it('models superposition only after the second peak without a clearance cutoff', () => {
  expect(residual(0, true)).toBe(1);
  expect(residual(1, false)).toBe(0.5);
  expect(residual(1, true)).toBe(1.5);
  expect(residual(2, true)).toBe(0.75);
  expect(residual(5, false)).toBeCloseTo(0.03125);
});
