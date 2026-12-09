import type { KrSchemeSection, MedicalChunk, MedicalSection } from '@localmed/contracts';

export type KrSchemeDocumentSection = Pick<MedicalSection, 'anchor' | 'title'> & {
  readonly chunks?: readonly Pick<MedicalChunk, 'originalText'>[];
};

const SECTION_REF_RE =
  /(?:изложен[а-яё]*|приведен[а-яё]*|представлен[а-яё]*|описан[а-яё]*|указан[а-яё]*|см\.?)\s+(?:в\s+)?раздел[еа]\s+(\d+(?:\.\d+)*)/iu;
const LEADING_SECTION_NUMBER_RE = /^(\d+(?:\.\d+)*)\.?\s*/u;
const CRITERIA_MARKER_RE = /критери[йяеию]\w*\s+установления\s+диагноза/iu;
const MAX_INLINE_PARAGRAPHS = 8;
const MAX_INLINE_CHARS = 1800;

export function normalizeKrSchemeText(value: string): string {
  return value
    .toLocaleLowerCase('ru')
    .replaceAll('ё', 'е')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function sectionNumberPrefix(title: string): string | null {
  const match = LEADING_SECTION_NUMBER_RE.exec(title.trim());
  return match?.[1] ?? null;
}

function stripSectionNumber(title: string): string {
  return normalizeKrSchemeText(title.trim().replace(LEADING_SECTION_NUMBER_RE, ''));
}

/**
 * Matches a briefing `sourceTitle` (often shortened, e.g. `"2. Диагностика"`) or a bare section
 * number (e.g. `"1.6"`) against the live document's `MedicalSection` list (where titles often keep
 * the full official Minzdrav heading, e.g. `"2. Диагностика заболевания или состояния..."`).
 */
export function findKrSchemeSection(
  sections: readonly KrSchemeDocumentSection[],
  sourceTitle: string,
): KrSchemeDocumentSection | undefined {
  const raw = sourceTitle.trim();
  if (!raw) return undefined;
  const target = normalizeKrSchemeText(raw);
  if (!target) return undefined;

  const exact = sections.find((section) => normalizeKrSchemeText(section.title) === target);
  if (exact) return exact;

  const prefix = sections.find((section) => {
    const candidate = normalizeKrSchemeText(section.title);
    return candidate.startsWith(`${target} `) || target.startsWith(`${candidate} `);
  });
  if (prefix) return prefix;

  const targetNum = sectionNumberPrefix(raw);
  if (targetNum) {
    const byNumber = sections.find((section) => sectionNumberPrefix(section.title) === targetNum);
    if (byNumber) return byNumber;
  }

  const targetBody = stripSectionNumber(raw);
  if (targetBody.length >= 4) {
    const byBody = sections.find((section) => {
      const candidateBody = stripSectionNumber(section.title);
      return (
        candidateBody === targetBody ||
        candidateBody.startsWith(`${targetBody} `) ||
        targetBody.startsWith(`${candidateBody} `)
      );
    });
    if (byBody) return byBody;

    // Fallback: match by significant token overlap when headings are shortened/reworded.
    const targetWords = targetBody.split(' ').filter((word) => word.length >= 4);
    if (targetWords.length > 0) {
      let best: KrSchemeDocumentSection | undefined;
      let bestScore = 0;
      for (const section of sections) {
        const candidateBody = stripSectionNumber(section.title);
        const candidateWords = new Set(candidateBody.split(' ').filter((w) => w.length >= 4));
        let overlap = 0;
        for (const word of targetWords) {
          if (candidateWords.has(word)) overlap += 1;
        }
        const ratio = overlap / targetWords.length;
        if (overlap > 0 && ratio >= 0.6 && ratio > bestScore) {
          bestScore = ratio;
          best = section;
        }
      }
      if (best) return best;
    }
  }

  return undefined;
}

const LEADING_LIST_ORDINAL_RE = /^\s*(\d{1,3})\s*[.)]\s+/u;

/**
 * Ensures numbered scheme items (e.g. `"1. ..."`, `"3. ..."`, `"2. ..."`) always appear in strict
 * ascending numeric order while preserving the relative positions of non-numbered items.
 */
export function sortNumberedSchemeItems(items: readonly string[]): readonly string[] {
  if (items.length < 2) return items;
  const result = [...items];
  let index = 0;
  while (index < result.length) {
    const firstMatch = LEADING_LIST_ORDINAL_RE.exec(result[index] ?? '');
    if (!firstMatch) {
      index += 1;
      continue;
    }
    let end = index + 1;
    while (end < result.length && LEADING_LIST_ORDINAL_RE.test(result[end] ?? '')) {
      end += 1;
    }
    if (end - index >= 2) {
      const run = result.slice(index, end).map((text, offset) => ({
        text,
        ordinal: Number(LEADING_LIST_ORDINAL_RE.exec(text)?.[1] ?? Number.MAX_SAFE_INTEGER),
        offset,
      }));
      run.sort((left, right) => left.ordinal - right.ordinal || left.offset - right.offset);
      for (let i = 0; i < run.length; i += 1) {
        const sortedItem = run[i];
        if (sortedItem) result[index + i] = sortedItem.text;
      }
    }
    index = end;
  }
  return result;
}

export function extractReferencedSectionNumber(text: string): string | null {
  const match = SECTION_REF_RE.exec(text);
  return match?.[1] ?? null;
}

function tidyChunkParagraphs(section: KrSchemeDocumentSection): readonly string[] {
  const chunks = section.chunks;
  if (!chunks || chunks.length === 0) return [];
  const paragraphs: string[] = [];
  const seen = new Set<string>();
  const sectionTitleKey = normalizeKrSchemeText(section.title);

  for (const chunk of chunks) {
    const blocks = chunk.originalText
      .replaceAll('\r\n', '\n')
      .split(/\n{2,}/u)
      .map((part) => part.replace(/\s+/gu, ' ').trim())
      .filter(Boolean);
    for (const block of blocks) {
      const key = normalizeKrSchemeText(block);
      if (!key || key === sectionTitleKey || seen.has(key)) continue;
      // Stop before long commentary appendices so inline criteria stay crisp and scannable.
      if (/^комментари[ий]\s*:/iu.test(block) && paragraphs.length >= 2) {
        return paragraphs;
      }
      seen.add(key);
      paragraphs.push(block);
      const totalChars = paragraphs.reduce((sum, item) => sum + item.length, 0);
      if (paragraphs.length >= MAX_INLINE_PARAGRAPHS || totalChars >= MAX_INLINE_CHARS) {
        return paragraphs;
      }
    }
  }
  return paragraphs;
}

function isDiagnosticCriteriaSection(source: KrSchemeSection): boolean {
  if (source.stage !== 'diagnostics') return false;
  if (source.sectionId === 'doc_diag_2') return true;
  if (CRITERIA_MARKER_RE.test(source.sourceTitle)) return true;
  const texts = [...(source.points?.map((p) => p.quote || p.text) ?? []), ...source.paragraphs];
  return texts.some((text) => CRITERIA_MARKER_RE.test(text));
}

function isSparseOrPointerExcerpts(excerpts: readonly string[]): boolean {
  if (excerpts.length === 0) return true;
  const joined = excerpts.join(' ');
  if (extractReferencedSectionNumber(joined)) return true;
  // Headings-only extraction (e.g. adult schizophrenia doc_diag_2 with 3 short header lines).
  const totalLen = joined.length;
  const looksLikeHeadingsOnly =
    excerpts.every(
      (line) => line.length < 130 && (line.endsWith(':') || line.split(' ').length <= 12),
    ) && totalLen < 320;
  return looksLikeHeadingsOnly;
}

export interface ResolvedKrSourceContent {
  readonly excerpts: readonly string[];
  readonly anchor: string | undefined;
  readonly defaultExpanded: boolean;
}

/**
 * Resolves inline excerpts and the jump anchor for a `KrScheme` source section.
 * Never drops `source.paragraphs` when `source.points` is empty or duplicated in `shownItemKeys`,
 * and expands diagnostic-criteria stubs or cross-references (e.g. `"изложены в разделе 1.6"`)
 * directly from the open document's sections.
 */
export function resolveKrSchemeSourceContent(
  source: KrSchemeSection,
  sections: readonly KrSchemeDocumentSection[],
  shownItemKeys: ReadonlySet<string>,
): ResolvedKrSourceContent {
  const candidates = [...(source.points?.map((point) => point.quote) ?? []), ...source.paragraphs];
  const seen = new Set(shownItemKeys);
  const excerpts: string[] = [];
  for (const paragraph of candidates) {
    const key = normalizeKrSchemeText(paragraph);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    excerpts.push(paragraph);
  }

  const criteria = isDiagnosticCriteriaSection(source);
  const allSourceText = [
    ...(source.points?.map((point) => point.quote || point.text) ?? []),
    ...source.paragraphs,
  ].join(' ');
  const referencedNumber = extractReferencedSectionNumber(allSourceText);
  const ownSection = findKrSchemeSection(sections, source.sourceTitle);
  const referencedSection = referencedNumber
    ? findKrSchemeSection(sections, referencedNumber)
    : undefined;

  if (criteria && isSparseOrPointerExcerpts(excerpts)) {
    const liveSection = referencedSection ?? ownSection;
    const liveParagraphs = liveSection ? tidyChunkParagraphs(liveSection) : [];
    if (liveParagraphs.length > 0) {
      const merged: string[] = [];
      const mergedKeys = new Set<string>();
      for (const paragraph of liveParagraphs) {
        const key = normalizeKrSchemeText(paragraph);
        if (!key || mergedKeys.has(key)) continue;
        mergedKeys.add(key);
        merged.push(paragraph);
      }
      return {
        excerpts: merged,
        anchor: liveSection?.anchor ?? ownSection?.anchor,
        defaultExpanded: true,
      };
    }
  }

  return {
    excerpts: sortNumberedSchemeItems(excerpts),
    anchor: ownSection?.anchor ?? referencedSection?.anchor,
    defaultExpanded: criteria && excerpts.length > 0,
  };
}

/**
 * Resolves extra inline criteria paragraphs for a `KrCarePath` statement when the statement itself
 * is a cross-reference to another section (e.g. `"критерии изложены в разделе 1.6..."`).
 */
export function resolveCarePathReferencedExcerpts(
  statementText: string,
  sections: readonly KrSchemeDocumentSection[],
): { readonly paragraphs: readonly string[]; readonly targetTitle?: string } | null {
  const refNum = extractReferencedSectionNumber(statementText);
  if (!refNum) return null;
  const referenced = findKrSchemeSection(sections, refNum);
  if (!referenced) return null;
  const paragraphs = tidyChunkParagraphs(referenced);
  if (paragraphs.length === 0) return null;
  return { paragraphs, targetTitle: referenced.title };
}
