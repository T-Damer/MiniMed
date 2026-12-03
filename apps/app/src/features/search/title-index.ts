import type { MedicalDocumentSummary } from '@localmed/contracts';
import { createTimeSlicer, type TimeSlicer } from '@localmed/search-lexical';

import { displayDocumentTitle } from '@/features/library/document-display';

/**
 * Keyword → documents, built on the device from the titles the app already holds (no download,
 * nothing stored). A submitted query shows the documents whose names carry its words at once,
 * while the full-text search over every installed database still runs (owner 2026-11-06: «Везде»
 * took ~3 s with nothing on screen). Compact: one sorted word list and one array of document
 * numbers per word, ≈1–2 MB for 57 000 titles (`stats`).
 */
export interface TitleIndexStats {
  readonly documents: number;
  readonly words: number;
  readonly postings: number;
  /** Approximate memory: word characters (UTF-16) + 4 bytes per posting and per word offset. */
  readonly bytes: number;
  readonly buildMs: number;
}

export interface TitleIndex {
  /** Documents whose title holds every query word (a word may be the start of a title word). */
  lookup(
    query: string,
    limit: number,
    accept?: (document: MedicalDocumentSummary) => boolean,
  ): readonly MedicalDocumentSummary[];
  lookupSliced(
    query: string,
    limit: number,
    accept: (document: MedicalDocumentSummary) => boolean,
    signal: AbortSignal,
  ): Promise<readonly MedicalDocumentSummary[]>;
  readonly stats: TitleIndexStats;
}

const WORD = /[\p{L}\p{N}]+/gu;
/** Shorter query words match too much to be instant answers («в», «и»). */
const MIN_QUERY_WORD = 3;
/** A query of more words is a sentence: the full-text search answers it. */
const MAX_QUERY_WORDS = 3;

function fold(text: string): string {
  return text.toLocaleLowerCase('ru').replaceAll('ё', 'е');
}

export function titleWords(text: string): readonly string[] {
  return fold(text).match(WORD) ?? [];
}

function lowerBound(words: readonly string[], value: string): number {
  let low = 0;
  let high = words.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((words[middle] ?? '') < value) low = middle + 1;
    else high = middle;
  }
  return low;
}

export function buildTitleIndex(documents: readonly MedicalDocumentSummary[]): TitleIndex {
  const startedAt = performance.now();
  const titles = documents.map(foldedTitle);
  const byWord = new Map<string, number[]>();
  titles.forEach((title, index) => {
    indexTitleWords(title, index, byWord);
  });
  const steps = finishTitleIndexSteps(documents, titles, byWord, startedAt);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

/**
 * {@link buildTitleIndex} in slices: over tens of thousands of titles it was a 0.6 s step on a
 * phone, in the idle time right after the home appeared.
 */
export async function buildTitleIndexSliced(
  documents: readonly MedicalDocumentSummary[],
  slice: TimeSlicer,
): Promise<TitleIndex> {
  const startedAt = performance.now();
  const titles: string[] = [];
  const byWord = new Map<string, number[]>();
  for (const [index, document] of documents.entries()) {
    const title = foldedTitle(document);
    titles.push(title);
    indexTitleWords(title, index, byWord);
    const due = slice();
    if (due) await due;
  }
  const steps = finishTitleIndexSteps(documents, titles, byWord, startedAt);
  let step = steps.next();
  while (!step.done) {
    const due = slice();
    if (due) await due;
    step = steps.next();
  }
  return step.value;
}

function foldedTitle(document: MedicalDocumentSummary): string {
  return fold(displayDocumentTitle(document)).trim();
}

function indexTitleWords(title: string, index: number, byWord: Map<string, number[]>): void {
  for (const word of new Set(title.match(WORD) ?? [])) {
    if (word.length < 2) continue;
    const list = byWord.get(word);
    if (list) list.push(index);
    else byWord.set(word, [index]);
  }
}

/** Sort bounded runs, then merge them with a yield point for every word. */
function* sortedWords(keys: Iterable<string>): Generator<undefined, string[], undefined> {
  const runSize = 256;
  let runs: string[][] = [];
  let run: string[] = [];
  for (const word of keys) {
    run.push(word);
    if (run.length === runSize) {
      runs.push(run.sort());
      run = [];
    }
    yield;
  }
  if (run.length) runs.push(run.sort());
  while (runs.length > 1) {
    const merged: string[][] = [];
    for (let at = 0; at < runs.length; at += 2) {
      const left = runs[at] ?? [];
      const right = runs[at + 1] ?? [];
      const next: string[] = [];
      let i = 0;
      let j = 0;
      while (i < left.length || j < right.length) {
        const a = left[i];
        const b = right[j];
        if (b === undefined || (a !== undefined && a <= b)) {
          if (a !== undefined) next.push(a);
          i++;
        } else {
          next.push(b);
          j++;
        }
        yield;
      }
      merged.push(next);
    }
    runs = merged;
  }
  return runs[0] ?? [];
}

function* finishTitleIndexSteps(
  documents: readonly MedicalDocumentSummary[],
  titles: readonly string[],
  byWord: ReadonlyMap<string, number[]>,
  startedAt: number,
): Generator<undefined, TitleIndex, undefined> {
  // A module pointer whose document is installed is the same answer twice: the document stays.
  const ids = new Set<string>();
  for (const document of documents) {
    ids.add(document.id);
    yield;
  }
  const installedPointer: boolean[] = [];
  for (const document of documents) {
    const target = document.metadata?.['targetDocumentId'];
    installedPointer.push(typeof target === 'string' && ids.has(target));
    yield;
  }
  const words = yield* sortedWords(byWord.keys());
  const offsets = new Uint32Array(words.length + 1);
  let total = 0;
  let characters = 0;
  for (const [index, word] of words.entries()) {
    offsets[index] = total;
    total += byWord.get(word)?.length ?? 0;
    characters += word.length;
    yield;
  }
  offsets[words.length] = total;
  const postings = new Uint32Array(total);
  for (const [index, word] of words.entries()) {
    postings.set(byWord.get(word) ?? [], offsets[index] ?? 0);
    yield;
  }

  /** Documents with a title word that starts with `prefix`. */
  function* matching(prefix: string): Generator<undefined, Set<number>, undefined> {
    const found = new Set<number>();
    for (let index = lowerBound(words, prefix); index < words.length; index += 1) {
      if (!(words[index] ?? '').startsWith(prefix)) break;
      const end = offsets[index + 1] ?? 0;
      for (let at = offsets[index] ?? 0; at < end; at += 1) {
        found.add(postings[at] ?? 0);
        yield;
      }
    }
    return found;
  }

  function* lookupSteps(
    query: string,
    limit: number,
    accept?: (document: MedicalDocumentSummary) => boolean,
  ): Generator<undefined, readonly MedicalDocumentSummary[], undefined> {
    const queryWords = [...new Set(titleWords(query))];
    if (
      limit <= 0 ||
      queryWords.length === 0 ||
      queryWords.length > MAX_QUERY_WORDS ||
      queryWords.some((word) => word.length < MIN_QUERY_WORD)
    )
      return [];
    let candidates: Set<number> | undefined;
    for (const word of queryWords.toSorted((left, right) => right.length - left.length)) {
      const found = yield* matching(word);
      if (candidates) {
        for (const index of candidates) {
          if (!found.has(index)) candidates.delete(index);
          yield;
        }
      } else {
        candidates = found;
      }
      if (candidates.size === 0) return [];
    }
    const phrase = queryWords.join(' ');
    const rank = (index: number): number => {
      const title = titles[index] ?? '';
      const words: readonly string[] = title.match(WORD) ?? [];
      if (words.join(' ') === phrase) return 0;
      if (title.startsWith(phrase)) return 1;
      if (queryWords.every((word) => words.includes(word))) return 2;
      return 3;
    };
    // Only a handful of title hits are displayed. Keep the best ones instead of sorting every hit.
    const best: { index: number; rank: number }[] = [];
    for (const index of candidates ?? []) {
      yield;
      const document = documents[index];
      if (!document || installedPointer[index] || (accept && !accept(document))) continue;
      const candidate = { index, rank: rank(index) };
      const at = best.findIndex(
        (other) =>
          (candidate.rank - other.rank ||
            (titles[index]?.length ?? 0) - (titles[other.index]?.length ?? 0) ||
            index - other.index) < 0,
      );
      if (at >= 0) best.splice(at, 0, candidate);
      else if (best.length < limit) best.push(candidate);
      if (best.length > limit) best.pop();
    }
    return best.map(({ index }) => documents[index] as MedicalDocumentSummary);
  }

  return {
    stats: {
      documents: documents.length,
      words: words.length,
      postings: total,
      bytes: characters * 2 + total * 4 + offsets.length * 4,
      buildMs: Math.round(performance.now() - startedAt),
    },
    lookup(query, limit, accept) {
      const steps = lookupSteps(query, limit, accept);
      let step = steps.next();
      while (!step.done) step = steps.next();
      return step.value;
    },
    async lookupSliced(query, limit, accept, signal) {
      const steps = lookupSteps(query, limit, accept);
      const slice = createTimeSlicer();
      let step = steps.next();
      while (!step.done) {
        if (signal.aborted) return [];
        const due = slice();
        if (due) await due;
        step = steps.next();
      }
      return signal.aborted ? [] : step.value;
    },
  };
}

const built = new WeakMap<readonly MedicalDocumentSummary[], TitleIndex>();

const building = new WeakMap<readonly MedicalDocumentSummary[], Promise<void>>();

/** Builds the index of a list ahead of its first use, in slices; a list is built once. */
export function prepareTitleIndex(documents: readonly MedicalDocumentSummary[]): Promise<void> {
  if (built.has(documents)) return Promise.resolve();
  let running = building.get(documents);
  if (!running) {
    running = buildTitleIndexSliced(documents, createTimeSlicer())
      .then((index) => {
        built.set(documents, index);
      })
      .finally(() => {
        building.delete(documents);
      });
    building.set(documents, running);
  }
  return running;
}

/** Never build a missing index synchronously in a reactive render. */
export function readyTitleIndex(
  documents: readonly MedicalDocumentSummary[],
): TitleIndex | undefined {
  return built.get(documents);
}
