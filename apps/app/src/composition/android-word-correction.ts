import { registerPlugin } from '@capacitor/core';
import type { WordCorrectionAccelerator } from '@localmed/core/name-variant-fallback';
import {
  createTimeSlicer,
  maxTypoCost,
  type NameVocabulary,
  type WordCorrection,
} from '@localmed/search-lexical';
import { perfSpan } from '@/state/perf-log';

interface SpellingRequest {
  readonly id: string;
  readonly words: readonly string[];
  readonly vocabulary?: string;
  readonly count?: number;
}

type SpellingResult =
  | { readonly status: 'ok'; readonly results: unknown }
  | { readonly status: 'needs-vocabulary' | 'unavailable' | 'invalid' };

interface NativeSpellingPlugin {
  correctWords(request: SpellingRequest): Promise<SpellingResult>;
}

const MAX_WORDS = 16;
const WORD = /^[a-zа-я]{4,64}$/u;
const CORRECTED = /^[0-9a-zа-я]+$/u;

async function encodeVocabulary(vocabulary: NameVocabulary): Promise<string> {
  const slice = createTimeSlicer();
  const rows: string[] = [];
  for (const [i, word] of vocabulary.words.entries()) {
    rows.push(`${word}\t${vocabulary.weights[i]}`);
    const due = slice();
    if (due) await due;
  }
  rows.push(`\t${vocabulary.weights[vocabulary.words.length]}`);
  return rows.join('\n');
}

function readResults(
  value: unknown,
  words: readonly string[],
): readonly (WordCorrection | null)[] | undefined {
  if (!Array.isArray(value) || value.length !== words.length) return undefined;
  const results: (WordCorrection | null)[] = [];
  for (const [i, item] of value.entries()) {
    if (item === null) {
      results.push(null);
      continue;
    }
    const original = words[i];
    if (!original || typeof item !== 'object' || item === null) return undefined;
    const { corrected, cost, original: echoed } = item as Record<string, unknown>;
    if (
      echoed !== original ||
      typeof corrected !== 'string' ||
      !CORRECTED.test(corrected) ||
      corrected.length > original.length + 4 ||
      typeof cost !== 'number' ||
      !Number.isFinite(cost) ||
      cost <= 0 ||
      cost > maxTypoCost(original.length)
    )
      return undefined;
    results.push({ original, corrected, cost });
  }
  return results;
}

interface Edition {
  readonly id: string;
  status: 'warming' | 'ready' | 'invalid';
}

/** One resident vocabulary in the native process; builds without the .so stay on TypeScript. */
export function createAndroidWordCorrection(
  plugin: NativeSpellingPlugin = registerPlugin<NativeSpellingPlugin>('LocalMedSpelling'),
): WordCorrectionAccelerator {
  const editions = new WeakMap<NameVocabulary, Edition>();
  let unavailable = false;

  function disable(): void {
    unavailable = true;
    console.warn('Spelling accelerator bridge is unavailable; using TypeScript.');
  }

  async function warm(edition: Edition, vocabulary: NameVocabulary): Promise<void> {
    if (unavailable) return;
    const finishSetup = perfSpan('search.spelling.scriptc-setup', {
      words: vocabulary.words.length,
    });
    try {
      const request = { id: edition.id, words: [] };
      let result = await plugin.correctWords(request);
      if (result.status === 'needs-vocabulary') {
        result = await plugin.correctWords({
          ...request,
          vocabulary: await encodeVocabulary(vocabulary),
          count: vocabulary.words.length,
        });
      }
      if (result.status === 'unavailable') unavailable = true;
      edition.status = result.status === 'ok' ? 'ready' : 'invalid';
    } catch {
      edition.status = 'invalid';
      disable();
    } finally {
      finishSetup({ ready: edition.status === 'ready' });
    }
  }

  function scheduleWarm(edition: Edition, vocabulary: NameVocabulary): void {
    edition.status = 'warming';
    const task = () => void warm(edition, vocabulary);
    if (typeof requestIdleCallback === 'function') requestIdleCallback(task, { timeout: 1_500 });
    else setTimeout(task, 0);
  }

  return {
    async correctWords(vocabulary, words) {
      if (
        unavailable ||
        !vocabulary.words.length ||
        words.length === 0 ||
        words.length > MAX_WORDS ||
        !words.every((word) => WORD.test(word))
      ) {
        return undefined;
      }
      let edition = editions.get(vocabulary);
      if (!edition) {
        edition = { id: crypto.randomUUID(), status: 'warming' };
        editions.set(vocabulary, edition);
        // Don't make the first miss wait for the one-off vocabulary copy and startup.
        scheduleWarm(edition, vocabulary);
      }
      if (edition.status !== 'ready') return undefined;
      const end = perfSpan('search.spelling.scriptc', { words: words.length });
      let accelerated = false;
      try {
        const result = await plugin.correctWords({ id: edition.id, words });
        if (result.status === 'needs-vocabulary' && edition.status === 'ready') {
          scheduleWarm(edition, vocabulary);
        }
        if (result.status === 'unavailable') unavailable = true;
        if (result.status === 'invalid') edition.status = 'invalid';
        const correction = result.status === 'ok' ? readResults(result.results, words) : undefined;
        if (!correction && result.status === 'ok') {
          unavailable = true;
          console.warn('Spelling accelerator returned an invalid result; using TypeScript.');
        }
        accelerated = correction !== undefined;
        return correction;
      } catch {
        disable();
        return undefined;
      } finally {
        end({ accelerated });
      }
    },
  };
}
