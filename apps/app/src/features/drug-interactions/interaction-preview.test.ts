import { describe, expect, it } from 'vitest';

import { loadInteractionIndex } from './interaction-load';
import {
  EXTRA_INTERACTION_EXAMPLES,
  PRIMARY_INTERACTION_EXAMPLE,
  shouldShowInteractionPreview,
} from './interaction-preview';

describe('InteractionEmptyPreview examples', () => {
  it('references real cards with indexed instructions in the interaction index', async () => {
    const index = await loadInteractionIndex();
    const allExamples = [PRIMARY_INTERACTION_EXAMPLE, ...EXTRA_INTERACTION_EXAMPLES];

    for (const example of allExamples) {
      for (const slug of example.slugs) {
        const card = index.cardBySlug.get(slug);
        expect(card, `missing slug ${slug}`).toBeDefined();
        const docs = card === undefined ? [] : (index.documentsOfCard.get(card) ?? []);
        expect(docs.length, `expected indexed instruction docs for ${slug}`).toBeGreaterThan(0);
      }
    }
  });

  it('hides the placeholder preview immediately on input or drug selection', () => {
    expect(
      shouldShowInteractionPreview({
        itemCount: 0,
        unresolvedCount: 0,
        resolving: false,
        query: '',
      }),
    ).toBe(true);

    expect(
      shouldShowInteractionPreview({
        itemCount: 0,
        unresolvedCount: 0,
        resolving: false,
        query: 'в',
      }),
    ).toBe(false);

    expect(
      shouldShowInteractionPreview({
        itemCount: 1,
        unresolvedCount: 0,
        resolving: false,
        query: '',
      }),
    ).toBe(false);

    expect(
      shouldShowInteractionPreview({
        itemCount: 0,
        unresolvedCount: 0,
        resolving: true,
        query: '',
      }),
    ).toBe(false);
  });
});
