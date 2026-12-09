import { expect, it } from 'vitest';
import { isReaderLinkCaseAllowed } from '@/features/library/reader-link-case';
import { segmentReaderToolLinks } from '@/features/library/reader-tool-links';

it('does not link Russian possessive pronouns in prose', () => {
  for (const text of [
    'Ваш врач',
    'ваш врач',
    'ваша карта',
    'ваши данные',
    'вашего врача',
    'шкала Ваш',
  ]) {
    expect(segmentReaderToolLinks(text).every((segment) => segment.kind === 'text')).toBe(true);
  }
  expect(isReaderLinkCaseAllowed('«Ваш»')).toBe(false);
  expect(segmentReaderToolLinks('шкала ВАШ').some((segment) => segment.kind !== 'text')).toBe(true);
});
it('requires uppercase for ambiguous short acronyms', () => {
  for (const acronym of ['ВАШ', 'ВОЗ', 'РОЭ', 'СОЭ', 'АД', 'ИМТ', 'ШКГ', 'ОАК', 'ОАМ']) {
    expect(isReaderLinkCaseAllowed(acronym)).toBe(true);
    expect(isReaderLinkCaseAllowed(acronym.toLowerCase())).toBe(false);
  }
});
