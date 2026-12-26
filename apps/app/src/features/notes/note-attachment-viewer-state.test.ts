import { expect, it } from 'vitest';
import { noteFileKind } from '@/features/notes/note-attachment-viewer-state';

it('recognizes legacy voice recordings while keeping other WebM videos playable as video', () => {
  const file = {
    id: 'legacy',
    noteId: 'test',
    createdAt: '2026-12-01',
    name: 'Голос 17-25-16.webm',
    mimeType: 'video/webm',
    size: 0,
    blob: new Blob([], { type: 'video/webm' }),
  };
  expect(noteFileKind(file)).toBe('audio');
  expect(noteFileKind({ ...file, name: 'Видео.webm' })).toBe('video');
  expect(
    noteFileKind({ ...file, name: 'Диктофон.webm', blob: new Blob([], { type: 'audio/webm' }) }),
  ).toBe('audio');
});
