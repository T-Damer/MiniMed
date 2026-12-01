import { describe, expect, it, vi } from 'vitest';

import { resolveQuickNoteTargetHash } from '@/features/notes/quick-note-entry';
import type { PatientNotesSnapshot } from '@/state/patient-notes';

const CARD_A = {
  id: 'card-1',
  title: 'Приём',
  summary: '',
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
};

const CARD_NOTES = {
  id: 'card-notes',
  title: 'Заметки',
  summary: '',
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
};

describe('resolveQuickNoteTargetHash', () => {
  it('prefers an existing card titled «Заметки» without creating a new card', () => {
    const createCard = vi.fn<(title: string) => PatientNotesSnapshot>();
    const hash = resolveQuickNoteTargetHash({ cards: [CARD_A, CARD_NOTES], notes: [] }, createCard);
    expect(createCard).not.toHaveBeenCalled();
    expect(hash).toContain('#/notes/card-notes/records/new');
  });

  it('reuses the first card when no «Заметки» card exists', () => {
    const createCard = vi.fn<(title: string) => PatientNotesSnapshot>();
    const hash = resolveQuickNoteTargetHash({ cards: [CARD_A], notes: [] }, createCard);
    expect(createCard).not.toHaveBeenCalled();
    expect(hash).toContain('#/notes/card-1/records/new');
  });

  it('creates «Заметки» when the user has no note cards yet', () => {
    const createCard = vi.fn<(title: string) => PatientNotesSnapshot>(() => ({
      cards: [CARD_NOTES],
      notes: [],
    }));
    const hash = resolveQuickNoteTargetHash({ cards: [], notes: [] }, createCard);
    expect(createCard).toHaveBeenCalledWith('Заметки');
    expect(hash).toContain('#/notes/card-notes/records/new');
  });
});
