import type { SearchDocumentDescriptor } from '@localmed/contracts';
import { buildPreparedNameIndex, readPreparedNameIndex } from '@localmed/core/prepared-name-index';
import { QueryDocumentIndex } from '@localmed/core/query-document-index';
import { correctWord } from '@localmed/search-lexical';
import { describe, expect, it } from 'vitest';

const documents: SearchDocumentDescriptor[] = [
  {
    id: 'med.risperidone',
    title: 'Рисперидон: инструкция',
    shortTitle: 'Рисперидон',
    sourceType: 'official_registry_summary',
    metadata: { navigationAliases: ['Рисполепт'] },
    ageGroups: [],
  },
  {
    id: 'ref.pneumonia',
    title: 'Пневмония',
    shortTitle: 'Пневмония',
    sourceType: 'medical_reference',
    metadata: { declaredAliases: ['Воспаление лёгких'] },
    ageGroups: [],
  },
];
const checksum = 'sha256:edition';
const identityNames = ['Синдром Дауна'];

describe('prepared discovery name index', () => {
  it('round-trips the same names and weighted spelling vocabulary without building an index at read time', () => {
    const built = buildPreparedNameIndex(checksum, documents, identityNames);
    const loaded = readPreparedNameIndex(JSON.parse(JSON.stringify(built)), checksum);
    expect(loaded).toBeDefined();
    const normal = new QueryDocumentIndex(documents);
    for (const name of [
      'рисперидон',
      'рисполепт',
      'пневмония',
      'воспаление легких',
      'неизвестно',
    ]) {
      expect(loaded?.quickNameIds(name)).toEqual(normal.quickNameIds(name));
    }
    const vocabulary = normal.nameVocabulary(identityNames);
    expect(loaded?.vocabulary.words).toEqual(vocabulary.words);
    expect(loaded?.vocabulary.weights).toEqual(vocabulary.weights);
    expect(loaded && correctWord('рисперидн', loaded.vocabulary)?.corrected).toBe('рисперидон');
  });

  it('rejects a different edition, unsorted words, invalid document ordinals and invalid weights', () => {
    const built = buildPreparedNameIndex(checksum, documents, identityNames);
    expect(readPreparedNameIndex(built, 'sha256:other')).toBeUndefined();
    expect(readPreparedNameIndex({ ...built, words: ['б', 'а'] }, checksum)).toBeUndefined();
    expect(
      readPreparedNameIndex({ ...built, names: [['рисперидон', [999]]] }, checksum),
    ).toBeUndefined();
    expect(readPreparedNameIndex({ ...built, weights: [0] }, checksum)).toBeUndefined();
  });
});
