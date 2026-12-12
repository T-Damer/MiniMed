import type { NameVocabulary } from '@localmed/search-lexical/word-typo-kernel';
import type { TimeSlicer } from './time-slice';

export * from '@localmed/search-lexical/word-typo-kernel';

const NAME_WORD = /[0-9a-zа-я]+/gu;

/**
 * Builds the vocabulary from already normalized names (`normalizeSurfaceText`), each name given
 * once per document so that a word's weight is the number of documents naming it.
 */
export function buildNameVocabulary(names: Iterable<string>): NameVocabulary {
  const counts = new Map<string, number>();
  for (const name of names) countNameWords(name, counts);
  return vocabularyOf(counts);
}

/** {@link buildNameVocabulary} that hands the thread back between names when `slice` says so. */
export async function buildNameVocabularySliced(
  names: Iterable<string>,
  slice: TimeSlicer,
): Promise<NameVocabulary> {
  const counts = new Map<string, number>();
  for (const name of names) {
    countNameWords(name, counts);
    const due = slice();
    if (due) await due;
  }
  return vocabularyOfSliced(counts, slice);
}

function countNameWords(name: string, counts: Map<string, number>): void {
  for (const word of new Set(name.match(NAME_WORD) ?? []))
    counts.set(word, (counts.get(word) ?? 0) + 1);
}

function vocabularyOf(counts: ReadonlyMap<string, number>): NameVocabulary {
  const words = [...counts.keys()].sort();
  const weights = new Uint32Array(words.length + 1);
  for (const [index, word] of words.entries())
    weights[index + 1] = (weights[index] ?? 0) + (counts.get(word) ?? 0);
  return { words, weights };
}

/**
 * Sliced merge-sort + prefix-sum build of {@link NameVocabulary} so sorting 100k+ vocabulary words
 * on mobile never blocks a single animation frame (0.6.170 perf log: 591 ms LoAF).
 */
async function vocabularyOfSliced(
  counts: ReadonlyMap<string, number>,
  slice: TimeSlicer,
): Promise<NameVocabulary> {
  const all = [...counts.keys()];
  const RUN = 1024;
  let runs: string[][] = [];
  for (let start = 0; start < all.length; start += RUN) {
    runs.push(all.slice(start, start + RUN).sort());
    const due = slice();
    if (due) await due;
  }
  while (runs.length > 1) {
    const merged: string[][] = [];
    for (let i = 0; i < runs.length; i += 2) {
      const left = runs[i] as string[];
      const right = runs[i + 1];
      if (!right) {
        merged.push(left);
        continue;
      }
      const out = new Array<string>(left.length + right.length);
      let l = 0;
      let r = 0;
      let o = 0;
      while (l < left.length && r < right.length) {
        const lv = left[l] as string;
        const rv = right[r] as string;
        if (rv < lv) {
          out[o++] = rv;
          r += 1;
        } else {
          out[o++] = lv;
          l += 1;
        }
        if ((o & 1023) === 0) {
          const due = slice();
          if (due) await due;
        }
      }
      while (l < left.length) out[o++] = left[l++] as string;
      while (r < right.length) out[o++] = right[r++] as string;
      merged.push(out);
    }
    runs = merged;
  }
  const words = runs[0] ?? [];
  const weights = new Uint32Array(words.length + 1);
  for (let index = 0; index < words.length; index += 1) {
    const word = words[index] as string;
    weights[index + 1] = (weights[index] ?? 0) + (counts.get(word) ?? 0);
    if ((index & 1023) === 0) {
      const due = slice();
      if (due) await due;
    }
  }
  return { words, weights };
}
