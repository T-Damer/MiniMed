const AMBIGUOUS_ACRONYMS = new Set(['ВАШ', 'ВОЗ', 'РОЭ', 'СОЭ', 'АД', 'ИМТ', 'ШКГ', 'ОАК', 'ОАМ']);

export function readerAcronymCase(value: string): string | undefined {
  const uppercase = value.toUpperCase();
  return AMBIGUOUS_ACRONYMS.has(uppercase) ? uppercase : undefined;
}

export function isReaderLinkCaseAllowed(value: string): boolean {
  return (value.match(/[\p{L}]+/gu) ?? []).every((word) => {
    const required = readerAcronymCase(word);
    return required === undefined || word === required;
  });
}
