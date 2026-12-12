import {
  spellingCorrection,
  spellingCorrectionAccelerated,
  spellingCorrectionWithCost,
  type WordCorrectionAccelerator,
} from '@localmed/core/name-variant-fallback';
import { buildNameVocabulary, correctWord } from '@localmed/search-lexical';
import { describe, expect, it, vi } from 'vitest';

const vocabulary = buildNameVocabulary(['деструкция стекловидного тела', 'ибупрофен', 'метформин']);

describe('spellingCorrection qualifier words', () => {
  it('does not turn «инструкция» into «деструкция»', () => {
    expect(spellingCorrection('ибупрофен инструкция', vocabulary)).toBeNull();
    expect(spellingCorrection('Ибупрофен: официальная инструкция', vocabulary)).toBeNull();
  });

  it('still repairs a misspelt subject word next to a qualifier', () => {
    expect(spellingCorrection('мтеформин инструкция', vocabulary)?.correctedQuery).toBe(
      'метформин инструкция',
    );
  });
});

describe('spellingCorrectionWithCost (roadmap item 24)', () => {
  const names = buildNameVocabulary(['депрессия', 'метформин']);

  it('marks a correction of more than one edit as stretched', () => {
    const two = spellingCorrectionWithCost('дшпресшия', names);
    expect(two?.correction.correctedQuery).toBe('депрессия');
    expect(two?.stretched).toBe(true);
  });

  it('trusts a correction of one full edit or two cheap slips', () => {
    expect(spellingCorrectionWithCost('мтеформин', names)?.stretched).toBe(false);
    expect(spellingCorrectionWithCost('дипрессея', names)?.stretched).toBe(false);
  });
});

describe('optional word correction accelerator', () => {
  it('batches only eligible misspellings and preserves punctuation and costs', async () => {
    const names = buildNameVocabulary(['депрессия', 'метформин', 'ибупрофен']);
    const correctWords = vi.fn<WordCorrectionAccelerator['correctWords']>(async (vocab, words) =>
      words.map((word) => correctWord(word, vocab)),
    );
    const query = 'Мтеформин, дшпресшия: инструкция, B12, ibuprofen, ибупрофен';
    const fallback = spellingCorrectionWithCost(query, names);
    expect(await spellingCorrectionAccelerated(query, names, { correctWords })).toEqual(fallback);
    expect(correctWords).toHaveBeenCalledWith(names, ['мтеформин', 'дшпресшия', 'ibuprofen']);
  });

  it('does not call the accelerator for a known prefix', async () => {
    const correctWords = vi.fn<WordCorrectionAccelerator['correctWords']>();
    expect(
      await spellingCorrectionAccelerated('метфор, инструкция, b12', vocabulary, { correctWords }),
    ).toBeNull();
    expect(correctWords).not.toHaveBeenCalled();
  });

  it('uses TypeScript if the accelerator is unavailable or returns a partial batch', async () => {
    const query = 'мтеформин инструкция';
    const expected = spellingCorrectionWithCost(query, vocabulary);
    for (const result of [undefined, []]) {
      expect(
        await spellingCorrectionAccelerated(query, vocabulary, {
          correctWords: async () => result,
        }),
      ).toEqual(expected);
    }
  });
});
