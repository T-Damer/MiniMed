import type { MedicalDocumentSummary } from '@localmed/contracts';
import { isSameDocumentFamily } from '@localmed/core';

import { displayDocumentTitle } from '@/features/library/document-display';

/**
 * «Другие» in the reader (owner 2026-11-06): the other documents that carry the same name — a
 * clinical recommendation, a reference article and a definition of «Шизофрения» — so the reader can
 * step to them without going back to search. A module pointer counts as the document it opens.
 */

type Summary = Pick<
  MedicalDocumentSummary,
  'id' | 'title' | 'shortTitle' | 'sourceType' | 'metadata'
>;

/** Case, «ё» and spacing do not make two names different. */
export function sameTitleKey(title: string): string {
  return title
    .toLocaleLowerCase('ru')
    .replaceAll('ё', 'е')
    .replace(/[\s\u00a0]+/gu, ' ')
    .trim()
    .replace(/[.,;:!?…]+$/u, '');
}

function pointerTarget(document: Summary): string | null {
  const target = document.metadata?.['targetDocumentId'];
  return typeof target === 'string' && target.trim() ? target : null;
}

const cachedMatches = new WeakMap<readonly Summary[], Map<string, readonly Summary[]>>();

function firstComparableChar(value: string): string {
  for (let i = 0; i < value.length; i += 1) {
    const ch = value[i];
    if (ch && ch > ' ' && ch !== '\u00a0') {
      const lower = ch.toLowerCase();
      if (lower === 'ё') return 'е';
      if (lower === '"' || lower === '«') return '«';
      return lower;
    }
  }
  return '';
}

function mayMatchFirstChar(document: Summary, targetFirst: string): boolean {
  if (!targetFirst) return true;
  if (firstComparableChar(document.title) === targetFirst) return true;
  if (document.shortTitle && firstComparableChar(document.shortTitle) === targetFirst) return true;
  const code = document.metadata?.['mkbCode'];
  if (typeof code === 'string' && firstComparableChar(code) === targetFirst) return true;
  return false;
}

function matchingByTitle(documents: readonly Summary[], key: string): readonly Summary[] {
  let byKey = cachedMatches.get(documents);
  if (!byKey) {
    byKey = new Map();
    cachedMatches.set(documents, byKey);
  }
  const existing = byKey.get(key);
  if (existing) return existing;
  // Compare only documents whose first non-whitespace character can match the target key: avoids
  // running ICU toLocaleLowerCase('ru') + regexes over all 20 000+ catalog titles on document open.
  const targetFirst = key[0] ?? '';
  const matches: Summary[] = [];
  for (const document of documents) {
    if (!mayMatchFirstChar(document, targetFirst)) continue;
    if (sameTitleKey(displayDocumentTitle(document)) === key) {
      matches.push(document);
    }
  }
  byKey.set(key, matches);
  return matches;
}

/** The documents named like `current`, its own family (editions, pointer, full text) left out. */
export function sameTitleDocuments<T extends Summary>(
  documents: readonly T[],
  current: Summary,
): readonly T[] {
  const key = sameTitleKey(displayDocumentTitle(current));
  if (!key) return [];
  const candidates = matchingByTitle(documents, key) as readonly T[];
  const own = (document: Summary): boolean => {
    const ids = [document.id, pointerTarget(document)].filter((id): id is string => id !== null);
    return ids.some((id) => isSameDocumentFamily(id, current.id));
  };
  // A pointer and the document it opens are one entry: the installed document wins.
  const installed = new Set(candidates.map((document) => document.id));
  const seen = new Set<string>();
  const result: T[] = [];
  for (const document of candidates) {
    if (own(document)) continue;
    const target = pointerTarget(document);
    if (target && installed.has(target)) continue;
    const identity = target ?? document.id;
    if (seen.has(identity)) continue;
    seen.add(identity);
    result.push(document);
  }
  return result;
}
