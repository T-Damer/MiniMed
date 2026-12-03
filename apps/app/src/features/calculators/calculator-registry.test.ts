import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  AVAILABLE_CALCULATORS,
  aggregateModuleDownloadView,
  CALCULATOR_REGISTRY,
  ECG_PHOTO_CALIPER_ID,
  findCalculator,
  getCalculatorRegistry,
  isCalculatorCatalogItem,
  registerDownloadedCalculator,
  searchCalculators,
} from '@/features/calculators/calculator-registry';
import type { AvailableCalculatorDefinition } from '@/features/calculators/calculator-types';
import { loadToolModuleRecords } from '@/features/calculators/tool-module-test-helpers';
import type { DownloadTask } from '@/features/downloads/download-queue';

function isAvailableClinicalCalculator(
  calculator: ReturnType<typeof getCalculatorRegistry>[number],
): calculator is AvailableCalculatorDefinition {
  return calculator.state === 'available' && calculator.clinical;
}

describe('calculator registry', () => {
  it('keeps bundled calculator identifiers and slugs unique', () => {
    const ids = CALCULATOR_REGISTRY.map((calculator) => calculator.id);
    const slugs = AVAILABLE_CALCULATORS.map((calculator) => calculator.slug);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(slugs).size).toBe(slugs.length);
    expect(ids).toEqual(['unit-conversion', 'ecg-photo-caliper']);
  });

  it('requires sources, population and limitations for downloaded clinical calculators', () => {
    for (const record of loadToolModuleRecords(['content/tool-modules/core-clinical.json'])) {
      if (record.kind !== 'calculator') continue;
      registerDownloadedCalculator(record);
    }
    const sourceIds = new Set(
      loadToolModuleRecords(['content/tool-modules/core-clinical.json']).map((record) => record.id),
    );
    const clinical = getCalculatorRegistry()
      .filter(isAvailableClinicalCalculator)
      .filter((entry) => sourceIds.has(entry.id));
    expect(clinical.length).toBeGreaterThanOrEqual(4);
    for (const calculator of clinical) {
      expect(calculator.sources.length).toBeGreaterThan(0);
      expect(calculator.population.trim().length).toBeGreaterThan(20);
      expect(calculator.limitations.length).toBeGreaterThan(0);
      expect(calculator.formula.trim().length).toBeGreaterThan(10);
      for (const source of calculator.sources) {
        expect(source.url).toMatch(/^https:\/\//u);
        expect(source.reviewedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/u);
      }
    }
  });

  it('finds unit-conversion by id and downloaded calculators after registration', () => {
    const record = loadToolModuleRecords(['content/tool-modules/core-clinical.json']).find(
      (candidate) =>
        candidate.kind === 'calculator' && candidate.slug === 'adult-egfr-ckd-epi-2021',
    );
    expect(record).toBeDefined();
    if (record) registerDownloadedCalculator(record);
    expect(findCalculator('unit-conversion')).toMatchObject({ state: 'available' });
    expect(findCalculator('adult-egfr-ckd-epi-2021')).toMatchObject({
      title: expect.stringContaining('CKD-EPI'),
    });
    // Both Schwartz equations answer the query: bedside CKiD 2009 and the Lyon variant.
    expect(searchCalculators('шварца').map((calculator) => calculator.id)).toEqual([
      'pediatric-egfr-schwartz-2009',
      'minimed.calculator.egfr-schwartz-lyon',
    ]);
    expect(findCalculator('missing-calculator')).toBeUndefined();
  });

  it('resolves a saved slug against the registry currently rendered by the history view', () => {
    const base = CALCULATOR_REGISTRY.find((calculator) => calculator.id === 'unit-conversion');
    if (!base || base.state !== 'available') throw new Error('Missing unit-conversion fixture.');
    const localRegistry = [
      {
        ...base,
        id: 'minimed.calculator.local-only',
        slug: 'pediatric-feeding-plan',
        title: 'Рацион и прикорм до 3 лет',
      },
    ];

    expect(findCalculator('pediatric-feeding-plan', localRegistry)?.title).toBe(
      'Рацион и прикорм до 3 лет',
    );
  });

  it('keeps ECG photo route directly resolvable while excluding it from the calculators catalog', () => {
    const byShortSlug = findCalculator('ecg');
    const byFullSlug = findCalculator(ECG_PHOTO_CALIPER_ID);
    expect(byShortSlug?.id).toBe(ECG_PHOTO_CALIPER_ID);
    expect(byFullSlug?.id).toBe(ECG_PHOTO_CALIPER_ID);
    if (!byFullSlug) throw new Error('Expected ECG photo caliper in registry.');
    expect(isCalculatorCatalogItem(byFullSlug)).toBe(false);

    const unitConversion = findCalculator('unit-conversion');
    if (!unitConversion) throw new Error('Expected unit-conversion in registry.');
    expect(isCalculatorCatalogItem(unitConversion)).toBe(true);
  });

  it('aggregates live download progress for single and multi-module calculator sections', () => {
    const makeQueueTask = (
      moduleId: string,
      state: DownloadTask['state'],
      downloadedBytes: number,
      totalBytes: number | null,
    ): DownloadTask => ({
      id: `module:${moduleId}@1.0.0`,
      kind: 'module',
      title: moduleId,
      state,
      downloadedBytes,
      totalBytes,
      completedFiles: null,
      totalFiles: null,
      attempt: 1,
      retryAt: null,
      errorMessage: null,
      canCancel: true,
      canRetry: false,
      updatedAt: 1,
    });

    const singleDownloading = aggregateModuleDownloadView({
      moduleIds: ['minimed.tools.cardiology.ru'],
      installedIds: new Set(),
      queueTasks: [makeQueueTask('minimed.tools.cardiology.ru', 'downloading', 420, 1000)],
      runtimeTasks: [],
      pendingModuleIds: new Set(),
      startingModuleIds: new Set(),
    });
    expect(singleDownloading).toEqual({ phase: 'downloading', fraction: 0.42, percent: 42 });

    const multiDownloading = aggregateModuleDownloadView({
      moduleIds: ['minimed.tools.core-clinical.ru', 'minimed.tools.pediatrics-growth.ru'],
      installedIds: new Set(['minimed.tools.core-clinical.ru']),
      queueTasks: [makeQueueTask('minimed.tools.pediatrics-growth.ru', 'downloading', 500, 1000)],
      runtimeTasks: [],
      pendingModuleIds: new Set(),
      startingModuleIds: new Set(),
    });
    expect(multiDownloading).toEqual({ phase: 'downloading', fraction: 0.75, percent: 75 });

    const starting = aggregateModuleDownloadView({
      moduleIds: ['minimed.tools.emergency.ru'],
      installedIds: new Set(),
      queueTasks: [],
      runtimeTasks: [],
      pendingModuleIds: new Set(),
      startingModuleIds: new Set(['minimed.tools.emergency.ru']),
    });
    expect(starting).toEqual({ phase: 'connecting', fraction: null, percent: null });
  });

  it('omits the clock glyph from RecentCalculatorsRow', () => {
    const source = readFileSync(
      resolve(process.cwd(), 'apps/app/src/features/calculators/RecentCalculatorsRow.tsx'),
      'utf8',
    );
    expect(source).not.toContain('name="clock"');
  });
});
