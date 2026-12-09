import {
  loadUserHighlights,
  putUserHighlights,
  type UserDocumentHighlight,
  type UserHighlightColor,
} from '@/state/user-library-highlights';

/** Change only the editable fields; preserve the latest anchor and edition metadata. */
export function editHighlightNote(
  item: UserDocumentHighlight,
  note: string,
  color: UserHighlightColor,
  updatedAt: string,
): UserDocumentHighlight {
  const { note: _previous, ...record } = item;
  const trimmed = note.trim();
  return { ...record, color, updatedAt, ...(trimmed ? { note: trimmed } : {}) };
}

export async function saveHighlightNote(
  item: UserDocumentHighlight,
  note: string,
  color: UserHighlightColor,
): Promise<void> {
  const latest = (await loadUserHighlights(item.documentId)).find(
    (record) => record.id === item.id,
  );
  if (!latest) throw new Error('Выделение больше не существует.');
  await putUserHighlights([editHighlightNote(latest, note, color, new Date().toISOString())]);
}
