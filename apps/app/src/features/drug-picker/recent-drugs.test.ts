import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { loadComparisonIndex } from '@/features/drug-comparison/comparison-load';
import type { ClinicalTabSnapshot } from '@/state/clinical-tabs';
import { SEARCH_HISTORY_KEY, type SearchHistoryEntry } from '@/state/search-history';
import { drugNameEntries } from './drug-name-match';
import {
  clearRecentDrugs,
  extractHistoryDrugMatches,
  extractOpenedMedicationTabs,
  loadMergedRecentDrugs,
  loadStoredRecentDrugs,
  MAX_RECENT_DRUGS,
  mergeRecentDrugs,
  RECENT_DRUGS_STORAGE_KEY,
  recordRecentDrug,
} from './recent-drugs';

class MemoryStorage implements Storage {
  private readonly store = new Map<string, string>();

  get length(): number {
    return this.store.size;
  }

  clear(): void {
    this.store.clear();
  }

  getItem(key: string): string | null {
    return this.store.get(key) ?? null;
  }

  key(index: number): string | null {
    return [...this.store.keys()][index] ?? null;
  }

  removeItem(key: string): void {
    this.store.delete(key);
  }

  setItem(key: string, value: string): void {
    this.store.set(key, value);
  }
}

const originalLocalStorage = globalThis.localStorage;

beforeEach(() => {
  Object.defineProperty(globalThis, 'localStorage', {
    value: new MemoryStorage(),
    configurable: true,
    writable: true,
  });
});

afterEach(() => {
  clearRecentDrugs();
  Object.defineProperty(globalThis, 'localStorage', {
    value: originalLocalStorage,
    configurable: true,
    writable: true,
  });
});

describe('recordRecentDrug and loadStoredRecentDrugs', () => {
  it('stores picks newest-first, deduplicates case-insensitively and by slug, and caps at 8', () => {
    for (let i = 1; i <= 10; i += 1) {
      recordRecentDrug({ name: `Препарат ${i}`, slug: `slug-${i}` });
    }
    const stored = loadStoredRecentDrugs();
    expect(stored).toHaveLength(MAX_RECENT_DRUGS);
    expect(stored[0]?.name).toBe('Препарат 10');
    expect(stored[stored.length - 1]?.name).toBe('Препарат 3');

    // Re-picking an older item moves it to the top and preserves its slug when passed by name only.
    recordRecentDrug('препарат 5');
    const updated = loadStoredRecentDrugs();
    expect(updated[0]).toEqual({ name: 'препарат 5', slug: 'slug-5' });
    expect(updated.filter((item) => item.slug === 'slug-5')).toHaveLength(1);
  });

  it('ignores empty strings and alcohol entries', () => {
    recordRecentDrug('   ');
    recordRecentDrug('А');
    recordRecentDrug('Алкоголь');
    recordRecentDrug('этанол');
    expect(loadStoredRecentDrugs()).toEqual([]);

    recordRecentDrug({ name: 'Рисперидон', slug: 'рисперидон' });
    expect(loadStoredRecentDrugs()).toEqual([{ name: 'Рисперидон', slug: 'рисперидон' }]);
  });

  it('handles corrupt localStorage gracefully', () => {
    localStorage.setItem(RECENT_DRUGS_STORAGE_KEY, '{not-json');
    expect(loadStoredRecentDrugs()).toEqual([]);
  });
});

describe('extractOpenedMedicationTabs', () => {
  it('extracts opened ЕСКЛП МНН drug cards sorted by most recent activity', () => {
    const tabs: readonly ClinicalTabSnapshot[] = [
      {
        id: 'tab:search',
        kind: 'search',
        title: 'Поиск',
        hash: '#/search',
        lastActiveAt: 500,
      },
      {
        id: 'tab:doc:1',
        kind: 'official',
        title: 'Клинические рекомендации',
        documentId: 'kr.123',
        hash: '#/document/kr.123',
        lastActiveAt: 400,
      },
      {
        id: 'tab:doc:2',
        kind: 'official',
        title: 'Ибупрофен',
        documentId: 'esklp.mnn.ибупрофен',
        hash: '#/document/esklp.mnn.ибупрофен',
        lastActiveAt: 200,
      },
      {
        id: 'tab:doc:3',
        kind: 'official',
        title: 'Рисперидон',
        documentId: 'esklp.mnn.рисперидон',
        hash: '#/document/esklp.mnn.рисперидон',
        lastActiveAt: 350,
      },
    ];

    expect(extractOpenedMedicationTabs(tabs)).toEqual([
      { name: 'Рисперидон', slug: 'рисперидон' },
      { name: 'Ибупрофен', slug: 'ибупрофен' },
    ]);
  });
});

describe('extractHistoryDrugMatches and loadMergedRecentDrugs', () => {
  it('matches searched drug names while filtering out non-drug queries', async () => {
    const index = await loadComparisonIndex();
    const entries = drugNameEntries(index.asset);

    const history: readonly SearchHistoryEntry[] = [
      {
        id: 'h1',
        query: 'пневмония у взрослых',
        scope: 'all',
        createdAt: '2026-12-03T10:00:00Z',
        resultCount: 12,
        modeUsed: 'lexical',
      },
      {
        id: 'h2',
        query: 'Рисперидон',
        scope: 'all',
        createdAt: '2026-12-03T09:59:00Z',
        resultCount: 5,
        modeUsed: 'lexical',
      },
      {
        id: 'h3',
        query: 'домперидон доза',
        scope: 'all',
        createdAt: '2026-12-03T09:58:00Z',
        resultCount: 4,
        modeUsed: 'lexical',
      },
      {
        id: 'h4',
        query: 'приказ 1122н',
        scope: 'legal',
        createdAt: '2026-12-03T09:57:00Z',
        resultCount: 1,
        modeUsed: 'lexical',
      },
      {
        id: 'h5',
        query: 'Нурофен',
        scope: 'medications',
        createdAt: '2026-12-03T09:56:00Z',
        resultCount: 3,
        modeUsed: 'lexical',
      },
    ];

    const matched = extractHistoryDrugMatches(history, entries);
    expect(matched.map((item) => item.slug)).toEqual(['рисперидон', 'домперидон', 'ибупрофен']);
    expect(matched[0]?.name).toBe('Рисперидон');
    expect(matched[1]?.name).toBe('Домперидон');
  });

  it('merges explicit tool picks ahead of search history without duplicates', async () => {
    const history: readonly SearchHistoryEntry[] = [
      {
        id: 's1',
        query: 'Рисперидон',
        scope: 'all',
        createdAt: '2026-12-03T10:00:00Z',
        resultCount: 4,
        modeUsed: 'lexical',
      },
      {
        id: 's2',
        query: 'Домперидон',
        scope: 'all',
        createdAt: '2026-12-03T09:55:00Z',
        resultCount: 4,
        modeUsed: 'lexical',
      },
    ];
    localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(history));
    recordRecentDrug({ name: 'Варфарин', slug: 'варфарин' });
    recordRecentDrug({ name: 'Рисперидон', slug: 'рисперидон' });

    const merged = await loadMergedRecentDrugs();
    expect(merged.map((item) => item.slug)).toEqual(['рисперидон', 'варфарин', 'домперидон']);
  });

  it('preserves priority and metadata when merging multiple lists', () => {
    const merged = mergeRecentDrugs([
      [{ name: 'Варфарин' }],
      [
        { name: 'Варфарин', slug: 'варфарин' },
        { name: 'Ибупрофен', slug: 'ибупрофен' },
      ],
    ]);
    expect(merged).toEqual([
      { name: 'Варфарин', slug: 'варфарин' },
      { name: 'Ибупрофен', slug: 'ибупрофен' },
    ]);
  });
});
