import { expect, it } from 'vitest';
import {
  advanceFlashcardSession,
  createFlashcardSession,
} from '@/features/medications/flashcards/medication-flashcards';
import { narcologyDecks } from '@/features/medications/flashcards/narcology';

it('keeps each case distinct through repetition and links the five guideline topics', () => {
  const cards = narcologyDecks.flatMap((deck) => deck.cards);
  expect(new Set(cards.map((card) => card.id)).size).toBe(13);
  expect(new Set(cards.map((card) => card.documentId))).toEqual(
    new Set(['kr.rf.784_1', 'kr.rf.590_2', 'kr.rf.888_1', 'kr.rf.32_2', 'kr.rf.817_1']),
  );
  let state = advanceFlashcardSession(createFlashcardSession(cards), 'repeat');
  expect(state.queue[0]).toBe(cards[1]);
  for (const _ of cards) state = advanceFlashcardSession(state, 'know');
  expect(state.queue).toHaveLength(0);
  expect(state.knownIds.length).toBe(cards.length);
});
