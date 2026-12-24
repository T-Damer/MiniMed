import { expect, it } from 'vitest';

import { evaluateCalculatorSchema } from '@/features/calculators/calculator-schema-engine';
import { loadToolModuleCalculatorSchemas } from '@/features/calculators/tool-module-test-helpers';

const schemas = loadToolModuleCalculatorSchemas(['content/tool-modules/psychology.json']);

it.each([
  [
    'panss-score',
    { positive: 7, negative: 7, general: 16 },
    { positive: 49, negative: 49, general: 112 },
    30,
    210,
  ],
  [
    'cdss-score',
    Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`item${i + 1}`, 0])),
    Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`item${i + 1}`, 3])),
    0,
    27,
  ],
  [
    'simpson-angus-score',
    Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`item${i + 1}`, 0])),
    Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`item${i + 1}`, 4])),
    0,
    4,
  ],
  [
    'hama-score',
    Object.fromEntries(Array.from({ length: 14 }, (_, i) => [`item${i + 1}`, 0])),
    Object.fromEntries(Array.from({ length: 14 }, (_, i) => [`item${i + 1}`, 4])),
    0,
    56,
  ],
] as const)('scores %s within the original instrument range', (slug, low, high, min, max) => {
  const schema = schemas.find((candidate) => candidate.slug === slug);
  if (!schema) throw new Error(`Missing schema: ${slug}`);
  for (const [inputs, value] of [
    [low, min],
    [high, max],
  ] as const) {
    const result = evaluateCalculatorSchema(schema, inputs);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.outputs[0]).toMatchObject({ kind: 'number', value });
  }
  const first = Object.keys(high)[0];
  if (!first) throw new Error('Missing inputs');
  expect(evaluateCalculatorSchema(schema, { ...high, [first]: 1000 }).ok).toBe(false);
});

it.each([
  ['madrs-score', 10, 0, 6, 60],
  ['ymrs-score', 11, 0, 4, 60],
  ['bai-score', 21, 0, 3, 63],
  ['bdi-ii-score', 21, 0, 3, 63],
  ['asrm-score', 5, 0, 4, 20],
  ['drs-r98-severity', 13, 0, 3, 39],
  ['whodas-12-simple', 12, 0, 4, 48],
  ['stai-s-score', 20, 1, 4, 80],
  ['stai-t-score', 20, 1, 4, 80],
] as const)('requires every scored item within the bounds of %s', (slug, n, min, max, total) => {
  const schema = schemas.find((s) => s.slug === slug);
  if (!schema) throw Error(slug);
  const scores = (high: boolean) =>
    Object.fromEntries(
      Array.from({ length: n }, (_, i) => [
        'item' + (i + 1),
        high ? (slug === 'ymrs-score' && [5, 6, 8, 9].includes(i + 1) ? 8 : max) : min,
      ]),
    );
  for (const high of [false, true]) {
    const result = evaluateCalculatorSchema(schema, scores(high));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.outputs[0]).toMatchObject({ value: high ? total : n * min });
  }
  expect(evaluateCalculatorSchema(schema, { ...scores(true), item1: max + 1 }).ok).toBe(false);
  expect(evaluateCalculatorSchema(schema, { ...scores(true), item1: min - 1 }).ok).toBe(false);
  expect(evaluateCalculatorSchema(schema, {}).ok).toBe(false);
});

it('requires all three MDQ criteria and keeps the symptom count', () => {
  const schema = schemas.find((s) => s.slug === 'mdq-screen');
  if (!schema) throw Error('MDQ');
  for (const item1 of [6, 7, 13])
    for (const concurrent of [0, 1])
      for (const impact of [0, 1]) {
        const result = evaluateCalculatorSchema(schema, { item1, concurrent, impact });
        expect(result.ok).toBe(true);
        if (!result.ok) continue;
        expect(result.outputs[0]).toMatchObject({ value: item1 });
        expect(result.evaluation.verdict?.rangeId).toBe(
          item1 >= 7 && concurrent && impact ? 'positive' : 'below',
        );
        expect(
          result.warnings.find((warning) => warning.code === 'interpretation')?.message,
        ).toContain(result.evaluation.verdict?.title);
      }
});

it('uses the separate BARS global assessment regardless of the component sum', () => {
  const schema = schemas.find((s) => s.slug === 'bars-akathisia');
  if (!schema) throw Error('BARS');
  for (const item4 of [0, 1, 2, 5]) {
    const result = evaluateCalculatorSchema(schema, { item1: 3, item2: 3, item3: 3, item4 });
    expect(result.ok).toBe(true);
    if (!result.ok) continue;
    expect(result.outputs[0]).toMatchObject({ value: item4 });
    expect(result.evaluation.verdict?.rangeId).toBe(item4 >= 2 ? 'positive' : 'below');
    expect(result.warnings.find((warning) => warning.code === 'interpretation')?.message).toContain(
      result.evaluation.verdict?.title,
    );
  }
});
