import {
  lastItemAboveLine,
  skippedByContentVisibility,
} from '@/features/library/document-reader-outline';

const SECTION_SELECTOR = '.document-overlay-section';
const TITLE_SELECTOR = '.document-overlay-section__title';

/**
 * Index of the deepest heading that has scrolled under the line (the bottom of the sticky path
 * line), or -1 while none has. Headings are in document order, so a parent comes before its
 * children; one the browser skips (`content-visibility`) reports a stale box and is ignored.
 */
export function pickStuckHeadingIndex(
  headings: readonly HTMLElement[],
  line: number,
  hint = -1,
): number {
  return lastItemAboveLine(headings, line, hint, true);
}

/**
 * True once a heading has scrolled completely past `line` (its bottom edge is at or above the
 * sticky bar's top edge). Used so the sticky path bar never appears over or above the first
 * heading before the reader has actually scrolled past it.
 */
export function hasHeadingPassedLine(heading: HTMLElement, line: number): boolean {
  const rect = heading.getBoundingClientRect();
  return typeof rect.bottom === 'number' ? rect.bottom <= line + 1 : rect.top < line;
}

function titleText(heading: Element | null): string {
  return (heading?.textContent ?? '').replace(/\s+/gu, ' ').trim();
}

/** The titles of a heading's section and of the sections that contain it, outermost first. */
export function sectionTitlePath(heading: HTMLElement): readonly string[] {
  const titles: string[] = [];
  let section = heading.closest<HTMLElement>(SECTION_SELECTOR);
  while (section) {
    const text = titleText(section.querySelector(`:scope > ${TITLE_SELECTOR}`));
    if (text) titles.unshift(text);
    section = section.parentElement?.closest<HTMLElement>(SECTION_SELECTOR) ?? null;
  }
  return titles;
}

export function sameTitlePath(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((title, index) => title === right[index]);
}

const NUMBER_LABEL = /^(?:\d+(?:\.\d+)*\.?|Приложение\s+[A-ZА-ЯЁ0-9]+\.?)(?=\s|$)/u;

/**
 * An outer section in the path line: the number or appendix letter of a numbered title («3.1»,
 * «Приложение Г1»), which says where it sits; any other title stays whole.
 */
export function sectionPathLabel(title: string): string {
  return title.match(NUMBER_LABEL)?.[0] ?? title;
}

/** Cached document-space heading boxes; searching them never forces a browser layout. */
export function pickCachedHeadingIndex(
  metrics: readonly { top: number; bottom: number }[],
  line: number,
  requireFirstPassed = true,
): number {
  let low = 0;
  let high = metrics.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if ((metrics[mid]?.top ?? Infinity) < line) low = mid + 1;
    else high = mid;
  }
  const index = low - 1;
  return requireFirstPassed && index === 0 && (metrics[0]?.bottom ?? Infinity) > line + 1
    ? -1
    : index;
}

export interface HeadingMetric {
  readonly heading: HTMLElement;
  readonly top: number;
  readonly bottom: number;
}

/** Read one small slice per frame; an entire long reader must not force layout in a single task. */
export function measureHeadingSlice(
  headings: readonly HTMLElement[],
  start: number,
  metrics: HeadingMetric[],
  scroll: number,
): number {
  const deadline = performance.now() + 4;
  let index = start;
  for (; index < headings.length && index < start + 32; index += 1) {
    const heading = headings[index];
    if (heading && !skippedByContentVisibility(heading)) {
      const rect = heading.getBoundingClientRect();
      metrics.push({ heading, top: rect.top + scroll, bottom: rect.bottom + scroll });
    }
    if (performance.now() >= deadline) return index + 1;
  }
  return index;
}
