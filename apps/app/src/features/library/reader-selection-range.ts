/** Never interpret an endpoint outside the reading surface as its first or last character. */
export function readerSelectionRange(
  surface: Pick<Node, 'contains'>,
  selection: Pick<Selection, 'isCollapsed' | 'rangeCount' | 'getRangeAt'> | null,
): Range | null {
  if (!selection || selection.isCollapsed || selection.rangeCount !== 1) return null;
  const range = selection.getRangeAt(0);
  return surface.contains(range.startContainer) && surface.contains(range.endContainer)
    ? range
    : null;
}

export function hasActiveReaderSelection(): boolean {
  const selection = document.getSelection();
  return !!selection && !selection.isCollapsed && selection.rangeCount > 0;
}

/** Defer DOM enrichment until native selection handles have been released. */
export function whenReaderSelectionClears(apply: () => void): () => void {
  const cancel = () => document.removeEventListener('selectionchange', onChange);
  const onChange = () => {
    if (hasActiveReaderSelection()) return;
    cancel();
    apply();
  };
  if (hasActiveReaderSelection()) document.addEventListener('selectionchange', onChange);
  else apply();
  return cancel;
}
