import { describe, expect, it } from 'vitest';

import { appendDictatedText } from '@/components/dictation-text';

describe('appendDictatedText', () => {
  it('appends spoken text with a single separator space when needed', () => {
    expect(appendDictatedText('', 'Контроль ЭКГ')).toBe('Контроль ЭКГ');
    expect(appendDictatedText('Доза 5 мг', 'вечером')).toBe('Доза 5 мг вечером');
  });

  it('preserves existing trailing space or newline without doubling it', () => {
    expect(appendDictatedText('Доза 5 мг ', 'вечером')).toBe('Доза 5 мг вечером');
    expect(appendDictatedText('Строка 1\n', 'Строка 2')).toBe('Строка 1\nСтрока 2');
  });

  it('keeps current text untouched when spoken fragment is empty', () => {
    expect(appendDictatedText('Текст с пробелом ', '   ')).toBe('Текст с пробелом ');
  });
});
