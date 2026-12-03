import { describe, expect, it } from 'vitest';

import {
  extractReminderDirective,
  formatDraftReminderLabel,
  formatReminderDirective,
  reminderPreset,
} from './note-reminder-markdown';

describe('note-reminder-markdown', () => {
  it('extracts date-only and date-time directives and cleans markdown', () => {
    const dateOnly = extractReminderDirective('Контроль АД\n[reminder: 2026-12-15]\nУтром');
    expect(dateOnly.reminder).toEqual({ date: '2026-12-15', time: '', note: '' });
    expect(dateOnly.cleanedMarkdown).toBe('Контроль АД\n\nУтром');

    const withTimeAndNote = extractReminderDirective(
      '[reminder: 2026-12-20 09:30 | Повторный анализ крови]\nНазначена терапия',
    );
    expect(withTimeAndNote.reminder).toEqual({
      date: '2026-12-20',
      time: '09:30',
      note: 'Повторный анализ крови',
    });
    expect(withTimeAndNote.cleanedMarkdown).toBe('Назначена терапия');
  });

  it('ignores invalid calendar dates and out-of-range times', () => {
    expect(extractReminderDirective('[reminder: 2026-02-31]').reminder).toBeNull();
    expect(extractReminderDirective('[reminder: 2026-12-20 25:99]').reminder).toBeNull();
    expect(extractReminderDirective('Обычный текст [ссылка](#/notes)').reminder).toBeNull();
  });

  it('serializes and round-trips directives cleanly', () => {
    const formatted = formatReminderDirective({
      date: '2026-12-24',
      time: '14:15',
      note: 'Осмотр',
    });
    expect(formatted).toBe('[reminder: 2026-12-24 14:15 | Осмотр]');
    expect(extractReminderDirective(formatted).reminder).toEqual({
      date: '2026-12-24',
      time: '14:15',
      note: 'Осмотр',
    });
  });

  it('builds local presets and human-readable Russian labels', () => {
    const base = new Date(2026, 11, 3, 12, 0, 0);
    expect(reminderPreset(1, base)).toEqual({ date: '2026-12-04', time: '09:00' });
    expect(reminderPreset(7, base)).toEqual({ date: '2026-12-10', time: '09:00' });
    expect(formatDraftReminderLabel('2026-12-04', '09:00')).toMatch(/04.*2026.*09:00/u);
    expect(formatDraftReminderLabel('2026-12-04', '')).toMatch(/04.*2026/u);
  });
});
