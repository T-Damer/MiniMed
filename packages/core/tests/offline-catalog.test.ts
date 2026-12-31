import {
  catalogRow,
  readOfflineCatalog,
  searchOfflineCatalog,
} from '@localmed/core/offline-catalog';
import { describe, expect, it } from 'vitest';

describe('offline catalog', () => {
  const rows = [
    catalogRow('a', 'Болезнь', 'clinical-recommendation', ['F41.1', 'Тревожное расстройство']),
    catalogRow('b', 'Препарат', 'medication', ['Моё торговое имя']),
    catalogRow('c', 'Другое', 'reference', ['торговое имя']),
    catalogRow('d', 'Термин', 'definition', ['ГТР']),
  ];
  it('matches labels, ICD lookalikes, words in any order and abbreviations', () => {
    expect(searchOfflineCatalog(rows, 'мое торг')[0]?.id).toBe('b');
    expect(searchOfflineCatalog(rows, 'торговое имя')[0]?.id).toBe('c');
    expect(searchOfflineCatalog(rows, 'расстр тревож')[0]?.id).toBe('a');
    expect(searchOfflineCatalog(rows, 'гтр')[0]?.id).toBe('d');
    expect(searchOfflineCatalog(rows, 'F41.1')[0]?.id).toBe('a');
    expect(searchOfflineCatalog(rows, 'нет совпадений')).toEqual([]);
  });
  it('rejects an unexpected edition or unrecognized row instead of presenting broken matches', () => {
    expect(readOfflineCatalog({ edition: '1', rows }, '1')).toEqual(rows);
    expect(() => readOfflineCatalog({ edition: '1', rows }, '2')).toThrow();
    expect(() =>
      readOfflineCatalog({ edition: '1', rows: [['a', 'b', 'oops', 'z']] }, '1'),
    ).toThrow();
  });
});
