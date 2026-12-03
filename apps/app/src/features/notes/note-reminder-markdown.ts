/**
 * Custom Markdown reminder directive helpers for notes.
 *
 * Syntax:
 *   [reminder: YYYY-MM-DD]
 *   [reminder: YYYY-MM-DD HH:MM]
 *   [reminder: YYYY-MM-DD | Короткий текст]
 *   [reminder: YYYY-MM-DD HH:MM | Короткий текст]
 */

export interface ParsedReminderDirective {
  readonly date: string;
  readonly time: string;
  readonly note: string;
}

export interface ReminderDirectiveExtraction {
  readonly reminder: ParsedReminderDirective | null;
  readonly cleanedMarkdown: string;
}

const REMINDER_DIRECTIVE_PATTERN =
  /\[reminder:\s*(\d{4}-\d{2}-\d{2})(?:\s+(\d{2}:\d{2}))?(?:\s*\|\s*([^\]]+?))?\s*\]/iu;

function isValidCalendarDate(date: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(date);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const candidate = new Date(year, month - 1, day);
  return (
    candidate.getFullYear() === year &&
    candidate.getMonth() === month - 1 &&
    candidate.getDate() === day
  );
}

function isValidClockTime(time: string): boolean {
  const match = /^(\d{2}):(\d{2})$/u.exec(time);
  if (!match) return false;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours >= 0 && hours <= 23 && minutes >= 0 && minutes <= 59;
}

/**
 * Extracts the first valid `[reminder: ...]` directive from Markdown text and
 * removes the directive token so the UI can render it as a structured chip.
 */
export function extractReminderDirective(markdown: string): ReminderDirectiveExtraction {
  const match = REMINDER_DIRECTIVE_PATTERN.exec(markdown);
  if (!match) return { reminder: null, cleanedMarkdown: markdown };
  const date = match[1] ?? '';
  const time = match[2] ?? '';
  const note = (match[3] ?? '').trim();
  if (!isValidCalendarDate(date)) return { reminder: null, cleanedMarkdown: markdown };
  if (time && !isValidClockTime(time)) return { reminder: null, cleanedMarkdown: markdown };

  const before = markdown.slice(0, match.index);
  const after = markdown.slice(match.index + match[0].length);
  const cleanedMarkdown = `${before}${after}`
    .replace(/[ \t]+\n/gu, '\n')
    .replace(/\n{3,}/gu, '\n\n')
    .trim();

  return {
    reminder: { date, time, note },
    cleanedMarkdown,
  };
}

/** Serializes a reminder into the custom `[reminder: ...]` Markdown directive. */
export function formatReminderDirective(directive: ParsedReminderDirective): string {
  const date = directive.date.trim();
  if (!isValidCalendarDate(date)) return '';
  const time = directive.time.trim();
  const timePart = time && isValidClockTime(time) ? ` ${time}` : '';
  const note = directive.note.replace(/[\r\n\]]+/gu, ' ').trim();
  const notePart = note ? ` | ${note}` : '';
  return `[reminder: ${date}${timePart}${notePart}]`;
}

/** Computes a local YYYY-MM-DD + 09:00 preset `daysFromNow` days after `now`. */
export function reminderPreset(
  daysFromNow: number,
  now: Date = new Date(),
): { readonly date: string; readonly time: string } {
  const target = new Date(now.getFullYear(), now.getMonth(), now.getDate() + daysFromNow, 9, 0, 0);
  const pad = (part: number): string => String(part).padStart(2, '0');
  return {
    date: `${target.getFullYear()}-${pad(target.getMonth() + 1)}-${pad(target.getDate())}`,
    time: '09:00',
  };
}

/** Formats a draft reminder (`YYYY-MM-DD`, optional `HH:MM`) for display on the inline chip. */
export function formatDraftReminderLabel(dateValue: string, timeValue: string): string {
  if (!isValidCalendarDate(dateValue)) return '';
  const time = timeValue && isValidClockTime(timeValue) ? timeValue : '';
  const parsed = new Date(`${dateValue}T${time || '00:00'}`);
  if (Number.isNaN(parsed.getTime())) return dateValue;
  return new Intl.DateTimeFormat(
    'ru-RU',
    time
      ? {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        }
      : {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        },
  ).format(parsed);
}
