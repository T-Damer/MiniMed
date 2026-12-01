import { describe, expect, it } from 'vitest';

import { pediatricSummaryFromSafetyIndex } from '@/features/medication-safety/pediatric-catalog-summary';
import {
  createSafetyIndex,
  LIMIT_AGE_BELOW,
  ORIGIN_CONTRAINDICATIONS,
  packFlags,
  SAFETY_INDEX_SCHEMA_VERSION,
} from '@/features/medication-safety/safety-index';

describe('pediatricSummaryFromSafetyIndex', () => {
  const index = createSafetyIndex({
    schemaVersion: SAFETY_INDEX_SCHEMA_VERSION,
    basis: { modules: [] },
    modules: ['mod-1'],
    cards: ['ibuprofen', 'quetiapine'],
    documents: {
      'doc-ibu': {
        c: [0],
        m: 0,
        t: 'Ибупрофен',
        k: 0,
        s: 0,
        f: 'таблетки',
        p: 0,
        a: 1,
        n: 1,
        sec: [['1', 'abcdef01']],
        pl: [],
        ag: [
          [
            0,
            0,
            20,
            packFlags(0, ORIGIN_CONTRAINDICATIONS, 0),
            0,
            10,
            LIMIT_AGE_BELOW,
            0,
            Math.round(6 * 365.25),
          ],
        ],
      },
      'doc-quet': {
        c: [1],
        m: 0,
        t: 'Кветиапин',
        k: 0,
        s: 0,
        f: 'таблетки',
        p: 0,
        a: 1,
        n: 1,
        sec: [['1', 'abcdef02']],
        pl: [],
        ag: [
          [
            0,
            0,
            20,
            packFlags(0, ORIGIN_CONTRAINDICATIONS, 0),
            0,
            10,
            LIMIT_AGE_BELOW,
            0,
            Math.round(18 * 365.25),
          ],
        ],
      },
    },
  });

  it('derives permitted pediatric age and adult-only + off-label flags from SafetyIndex', () => {
    const ibu = pediatricSummaryFromSafetyIndex(index, 'esklp.mnn.ibuprofen', 'Ибупрофен');
    expect(ibu.status).toBe('allowed');
    expect(ibu.label).toBe('С 6 лет');

    const quet = pediatricSummaryFromSafetyIndex(index, 'esklp.mnn.quetiapine', 'Кветиапин');
    expect(quet.status).toBe('adult-only');
    expect(quet.label).toBe('18+');
    expect(quet.hasOffLabelPediatric).toBe(true);
  });
});
