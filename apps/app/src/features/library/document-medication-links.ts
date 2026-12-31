import type { MedicalDocumentSummary } from '@localmed/contracts';
import { isSameDocumentFamily } from '@localmed/core';
import { segmentTextWithExternalUrls } from '@/components/external-url-segments';
import { stripKnownHtmlMarkup } from '@/components/html-markup';
import { documentMarkdownTables } from '@/features/library/document-markdown-tables';
import {
  type DocumentTableBlock,
  documentRenderBlockSearchText,
} from '@/features/library/document-rich-block-data';
import { documentVersionLabel } from '@/features/library/document-version-label';
import {
  resolveWrapMarks,
  SOURCE_BLOCK_SEPARATOR,
  storedBlockCount,
} from '@/features/library/instruction-text-repair';
import { isReaderLinkCaseAllowed, readerAcronymCase } from '@/features/library/reader-link-case';
import {
  joinWrappedLines,
  punctuationContinuesProse,
  tightenProsePunctuation,
} from '@/features/library/reader-text-normalization';

export type DocumentInlineLinkKind = 'document' | 'medication' | 'recommendation';

export interface DocumentLinkPreview {
  readonly title: string;
  readonly definition: string | Pick<MedicalDocumentSummary, 'id' | 'versionId' | 'sourceChecksum'>;
  readonly source?: {
    readonly label: string;
    readonly documentId: string;
    readonly anchor?: string;
  };
}

export interface DocumentLinkPhrase {
  readonly phrase: string;
  readonly documentId: string;
  readonly kind: DocumentInlineLinkKind;
  readonly title?: string;
  readonly preview?: DocumentLinkPreview;
}

export interface DocumentLinkAlternative {
  readonly documentId: string;
  readonly title: string;
  readonly preview?: DocumentLinkPreview;
}

export type MedicationLinkPhrase = DocumentLinkPhrase;

export type DocumentTextBlock =
  | { readonly kind: 'table'; readonly text: string; readonly table: DocumentTableBlock }
  | { readonly kind: 'paragraph'; readonly text: string }
  | { readonly kind: 'bullet'; readonly text: string }
  /**
   * A cell of a table the source holds cell by cell, its rows and columns lost (the preparer marks
   * such blocks `table_candidate`; FIX-BATCH2): shown as cells, never glued into prose.
   */
  | { readonly kind: 'cell'; readonly text: string; readonly cells: readonly string[] }
  | { readonly kind: 'ordered'; readonly text: string; readonly ordinal: number }
  | { readonly kind: 'image'; readonly alt: string; readonly source: string };

export type LinkedTextSegment =
  | { readonly kind: 'text'; readonly value: string }
  | {
      readonly kind: 'link';
      readonly value: string;
      readonly documentId: string;
      readonly linkKind: DocumentInlineLinkKind;
      readonly preview?: DocumentLinkPreview;
      readonly alternatives?: readonly DocumentLinkAlternative[];
    };

function linkKindForSourceType(
  sourceType: MedicalDocumentSummary['sourceType'],
): DocumentInlineLinkKind {
  switch (sourceType) {
    case 'official_registry_summary':
      return 'medication';
    case 'clinical_recommendation_summary':
      return 'recommendation';
    case 'regulatory_act':
    case 'medical_reference':
    case 'rls_mkb_reference':
      return 'document';
    default:
      return 'document';
  }
}

function sourceSpanLeft(sourceSpans: unknown, index: number): number | undefined {
  if (!Array.isArray(sourceSpans)) return undefined;
  const span = sourceSpans[index];
  if (!span || typeof span !== 'object') return undefined;
  const bbox = (span as { readonly bbox?: unknown }).bbox;
  if (!Array.isArray(bbox) || typeof bbox[0] !== 'number') return undefined;
  return bbox[0];
}

function sourceSpanKind(sourceSpans: unknown, index: number): string | undefined {
  if (!Array.isArray(sourceSpans)) return undefined;
  const span = sourceSpans[index];
  if (!span || typeof span !== 'object') return undefined;
  const kind = (span as { readonly kind?: unknown }).kind;
  return typeof kind === 'string' ? kind : undefined;
}

/** A full-height extraction block without column separators is prose, not a recoverable grid. */
function isFlattenedPageCandidate(sourceSpans: unknown, index: number, text: string): boolean {
  if (!Array.isArray(sourceSpans) || text.length < 500 || text.includes('|')) return false;
  const span: unknown = sourceSpans[index];
  if (!span || typeof span !== 'object' || !('bbox' in span)) return false;
  const bbox = span.bbox;
  return (
    Array.isArray(bbox) &&
    typeof bbox[1] === 'number' &&
    typeof bbox[3] === 'number' &&
    bbox[3] - bbox[1] >= 200
  );
}

function implicitListStarts(lines: readonly { readonly text: string }[]): ReadonlySet<number> {
  const starts = new Set<number>();
  for (let index = 1; index < lines.length; index += 1) {
    if (!/[：:]$/u.test(lines[index - 1]?.text ?? '')) continue;
    let end = index;
    while (
      end < lines.length &&
      /^[\p{Ll}]/u.test(lines[end]?.text ?? '') &&
      /[.;]$/u.test(lines[end]?.text ?? '')
    ) {
      end += 1;
    }
    if (end - index >= 2 && /\.$/u.test(lines[end - 1]?.text ?? '')) {
      for (let item = index; item < end; item += 1) starts.add(item);
    }
  }
  return starts;
}

function normalizePhrase(value: string): string {
  return value.toLowerCase().replaceAll('ё', 'е').trim();
}

/**
 * The cells of a table row written in running text (FMT-AUDIT): «| a | b |» (a long Markdown table
 * whose continuation chunk lost its header and separator rows; a row the chunking cut keeps only
 * one of its outer pipes) or «a | b» (a two-column glossary row). Undefined for a separator row or
 * text that is not a row.
 */
interface PipeRow {
  readonly cells: readonly string[];
  /** Which outer pipes the row has: a row cut at its start lost its first cells. */
  readonly opens: boolean;
  readonly closes: boolean;
}

function pipeRowCells(text: string): PipeRow | undefined {
  if (!text.includes('|')) return undefined;
  if (/^\|?(?:\s*:?-{3,}:?\s*\|)+\s*:?-*:?\s*$/u.test(text)) return undefined;
  const opens = text.startsWith('|');
  const closes = text.endsWith('|') && text.length > 1;
  if (opens || closes) {
    const inner = text.slice(opens ? 1 : 0, closes ? -1 : undefined);
    if (inner.trim() === '') return undefined;
    return { cells: inner.split('|').map((cell) => cell.trim()), opens, closes };
  }
  const cells = text.split(/\s+\|\s+/u).map((cell) => cell.trim());
  return cells.length >= 2 && cells.every((cell) => cell.length > 0 && !cell.includes('|'))
    ? { cells, opens: false, closes: false }
    : undefined;
}

const isFramed = (row: PipeRow) => row.opens || row.closes;

/** Rows of one width: a row cut at its start keeps its last cells under the last columns. */
function pipeRowsGrid(rows: readonly PipeRow[]): readonly (readonly string[])[] {
  const width = Math.max(...rows.map((row) => row.cells.length));
  return rows.map((row) => {
    const missing = Array.from({ length: width - row.cells.length }, () => '');
    return row.opens || !row.closes ? [...row.cells, ...missing] : [...missing, ...row.cells];
  });
}

function pipeRowsTable(rows: readonly (readonly string[])[]): DocumentTableBlock {
  return {
    kind: 'table',
    caption: '',
    rows: rows.map((cells) => ({
      cells: cells.map((text) => ({
        text,
        header: false,
        rowSpan: 1,
        colSpan: 1,
        images: [],
      })),
    })),
  };
}

/** A whole-line Markdown italic («*Источник: …*») or quote («> Примечание»): its marks go. */
function withoutLineMarks(text: string): string {
  const italic = /^\*([^*\s](?:[^*]*[^*\s])?)\*$/u.exec(text);
  if (italic?.[1]) return italic[1];
  const underscored = /^_([^_\s](?:[^_]*[^_\s])?)_$/u.exec(text);
  if (underscored?.[1]) return underscored[1];
  return text.replace(/^>\s+/u, '');
}

/**
 * A list the source ran into one line: «…что: - у Вас аллергия; - у Вас нарушена функция почек».
 * Two or more dash items after «;» or «:» become lines of their own (FMT-AUDIT).
 */
function splitInlineDashList(text: string): string {
  const pattern = /([;:])\s+[-–—−]\s+(?=\S)/gu;
  if ((text.match(pattern)?.length ?? 0) < 2) return text;
  return text.replace(pattern, '$1\n– ');
}

export function parseDocumentText(
  value: string,
  sourceSpans?: unknown,
): readonly DocumentTextBlock[] {
  const blocks: DocumentTextBlock[] = [];
  const tables = documentMarkdownTables(value);
  if (tables.length > 0) {
    let cursor = 0;
    const prose = (start: number, end: number): readonly DocumentTextBlock[] =>
      parseDocumentText(
        value.slice(start, end),
        Array.isArray(sourceSpans)
          ? sourceSpans.slice(storedBlockCount(value.slice(0, start)) - 1)
          : sourceSpans,
      );
    for (const item of tables) {
      blocks.push(...prose(cursor, item.start));
      blocks.push({
        kind: 'table',
        text: documentRenderBlockSearchText(item.table),
        table: item.table,
      });
      cursor = item.end;
    }
    blocks.push(...prose(cursor, value.length));
    return blocks;
  }
  // A block the instruction repair made of several stored blocks counts for all of them, so the
  // PDF geometry of the blocks after it still lines up.
  let nextSourceIndex = 0;
  const lines = stripKnownHtmlMarkup(value)
    .split(SOURCE_BLOCK_SEPARATOR)
    .flatMap((block) => {
      const sourceIndex = nextSourceIndex;
      nextSourceIndex += storedBlockCount(block);
      const flattenedPage = isFlattenedPageCandidate(sourceSpans, sourceIndex, block);
      return splitInlineDashList(
        resolveWrapMarks(block)
          .trim()
          .replace(/\s*([•▪◦●○])\s*/gu, '\n$1 '),
      )
        .split('\n')
        .map((text) => ({ sourceIndex, flattenedPage, text: withoutLineMarks(text.trim()) }));
    });
  const implicitList = implicitListStarts(lines);
  let activeListIndent: number | undefined;
  let previousSourceIndex: number | undefined;

  let skipUntil = 0;
  let inFence = false;
  for (const [lineIndex, line] of lines.entries()) {
    if (lineIndex < skipUntil || !line.text) continue;
    if (line.text.startsWith('```')) inFence = !inFence;
    // Rows of a table written as text («| a | b |» or «a | b» lines) are a table.
    const row = inFence ? undefined : pipeRowCells(line.text);
    if (row && sourceSpanKind(sourceSpans, line.sourceIndex) !== 'table_candidate') {
      const rows = [row];
      let end = lineIndex + 1;
      for (; end < lines.length; end += 1) {
        const text = lines[end]?.text ?? '';
        if (!text) continue;
        const next = pipeRowCells(text);
        // Framed rows join whatever their width (merged cells); bare «a | b» rows need equal ones.
        if (!next || isFramed(next) !== isFramed(row)) break;
        if (!isFramed(row) && next.cells.length !== row.cells.length) break;
        rows.push(next);
      }
      if (rows.length >= 2 || (row.opens && row.closes && row.cells.length >= 2)) {
        const table = pipeRowsTable(pipeRowsGrid(rows));
        blocks.push({ kind: 'table', text: documentRenderBlockSearchText(table), table });
        skipUntil = end;
        activeListIndent = undefined;
        previousSourceIndex = lines[end - 1]?.sourceIndex;
        continue;
      }
      // A lone one-cell row («| Общее количество баллов |») is a line of text.
      if (row.opens && row.closes && row.cells.length === 1 && row.cells[0]) {
        blocks.push({ kind: 'paragraph', text: row.cells[0] });
        activeListIndent = undefined;
        previousSourceIndex = line.sourceIndex;
        continue;
      }
    }
    const image = /^!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)$/u.exec(line.text);
    if (image?.[2]) {
      blocks.push({ kind: 'image', alt: image[1]?.trim() ?? '', source: image[2] });
      activeListIndent = undefined;
      previousSourceIndex = line.sourceIndex;
      continue;
    }
    const imageSource = /^\[Источник изображения\]\((https?:\/\/[^\s)]+)\)$/u.exec(line.text);
    const previousImage = blocks.at(-1);
    if (
      imageSource?.[1] &&
      previousImage?.kind === 'image' &&
      previousImage.source === imageSource[1]
    ) {
      previousSourceIndex = line.sourceIndex;
      continue;
    }
    if (
      sourceSpanKind(sourceSpans, line.sourceIndex) === 'table_candidate' &&
      !line.flattenedPage
    ) {
      // A scanned row keeps its cells apart with « | »; a text-layer cell is a line of its own.
      const cells = line.text.split(/(?<=\s)\|(?=\s)|\s*\|\|\s*/u).map((cell) => cell.trim());
      blocks.push({ kind: 'cell', text: line.text, cells });
      activeListIndent = undefined;
      previousSourceIndex = line.sourceIndex;
      continue;
    }
    const prose = !inFence && !line.text.startsWith('```');
    const text = prose ? tightenProsePunctuation(line.text) : line.text;
    const bullet = /^[•▪◦●○·*+\-–—−]\s+(.+)$/u.exec(text);
    if (bullet?.[1]) {
      blocks.push({ kind: 'bullet', text: bullet[1] });
      activeListIndent = sourceSpanLeft(sourceSpans, line.sourceIndex);
      previousSourceIndex = line.sourceIndex;
      continue;
    }
    const ordered = /^(\d+)[.)]\s+(.+)$/u.exec(text);
    if (ordered?.[1] && ordered[2]) {
      blocks.push({
        kind: 'ordered',
        ordinal: Number(ordered[1]),
        text: ordered[2],
      });
      activeListIndent = sourceSpanLeft(sourceSpans, line.sourceIndex);
      previousSourceIndex = line.sourceIndex;
      continue;
    }
    if (implicitList.has(lineIndex)) {
      blocks.push({ kind: 'bullet', text });
      activeListIndent = sourceSpanLeft(sourceSpans, line.sourceIndex);
      previousSourceIndex = line.sourceIndex;
      continue;
    }
    const previous = blocks.at(-1);
    const currentLeft = sourceSpanLeft(sourceSpans, line.sourceIndex);
    // Without PDF geometry a paragraph of its own (a new stored block) continues the item above
    // only when it starts in lower case: «Уровень убедительности…», «Комментарии:» and the text
    // after a list are paragraphs of their own, never the tail of the last item (FMT-AUDIT).
    const continuesList =
      (previous?.kind === 'bullet' || previous?.kind === 'ordered') &&
      (activeListIndent === undefined ||
        currentLeft === undefined ||
        currentLeft > activeListIndent + 4) &&
      (currentLeft !== undefined ||
        line.sourceIndex === previousSourceIndex ||
        /^[a-zа-яёα-ω]/u.test(line.text));
    if (
      prose &&
      (previous?.kind === 'paragraph' ||
        previous?.kind === 'bullet' ||
        previous?.kind === 'ordered') &&
      !/^#{1,6}\s/u.test(text) &&
      punctuationContinuesProse(previous.text, text)
    ) {
      blocks[blocks.length - 1] = { ...previous, text: previous.text + text };
    } else if (continuesList) {
      blocks[blocks.length - 1] = { ...previous, text: joinWrappedLines(previous.text, text) };
    } else if (
      previous?.kind === 'paragraph' &&
      !/[.!?;:]$/u.test(previous.text) &&
      // A short line before a capitalised one is a sub-heading («Дети», «Пациентки с нарушением
      // функции почек»), not a wrapped line: a PDF wraps near the full line width.
      !(previous.text.length < 70 && /^[A-ZА-ЯЁ]/u.test(line.text)) &&
      currentLeft !== undefined &&
      previousSourceIndex !== undefined &&
      Math.abs(currentLeft - (sourceSpanLeft(sourceSpans, previousSourceIndex) ?? currentLeft)) < 4
    ) {
      blocks[blocks.length - 1] = { ...previous, text: joinWrappedLines(previous.text, text) };
    } else {
      blocks.push({ kind: 'paragraph', text });
      activeListIndent = undefined;
    }
    previousSourceIndex = line.sourceIndex;
  }
  return blocks;
}

export interface DocumentLinkMatcher {
  segment(text: string): readonly LinkedTextSegment[];
  /**
   * A view of this matcher that never links to the documents `excluded` accepts (a reader does not
   * link its own document's names inside itself). It shares the index, so it costs nothing to make.
   */
  excluding(excluded: (documentId: string) => boolean): DocumentLinkMatcher;
}

const WORD_CHAR = /[\p{L}\p{M}\p{N}_]/u;

/** The scan asks this of every character of every paragraph: ASCII and Cyrillic skip the regexp. */
function isBoundaryChar(ch: string | undefined): boolean {
  if (ch === undefined) return true;
  const code = ch.charCodeAt(0);
  if (ch.length === 1) {
    if (code < 0x80) {
      return !(
        (code >= 0x61 && code <= 0x7a) ||
        (code >= 0x41 && code <= 0x5a) ||
        (code >= 0x30 && code <= 0x39) ||
        code === 0x5f
      );
    }
    if ((code >= 0x410 && code <= 0x44f) || code === 0x401 || code === 0x451) return false;
  }
  return !WORD_CHAR.test(ch);
}

function foldChar(ch: string): string {
  if (ch.length === 1) {
    const code = ch.charCodeAt(0);
    if (code < 0x80) return code >= 0x41 && code <= 0x5a ? String.fromCharCode(code + 0x20) : ch;
    if (code >= 0x430 && code <= 0x44f) return ch;
    if (code >= 0x410 && code <= 0x42f) return String.fromCharCode(code + 0x20);
    if (code === 0x401 || code === 0x451) return 'е';
  }
  const lower = ch.toLowerCase();
  return lower === 'ё' ? 'е' : lower;
}

function foldPhrase(value: string): string {
  return normalizePhrase(value).replace(/\s+/gu, ' ');
}

const PREFIX_LENGTH = 3;

function foldedPrefixAt(text: string, start: number): string | null {
  if (start + PREFIX_LENGTH > text.length) return null;
  let prefix = '';
  for (let offset = 0; offset < PREFIX_LENGTH; offset += 1) {
    const ch = text[start + offset];
    if (ch === undefined) return null;
    prefix += foldChar(ch);
  }
  return prefix;
}

interface IndexedDocumentLink {
  readonly documentId: string;
  readonly linkKind: DocumentInlineLinkKind;
  readonly folded: string;
  readonly preview?: DocumentLinkPreview;
  readonly title: string;
  readonly exactCase?: string;
}

function matchFoldedPhraseAt(text: string, start: number, folded: string): number {
  let textIndex = start;
  let phraseIndex = 0;
  while (phraseIndex < folded.length) {
    const phraseChar = folded[phraseIndex];
    if (phraseChar === ' ') {
      const current = text[textIndex];
      if (current === undefined || !/\s/u.test(current)) return -1;
      while (textIndex < text.length && /\s/u.test(text[textIndex] ?? '')) {
        textIndex += 1;
      }
      phraseIndex += 1;
      continue;
    }
    const textChar = text[textIndex];
    if (textChar === undefined || foldChar(textChar) !== phraseChar) return -1;
    textIndex += 1;
    phraseIndex += 1;
  }
  if (!isBoundaryChar(text[textIndex])) return -1;
  return textIndex;
}

function linkBuckets(links: readonly DocumentLinkPhrase[]) {
  const buckets = new Map<string, IndexedDocumentLink[]>();
  for (const link of links) {
    const folded = foldPhrase(link.phrase);
    if (folded.length < PREFIX_LENGTH) continue;
    const prefix = folded.slice(0, PREFIX_LENGTH);
    const bucket = buckets.get(prefix) ?? [];
    const exactCase =
      readerAcronymCase(link.phrase) ??
      (/^[\p{Lu}]{3}$/u.test(link.phrase) ? link.phrase : undefined);
    bucket.push({
      documentId: link.documentId,
      linkKind: link.kind,
      folded,
      title: link.title ?? link.preview?.title ?? link.phrase,
      ...(exactCase ? { exactCase } : {}),
      ...(link.preview ? { preview: link.preview } : {}),
    });
    buckets.set(prefix, bucket);
  }
  for (const bucket of buckets.values()) {
    bucket.sort((left, right) => right.folded.length - left.folded.length);
  }
  return buckets;
}

export function createDocumentLinkMatcher(
  links: readonly DocumentLinkPhrase[],
): DocumentLinkMatcher {
  return matcherOverBuckets(linkBuckets(links));
}

function matcherOverBuckets(
  buckets: Pick<ReadonlyMap<string, readonly IndexedDocumentLink[]>, 'get' | 'size'>,
): DocumentLinkMatcher {
  const matcherFor = (
    excluded: ((documentId: string) => boolean) | undefined,
  ): DocumentLinkMatcher => ({
    excluding(next: (documentId: string) => boolean): DocumentLinkMatcher {
      return matcherFor(excluded ? (id) => excluded(id) || next(id) : next);
    },
    segment(text: string): readonly LinkedTextSegment[] {
      if (!text || buckets.size === 0) return [{ kind: 'text', value: text }];
      const segments: LinkedTextSegment[] = [];
      let offset = 0;
      const externalLinks = text.includes('[')
        ? segmentTextWithExternalUrls(text).flatMap((segment) => {
            const start = offset;
            offset += segment.value.length;
            return segment.kind === 'url' && segment.label ? [{ start, end: offset }] : [];
          })
        : [];
      let externalIndex = 0;
      let cursor = 0;
      let index = 0;
      while (index < text.length) {
        const external = externalLinks[externalIndex];
        if (external && index >= external.start) {
          index = external.end;
          externalIndex += 1;
          continue;
        }
        if (index > 0 && !isBoundaryChar(text[index - 1])) {
          index += 1;
          continue;
        }
        const prefix = foldedPrefixAt(text, index);
        const candidates = prefix ? buckets.get(prefix) : undefined;
        let best: { readonly end: number; readonly link: IndexedDocumentLink } | null = null;
        if (candidates) {
          for (const link of candidates) {
            if (excluded?.(link.documentId)) continue;
            const end = matchFoldedPhraseAt(text, index, link.folded);
            if (end < 0) continue;
            const written = text.slice(index, end);
            if ((link.exactCase && written !== link.exactCase) || !isReaderLinkCaseAllowed(written))
              continue;
            best = { end, link };
            break;
          }
        }
        if (best) {
          const folded = best.link.folded;
          const meanings = new Map<string, IndexedDocumentLink>();
          for (const link of candidates ?? []) {
            if (
              link.folded !== folded ||
              excluded?.(link.documentId) ||
              (link.exactCase && text.slice(index, best.end) !== link.exactCase)
            )
              continue;
            const key =
              link.linkKind === 'medication'
                ? link.documentId
                : `${link.linkKind}\u0000${foldPhrase(link.title)}`;
            const kept = meanings.get(key);
            if (!kept || (!kept.preview && link.preview)) meanings.set(key, link);
          }
          const selected = [...meanings.values()];
          const primary =
            selected.find((link) => link.documentId === best.link.documentId) ??
            selected[0] ??
            best.link;
          const alternatives: DocumentLinkAlternative[] = selected
            .map((link) => ({
              documentId: link.documentId,
              title: link.title,
              ...(link.preview ? { preview: link.preview } : {}),
            }))
            .toSorted(
              (left, right) =>
                left.title.localeCompare(right.title, 'ru') ||
                left.documentId.localeCompare(right.documentId),
            );
          if (index > cursor) {
            segments.push({ kind: 'text', value: text.slice(cursor, index) });
          }
          segments.push({
            kind: 'link',
            value: text.slice(index, best.end),
            documentId: primary.documentId,
            linkKind: primary.linkKind,
            ...(primary.preview ? { preview: primary.preview } : {}),
            ...(alternatives.length > 1 ? { alternatives } : {}),
          });
          cursor = best.end;
          index = best.end;
          continue;
        }
        index += 1;
      }
      if (cursor < text.length) {
        segments.push({ kind: 'text', value: text.slice(cursor) });
      }
      return segments.length > 0 ? segments : [{ kind: 'text', value: text }];
    },
  });

  return matcherFor(undefined);
}

const matchersByDocuments = new WeakMap<readonly MedicalDocumentSummary[], DocumentLinkMatcher>();

/**
 * The link matcher of a document list, built once per list. Turning ~20 000 catalog entries into
 * phrases and an index cost ~230 ms of the first render of every document that was opened (the
 * list is the core's cached listing, the same array every time); the document's own family is
 * left out per reader through `excluding`, not by rebuilding the index.
 */
/** Milliseconds of work done before `prepareDocumentLinkMatcher` hands the thread back. */
const PREPARE_SLICE_MS = 8;

function yieldToMainThread(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

/**
 * Builds the matcher of a document list in the background, in slices of a few milliseconds, so the
 * first document opened from the list finds it ready instead of spending ~230 ms of its first render
 * on it (~900 ms with the CPU throttled four times). Stops when `documentLinkMatcherFor` built it
 * first (a reader opened before the slices finished); a list is built once.
 */
export function prepareDocumentLinkMatcher(
  documents: readonly MedicalDocumentSummary[],
  yieldNow: () => Promise<void> = yieldToMainThread,
): Promise<void> {
  if (matchersByDocuments.has(documents)) return Promise.resolve();
  // A second caller (the search screen next to the home) waits for the build already running.
  let running = preparing.get(documents);
  if (!running) {
    running = buildDocumentLinkMatcherInSlices(documents, yieldNow).finally(() => {
      preparing.delete(documents);
    });
    preparing.set(documents, running);
  }
  return running;
}

// Most searches use a handful of prefixes. Keep only references to candidates and resolve
// meanings, previews and source anchors for prefixes actually encountered in the text.
const MAX_CACHED_PREFIXES = 256;
function linkDirectory() {
  const byId = new Map<string, MedicalDocumentSummary>();
  const byPrefix = new Map<string, MedicalDocumentSummary[]>();
  const cache = new Map<string, readonly IndexedDocumentLink[]>();
  return {
    add(document: MedicalDocumentSummary) {
      byId.set(document.id, document);
      if (!LINKABLE_SOURCE_TYPES.has(document.sourceType)) return;
      for (const phrase of documentPhraseCandidates(document)) {
        const prefix = foldPhrase(phrase).slice(0, PREFIX_LENGTH);
        if (prefix.length !== PREFIX_LENGTH) continue;
        const bucket = byPrefix.get(prefix);
        if (!bucket) byPrefix.set(prefix, [document]);
        else if (bucket.at(-1) !== document) bucket.push(document);
      }
    },
    finish() {
      return matcherOverBuckets({
        size: byPrefix.size,
        get(prefix) {
          const documents = byPrefix.get(prefix);
          if (!documents) return undefined;
          const ready = cache.get(prefix);
          if (ready) return ready;
          const collector = createLinkPhraseCollector(byId, undefined, prefix);
          for (const document of documents) collector.add(document);
          const links = linkBuckets(collector.finish()).get(prefix) ?? [];
          if (cache.size >= MAX_CACHED_PREFIXES) {
            const oldest = cache.keys().next();
            if (!oldest.done) cache.delete(oldest.value);
          }
          cache.set(prefix, links);
          return links;
        },
      });
    },
  };
}

async function buildDocumentLinkMatcherInSlices(
  documents: readonly MedicalDocumentSummary[],
  yieldNow: () => Promise<void>,
): Promise<void> {
  const directory = linkDirectory();
  for (let next = 0; next < documents.length; ) {
    const sliceEnd = performance.now() + PREPARE_SLICE_MS;
    const limit = Math.min(next + 768, documents.length);
    while (next < limit && performance.now() < sliceEnd) {
      const document = documents[next++];
      if (document) directory.add(document);
    }
    await yieldNow();
    if (matchersByDocuments.has(documents)) return;
  }
  matchersByDocuments.set(documents, directory.finish());
}

const preparing = new WeakMap<readonly MedicalDocumentSummary[], Promise<void>>();

/** Whether the matcher of this list is built: a reader that finds it missing shows its text first. */
export function isDocumentLinkMatcherReady(documents: readonly MedicalDocumentSummary[]): boolean {
  return matchersByDocuments.has(documents);
}

export function documentLinkMatcherFor(
  documents: readonly MedicalDocumentSummary[],
  currentDocumentId?: string,
): DocumentLinkMatcher {
  let matcher = matchersByDocuments.get(documents);
  if (!matcher) {
    const directory = linkDirectory();
    for (const document of documents) directory.add(document);
    matcher = directory.finish();
    matchersByDocuments.set(documents, matcher);
  }
  if (!currentDocumentId) return matcher;
  // The matcher asks about the same few thousand candidate ids in every paragraph: one answer each.
  const sameFamily = new Map<string, boolean>();
  return matcher.excluding((documentId) => {
    let same = sameFamily.get(documentId);
    if (same === undefined) {
      same = isSameDocumentFamily(documentId, currentDocumentId);
      sameFamily.set(documentId, same);
    }
    return same;
  });
}

export function buildMedicationLinkPhrases(
  documents: readonly MedicalDocumentSummary[],
): readonly MedicationLinkPhrase[] {
  const candidatesByPhrase = new Map<string, Map<string, MedicationLinkPhrase>>();
  const documentsById = new Map(documents.map((document) => [document.id, document]));

  for (const document of documents) {
    if (document.sourceType !== 'official_registry_summary') continue;
    const candidates = [
      document.title.split('—')[0]?.trim() ?? '',
      document.shortTitle?.trim() ?? '',
    ].filter((value) => value.length >= 4);

    for (const phrase of candidates) {
      const key = foldPhrase(phrase);
      if (!key) continue;
      const candidates = candidatesByPhrase.get(key) ?? new Map();
      if (!candidates.has(document.id)) {
        candidates.set(document.id, { phrase, documentId: document.id, kind: 'medication' });
      }
      candidatesByPhrase.set(key, candidates);
    }
  }

  return [...candidatesByPhrase.values()]
    .flatMap((candidates) =>
      [...candidates.values()].map((candidate) =>
        candidates.size > 1
          ? {
              ...candidate,
              title: documentsById.get(candidate.documentId)?.title ?? candidate.phrase,
            }
          : candidate,
      ),
    )
    .toSorted(
      (left, right) =>
        right.phrase.length - left.phrase.length || left.documentId.localeCompare(right.documentId),
    );
}

function stripUnbalancedEdgePunctuation(value: string): string {
  let cleaned = value.trim();
  // Strip any trailing parenthetical qualifier (even nested) and stray unmatched edge brackets.
  cleaned = cleaned.replace(/\s*\([^()]*\)\s*$/u, '').trim();
  cleaned = cleaned
    .replace(/^[,;:!?…)\]]+/u, '')
    .replace(/[,;:!?…([]+$/u, '')
    .trim();
  if (cleaned.endsWith(')') && !cleaned.includes('(')) {
    cleaned = cleaned.replace(/\)+$/u, '').trim();
  }
  if (cleaned.startsWith('(') && !cleaned.includes(')')) {
    cleaned = cleaned.replace(/^\(+/u, '').trim();
  }
  return cleaned;
}

function documentPhraseCandidates(document: MedicalDocumentSummary): readonly string[] {
  const title = stripUnbalancedEdgePunctuation(
    document.title.replace(/^клинические рекомендации\s*[—:.-]\s*/iu, ''),
  );
  // Search expansions can name a symptom or a broader condition, not the target itself.
  // Only editorial navigation aliases are evidence for an inline document link.
  const value = document.metadata?.['navigationAliases'];
  const metadataPhrases = Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
  return [
    stripUnbalancedEdgePunctuation(document.shortTitle ?? ''),
    stripUnbalancedEdgePunctuation(title.split('—')[0] ?? ''),
    ...metadataPhrases.map(stripUnbalancedEdgePunctuation),
  ]
    .map((item) => item.trim())
    .filter((item) => item.length >= PREFIX_LENGTH);
}

function documentLinkPreview(
  document: MedicalDocumentSummary,
  documents: ReadonlyMap<string, MedicalDocumentSummary>,
): DocumentLinkPreview | undefined {
  const compact = document.metadata?.['definitionLink'];
  const value = document.metadata?.['canonicalDefinition'] ?? compact;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const text = (value as Record<string, unknown>)['text'];
  const definition =
    value === compact
      ? {
          id: document.id,
          versionId: document.versionId,
          ...(document.sourceChecksum ? { sourceChecksum: document.sourceChecksum } : {}),
        }
      : typeof text === 'string'
        ? text.trim()
        : undefined;
  if (!definition) return undefined;
  const source = value as Record<string, unknown>;
  const sourceId = source['sourceDocumentId'];
  const anchor = source['sourceAnchor'];
  const section = source['sourceSectionTitle'];
  return {
    title: document.title,
    definition,
    ...(typeof sourceId === 'string' && typeof anchor === 'string'
      ? {
          source: {
            label: [
              document.title,
              documentVersionLabel(document.versionLabel),
              typeof section === 'string' ? section : null,
            ]
              .filter(Boolean)
              .join(' · '),
            documentId: documents.has(sourceId) ? sourceId : document.id,
            anchor,
          },
        }
      : {}),
  };
}

const LINKABLE_SOURCE_TYPES: ReadonlySet<string> = new Set([
  'official_registry_summary',
  'clinical_recommendation_summary',
  'regulatory_act',
  'medical_reference',
  'rls_mkb_reference',
  'core_catalog_pointer',
]);

/** Collects the link phrases of a document list, a few documents at a time or all at once. */
function createLinkPhraseCollector(
  documentsById: ReadonlyMap<string, MedicalDocumentSummary>,
  currentDocumentId?: string,
  prefix?: string,
): {
  readonly add: (document: MedicalDocumentSummary) => void;
  readonly finish: () => readonly DocumentLinkPhrase[];
} {
  const candidatesByPhrase = new Map<string, Map<string, DocumentLinkPhrase>>();
  return {
    add(document) {
      const pointerTarget = document.metadata?.['targetDocumentId'];
      const installedTarget =
        document.sourceType === 'core_catalog_pointer' && typeof pointerTarget === 'string'
          ? documentsById.get(pointerTarget)
          : undefined;
      const target = installedTarget ?? document;
      if (
        (currentDocumentId && isSameDocumentFamily(target.id, currentDocumentId)) ||
        !LINKABLE_SOURCE_TYPES.has(document.sourceType)
      ) {
        return;
      }
      const preview =
        documentLinkPreview(document, documentsById) ?? documentLinkPreview(target, documentsById);
      for (const phrase of documentPhraseCandidates(document)) {
        const key = foldPhrase(phrase);
        if (!key || (prefix && !key.startsWith(prefix))) continue;
        const candidates = candidatesByPhrase.get(key) ?? new Map();
        const existing = candidates.get(target.id);
        if (!existing || (!existing.preview && preview)) {
          candidates.set(target.id, {
            phrase,
            documentId: target.id,
            kind:
              document.metadata?.['catalogFamily'] === 'medication'
                ? 'medication'
                : linkKindForSourceType(target.sourceType),
            ...(preview ? { preview } : {}),
          });
        }
        candidatesByPhrase.set(key, candidates);
      }
    },
    finish() {
      return [...candidatesByPhrase.values()]
        .flatMap((candidates) =>
          [...candidates.values()].map((candidate) =>
            candidates.size > 1
              ? {
                  ...candidate,
                  title: documentsById.get(candidate.documentId)?.title ?? candidate.phrase,
                }
              : candidate,
          ),
        )
        .toSorted(
          (left, right) =>
            right.phrase.length - left.phrase.length ||
            left.documentId.localeCompare(right.documentId),
        );
    },
  };
}

export function buildDocumentLinkPhrases(
  documents: readonly MedicalDocumentSummary[],
  currentDocumentId?: string,
): readonly DocumentLinkPhrase[] {
  const collector = createLinkPhraseCollector(
    new Map(documents.map((doc) => [doc.id, doc])),
    currentDocumentId,
  );
  for (const document of documents) collector.add(document);
  return collector.finish();
}

export function segmentTextWithMedicationLinks(
  text: string,
  links: readonly DocumentLinkPhrase[],
): readonly LinkedTextSegment[] {
  return createDocumentLinkMatcher(links).segment(text);
}
