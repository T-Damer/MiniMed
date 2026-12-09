import { expect, it } from 'vitest';
import { editHighlightNote } from '@/features/library/highlight-note';
import type { UserDocumentHighlight } from '@/state/user-library-highlights';

it('updates note and color without losing the saved quote or anchor', () => {
  const item: UserDocumentHighlight = {
    id: 'mark',
    documentId: 'document',
    pageAnchor: 'section',
    start: 12,
    end: 17,
    quote: 'фраза',
    note: 'old',
    color: 'yellow',
    createdAt: '2026-01-01',
    anchoredRevision: 'rev',
  };
  expect(editHighlightNote(item, '  новая заметка ', 'blue', '2026-12-10')).toEqual({
    ...item,
    note: 'новая заметка',
    color: 'blue',
    updatedAt: '2026-12-10',
  });
  expect(editHighlightNote(item, '  ', 'pink', '2026-12-10')).not.toHaveProperty('note');
});
