import { describe, expect, it } from 'vitest';

import {
  lookupPediatricOffLabel,
  PEDIATRIC_OFF_LABEL_RECORDS,
} from '@/features/medication-safety/pediatric-off-label';

describe('pediatric off-label reference data', () => {
  it('resolves records by Russian/Latin INN and trade-name aliases', () => {
    const risp = lookupPediatricOffLabel('Рисполепт');
    expect(risp?.id).toBe('ped-offlabel-risperidone');
    expect(risp?.lowDoseRegimen).toMatch(/0,25/u);

    expect(lookupPediatricOffLabel('Sertraline')?.id).toBe('ped-offlabel-sertraline');
    expect(lookupPediatricOffLabel('Анаприлин')?.id).toBe('ped-offlabel-propranolol');
    expect(lookupPediatricOffLabel('Неизвестный препарат')).toBeNull();
  });

  it('retains draft status and explicit source provenance on every record', () => {
    expect(PEDIATRIC_OFF_LABEL_RECORDS.length).toBeGreaterThanOrEqual(10);
    for (const record of PEDIATRIC_OFF_LABEL_RECORDS) {
      expect(record.status).toBe('reference-draft');
      expect(record.sources.length).toBeGreaterThanOrEqual(2);
      expect(record.lowDoseRegimen.length).toBeGreaterThan(15);
      expect(record.monitoring.length).toBeGreaterThan(10);
    }
  });
});
