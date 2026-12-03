import type { MedicalDocumentSummary } from '@localmed/contracts';
import { describe, expect, it } from 'vitest';

import {
  buildTitleIndex,
  buildTitleIndexSliced,
  prepareTitleIndex,
  readyTitleIndex,
} from '@/features/search/title-index';

function doc(id: string, title: string): MedicalDocumentSummary {
  return {
    id,
    title,
    shortTitle: null,
    sourceType: 'reference',
    metadata: {},
  } as unknown as MedicalDocumentSummary;
}

const DOCUMENTS = [
  doc('a', 'Шизофрения у взрослых'),
  doc('b', 'Шизофрения'),
  doc('c', 'Шизотипическое расстройство'),
  doc('d', 'Гастрит и дуоденит'),
  doc('e', 'Хронический гастрит'),
  doc('f', 'Пневмония у детей'),
];

describe('title index', () => {
  it('publishes only a prepared index and shares concurrent preparation', async () => {
    const documents = [...DOCUMENTS];
    expect(readyTitleIndex(documents)).toBeUndefined();
    const preparation = prepareTitleIndex(documents);
    expect(prepareTitleIndex(documents)).toBe(preparation);
    expect(readyTitleIndex(documents)).toBeUndefined();
    await preparation;
    expect(
      readyTitleIndex(documents)
        ?.lookup('шизофрения', 5)
        .map((item) => item.id),
    ).toEqual(['b', 'a']);
  });

  it('built in slices answers as the one-piece index does', async () => {
    const whole = buildTitleIndex(DOCUMENTS);
    const sliced = await buildTitleIndexSliced(DOCUMENTS, () => Promise.resolve());
    for (const query of ['шизофрения', 'шизо', 'Гастрит', 'пневмония детей', 'у']) {
      expect(sliced.lookup(query, 5).map((item) => item.id)).toEqual(
        whole.lookup(query, 5).map((item) => item.id),
      );
    }
    expect(sliced.stats.words).toBe(whole.stats.words);
    expect(sliced.stats.postings).toBe(whole.stats.postings);
  });

  it('merges sorted word runs without changing prefix matches', async () => {
    const documents = Array.from({ length: 700 }, (_, index) =>
      doc(String(index), `термин${String(700 - index).padStart(3, '0')}`),
    );
    const sliced = await buildTitleIndexSliced(documents, () => Promise.resolve());
    expect(sliced.stats.words).toBe(700);
    expect(sliced.lookup('термин1', 5).map((item) => item.title)).toEqual([
      'термин199',
      'термин198',
      'термин197',
      'термин196',
      'термин195',
    ]);
    expect(sliced.lookup('термин001', 5).map((item) => item.title)).toEqual(['термин001']);
    const pending = new AbortController();
    expect(await sliced.lookupSliced('термин1', 5, () => true, pending.signal)).toEqual(
      sliced.lookup('термин1', 5),
    );
    pending.abort();
    expect(await sliced.lookupSliced('термин1', 5, () => true, pending.signal)).toEqual([]);
  });

  it('finds titles by a word or its start, the exact name first', () => {
    const index = buildTitleIndex(DOCUMENTS);
    expect(index.lookup('шизофрения', 5).map((item) => item.id)).toEqual(['b', 'a']);
    expect(index.lookup('шизо', 5).map((item) => item.id)).toEqual(['b', 'a', 'c']);
    expect(index.lookup('Гастрит', 5).map((item) => item.id)).toEqual(['d', 'e']);
  });

  it('needs every word, leaves sentences and short words to the full search', () => {
    const index = buildTitleIndex(DOCUMENTS);
    expect(index.lookup('пневмония детей', 5).map((item) => item.id)).toEqual(['f']);
    expect(index.lookup('пневмония взрослых', 5)).toEqual([]);
    expect(index.lookup('у', 5)).toEqual([]);
    expect(index.lookup('кашель и температура третий день', 5)).toEqual([]);
  });

  it('lists an installed document once, not its module pointer too', () => {
    const pointer = {
      ...doc('pointer.b', 'Шизофрения'),
      metadata: { targetDocumentId: 'b' },
    } as MedicalDocumentSummary;
    const index = buildTitleIndex([...DOCUMENTS, pointer]);
    expect(index.lookup('шизофрения', 5).map((item) => item.id)).toEqual(['b', 'a']);
  });

  it('keeps only accepted documents and reports its size', () => {
    const index = buildTitleIndex(DOCUMENTS);
    expect(index.lookup('шизофрения', 5, (item) => item.id !== 'b').map((item) => item.id)).toEqual(
      ['a'],
    );
    expect(index.stats.documents).toBe(6);
    expect(index.stats.words).toBeGreaterThan(5);
    expect(index.stats.bytes).toBeGreaterThan(0);
  });
});
