import { ContentModuleCatalogSchema } from '@localmed/contracts';
import { describe, expect, it, vi } from 'vitest';
import catalog from '@/features/modules/catalog.preview.json';
import { confirmBatchDownload } from '@/managers/download-upload-manager';

describe('batch consent', () => {
  it('asks once for the complete selection, including model bytes, and respects rejection', () => {
    const modules = ContentModuleCatalogSchema.parse(catalog)
      .modules.slice(0, 10)
      .map((module) => ({
        ...module,
        sizes: { ...module.sizes, downloadBytes: 1_000_000 },
      }));
    const confirm = vi.fn(() => false);
    expect(confirmBatchDownload(modules, confirm, 2_000_000)).toBe(false);
    expect(confirm).toHaveBeenCalledExactlyOnceWith('Скачать наборы (10) и модель поиска? 12 МБ.');
  });
});
