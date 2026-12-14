import { describe, expect, it } from 'vitest';
import {
  drugInteractionBriefs,
  interactionBriefs,
  interactionRules,
} from '@/features/drug-interactions/interaction-briefs';
import { ALCOHOL_ITEM_ID } from '@/features/drug-interactions/interaction-check';
import { loadInteractionIndex } from '@/features/drug-interactions/interaction-load';

describe('oral risperidone interaction briefs', () => {
  it('resolves every listed partner to a real card or alcohol in either order', async () => {
    const index = await loadInteractionIndex();
    expect(index.cardBySlug.has('рисперидон')).toBe(true);
    const entries = interactionBriefs('рисперидон');
    expect(entries).toHaveLength(7);
    for (const entry of entries) {
      for (const partner of entry.partners) {
        if (partner !== ALCOHOL_ITEM_ID) expect(index.cardBySlug.has(partner), partner).toBe(true);
        expect(interactionBriefs('рисперидон', partner)).toEqual([entry]);
        expect(interactionBriefs(partner, 'рисперидон')).toEqual([entry]);
      }
    }
  });

  it('keeps the mortality signal population-specific and avoids fuzzy matches', () => {
    expect(interactionBriefs('фуросемид', 'рисперидон')[0]?.title).toContain('пожилых с деменцией');
    expect(interactionBriefs('фуросемид')[0]?.title).toContain('Рисперидон');
    expect(interactionBriefs('рисперидон', 'карбамазепин-комби')).toEqual([]);
    expect(interactionBriefs('палиперидон', 'фуросемид')).toEqual([]);
  });
});

it('resolves both directions and both monographs for every curated pair without inferring similar names', async () => {
  const index = await loadInteractionIndex();
  const pairs = new Set<string>();
  for (const rule of interactionRules) {
    expect(rule.sources.length).toBeGreaterThan(0);
    for (const a of rule.drugs)
      for (const b of rule.partners) {
        for (const id of [a, b]) {
          if (id !== ALCOHOL_ITEM_ID) expect(index.cardBySlug.has(id), id).toBe(true);
          expect(drugInteractionBriefs(id.replaceAll('-', ' ').toUpperCase())).toContain(rule);
        }
        expect(interactionBriefs(a, b)).toEqual([rule]);
        expect(interactionBriefs(b, a)).toEqual([rule]);
        pairs.add([a, b].sort().join('/'));
      }
  }
  expect(pairs.size).toBe(105);
  expect(drugInteractionBriefs('Ибупрофен + парацетамол')).toEqual([]);
  expect(interactionBriefs('ибупрофен', 'диклофенак')).toEqual([]);
});
