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
