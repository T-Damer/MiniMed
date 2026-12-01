/**
 * Pure text-joining helper for voice dictation into notes: appends a recognised phrase without
 * ever stripping the user's existing spacing or newlines.
 */
export function appendDictatedText(current: string, spoken: string): string {
  const fragment = spoken.trim();
  if (!fragment) return current;
  if (!current) return fragment;
  return /\s$/u.test(current) ? `${current}${fragment}` : `${current} ${fragment}`;
}
