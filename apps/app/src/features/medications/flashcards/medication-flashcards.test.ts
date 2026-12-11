import { describe, expect, it } from 'vitest';

import {
  advanceFlashcardSession,
  buildUserCollectionDecks,
  createFlashcardSession,
  READY_FLASHCARD_DECKS,
} from '@/features/medications/flashcards/medication-flashcards';
import type { ItemCollectionsState } from '@/state/item-collections';

describe('medication flashcards', () => {
  it('ships ready-made clinical decks for psychiatry, neurology, cardiology, and ICU', () => {
    const ids = READY_FLASHCARD_DECKS.map((deck) => deck.id);
    expect(ids).toEqual([
      'preset:psychiatry',
      'preset:neurology',
      'preset:cardiology',
      'preset:icu',
    ]);
    for (const deck of READY_FLASHCARD_DECKS) {
      expect(deck.cards.length).toBeGreaterThanOrEqual(12);
      expect(new Set(deck.cards.map((card) => card.id)).size).toBe(deck.cards.length);
      for (const card of deck.cards) {
        expect(card.title.length).toBeGreaterThan(0);
        expect(card.facts.length).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('builds decks from user favorites and named collections containing medications', () => {
    const state: ItemCollectionsState = {
      version: 2,
      favorites: [
        {
          kind: 'document',
          id: 'esklp.mnn.quetiapine',
          title: 'Кветиапин',
          documentKind: 'medication',
          addedAt: '2026-11-30T00:00:00Z',
        },
        {
          kind: 'tool',
          id: 'adult-egfr-ckd-epi-2021',
          addedAt: '2026-11-30T00:00:00Z',
        },
      ],
      collections: [
        {
          id: 'col-1',
          name: 'Дежурство',
          createdAt: '2026-11-30T00:00:00Z',
          items: [
            {
              kind: 'document',
              id: 'esklp.mnn.risperidone',
              title: 'Рисперидон',
              documentKind: 'medication',
              addedAt: '2026-11-30T00:00:00Z',
            },
          ],
        },
      ],
    };

    const userDecks = buildUserCollectionDecks(state, []);
    expect(userDecks.map((deck) => deck.title)).toEqual(['Избранные препараты', 'Дежурство']);
    expect(userDecks[0]?.cards[0]?.title).toBe('Кветиапин');
    expect(userDecks[1]?.cards[0]?.title).toBe('Рисперидон');
  });

  it('requeues repeated cards and completes once every card is marked known', () => {
    const cards = READY_FLASHCARD_DECKS[0]?.cards.slice(0, 3) ?? [];
    let session = createFlashcardSession(cards);
    expect(session.totalUnique).toBe(3);

    const firstId = session.queue[0]?.id;
    session = advanceFlashcardSession(session, 'repeat');
    expect(session.repeatCount).toBe(1);
    expect(session.queue.length).toBe(3);
    expect(session.queue[2]?.id).toBe(firstId);

    session = advanceFlashcardSession(session, 'know');
    session = advanceFlashcardSession(session, 'know');
    session = advanceFlashcardSession(session, 'know');
    expect(session.queue.length).toBe(0);
    expect(session.knownIds.length).toBe(3);
  });
});
