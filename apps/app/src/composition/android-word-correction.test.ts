import { buildNameVocabulary, correctWord } from '@localmed/search-lexical';
import { describe, expect, it, vi } from 'vitest';
import { createAndroidWordCorrection } from '@/composition/android-word-correction';

const vocabulary = buildNameVocabulary(['метформин', 'депрессия', 'ибупрофен', 'амоксициллин']);

describe('Android spelling accelerator', () => {
  it('loads a vocabulary once and reloads the correct edition after a switch', async () => {
    let loadedId: string | undefined;
    const correctWords =
      vi.fn<NonNullable<Parameters<typeof createAndroidWordCorrection>[0]>['correctWords']>();
    correctWords.mockImplementation(async ({ id, words, count, vocabulary: tsv }) => {
      if (id !== loadedId && !tsv) return { status: 'needs-vocabulary' };
      if (tsv) {
        loadedId = id;
        expect(tsv.split('\n')).toHaveLength((count ?? 0) + 1);
        expect(tsv).toMatch(/\n\t\d+$/u);
      }
      return { status: 'ok', results: words.map((word) => correctWord(word, vocabulary)) };
    });
    const accelerator = createAndroidWordCorrection({ correctWords });
    const words = ['мтеформин', 'дшпресшия'];
    const expected = words.map((word) => correctWord(word, vocabulary));

    expect(await accelerator.correctWords(vocabulary, words)).toBeUndefined();
    expect(correctWords).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(loadedId).toBeDefined());
    expect(await accelerator.correctWords(vocabulary, words)).toEqual(expected);

    const firstId = loadedId;
    const next = buildNameVocabulary(['другой']);
    expect(await accelerator.correctWords(next, words)).toBeUndefined();
    await vi.waitFor(() => expect(loadedId).not.toBe(firstId));
    expect(await accelerator.correctWords(next, words)).toEqual(expected);

    expect(await accelerator.correctWords(vocabulary, words)).toBeUndefined();
    await vi.waitFor(() => expect(loadedId).toBe(firstId));
    expect(await accelerator.correctWords(vocabulary, words)).toEqual(expected);
    const callsWithVocabulary = correctWords.mock.calls.filter(([request]) => request.vocabulary);
    expect(callsWithVocabulary).toHaveLength(3);
    expect(callsWithVocabulary[0]?.[0].id).toBe(callsWithVocabulary[2]?.[0].id);
    expect(callsWithVocabulary[1]?.[0].id).not.toBe(callsWithVocabulary[0]?.[0].id);
  });

  it('does not pass unsafe or out-of-range words to JNI', async () => {
    const correctWords = vi.fn();
    const accelerator = createAndroidWordCorrection({ correctWords });
    for (const word of ['д\u0000епр', 'а'.repeat(65), 'те\nст', '⭐️']) {
      expect(await accelerator.correctWords(vocabulary, [word])).toBeUndefined();
    }
    expect(correctWords).not.toHaveBeenCalled();
  });

  it('falls back without retrying an unsupported build', async () => {
    const correctWords = vi.fn().mockResolvedValue({ status: 'unavailable' });
    const accelerator = createAndroidWordCorrection({ correctWords });
    expect(await accelerator.correctWords(vocabulary, ['мтеформин'])).toBeUndefined();
    await vi.waitFor(() => expect(correctWords).toHaveBeenCalledTimes(1));
    expect(await accelerator.correctWords(vocabulary, ['дшпресшия'])).toBeUndefined();
    expect(
      await accelerator.correctWords(buildNameVocabulary(['метформин']), ['мтеформин']),
    ).toBeUndefined();
    expect(correctWords).toHaveBeenCalledTimes(1);
  });

  it('rejects an invalid bridge response instead of changing the query', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const correctWords = vi.fn().mockResolvedValue({
        status: 'ok',
        results: [{ original: 'другой', corrected: 'метформин', cost: 0.6 }],
      });
      const accelerator = createAndroidWordCorrection({ correctWords });
      expect(await accelerator.correctWords(vocabulary, ['мтеформин'])).toBeUndefined();
      await vi.waitFor(() => expect(correctWords).toHaveBeenCalledTimes(1));
      expect(await accelerator.correctWords(vocabulary, ['мтеформин'])).toBeUndefined();
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      warn.mockRestore();
    }
  });
});
