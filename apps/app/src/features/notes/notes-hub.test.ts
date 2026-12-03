import { describe, expect, it } from 'vitest';
import { notesHubSections } from '@/features/notes/notes-hub';
import { readNotesRoute } from '@/features/notes/notes-routing';

describe('notes hub', () => {
  it('contains exactly the six first-class sections, not individual records or cards', () => {
    const sections = notesHubSections(1);
    expect(sections.map((section) => readNotesRoute(section.path).kind)).toEqual([
      'patients',
      'diaries',
      'conversations',
      'forms',
      'templates',
      'my',
    ]);
    expect(sections.find((section) => section.title === 'Ваши заметки')?.path).toBe('#/notes/my');
    expect(sections.find((section) => section.title === 'Записи бесед')?.description).toBe(
      '1 запись',
    );
    expect(
      notesHubSections(2).find((section) => section.title === 'Записи бесед')?.description,
    ).toBe('2 записи');
    expect(
      notesHubSections(5).find((section) => section.title === 'Записи бесед')?.description,
    ).toBe('5 записей');
  });
});
