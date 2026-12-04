import { describe, expect, it } from 'vitest';

import { parseComparisonIndex } from '@/features/drug-comparison/comparison-index';
import { streamIndex } from '@/features/drug-comparison/comparison-index.worker';

describe('comparison index worker batches', () => {
  it('transfers every card and document of the real generated index without changing their order', async () => {
    const { default: raw } = await import('@/features/drug-comparison/data/comparison-index.json');
    const source = parseComparisonIndex(raw);
    const messages = [...streamIndex(source)];
    const cards = messages.flatMap((message) => (message.type === 'cards' ? message.cards : []));
    const documents = Object.fromEntries(
      messages.flatMap((message) => (message.type === 'documents' ? message.documents : [])),
    );

    expect(messages[0]).toEqual({
      type: 'header',
      header: {
        schemaVersion: source.schemaVersion,
        basis: source.basis,
        modules: source.modules,
        forms: source.forms,
      },
    });
    expect(messages.at(-1)).toEqual({ type: 'done' });
    expect(
      messages.every((message) => message.type !== 'cards' || message.cards.length <= 128),
    ).toBe(true);
    expect(
      messages.every((message) => message.type !== 'documents' || message.documents.length <= 256),
    ).toBe(true);
    expect(cards).toEqual(source.cards);
    expect(documents).toEqual(source.documents);
  });
});
