import { notesPath, withNotesFullscreen } from '@/features/notes/notes-routing';
import {
  createPatientCard,
  loadPatientNotes,
  type PatientNotesSnapshot,
} from '@/state/patient-notes';

const DEFAULT_NOTES_CARD_TITLE = 'Заметки';

/**
 * Resolves the target notebook card for a 1-tap new note: prefers a card titled «Заметки»,
 * otherwise reuses the first existing card, or creates «Заметки» when the user has none yet.
 */
export function resolveQuickNoteTargetHash(
  snapshot: PatientNotesSnapshot,
  createCard: (title: string) => PatientNotesSnapshot,
): string {
  const existing =
    snapshot.cards.find(
      (card) =>
        card.title.trim().toLocaleLowerCase('ru') === DEFAULT_NOTES_CARD_TITLE.toLowerCase(),
    ) ?? snapshot.cards[0];
  const card = existing ?? createCard(DEFAULT_NOTES_CARD_TITLE).cards[0];
  if (!card) return notesPath();
  return withNotesFullscreen(notesPath(card.id, 'new'), true);
}

/** Opens a fresh blank note editor in one tap from Home or «Мои файлы». */
export function openNewQuickNote(): void {
  const hash = resolveQuickNoteTargetHash(loadPatientNotes(), (title) => createPatientCard(title));
  window.location.hash = hash;
}
