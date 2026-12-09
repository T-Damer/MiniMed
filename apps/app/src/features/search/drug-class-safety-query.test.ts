import type { CompiledDrugCodebookPack } from '@localmed/contracts';
import { describe, expect, it } from 'vitest';

import {
  evaluateDrugClassSafety,
  parseDrugClassSafetyQuery,
} from '@/features/search/drug-class-safety-query';

describe('drug-class-safety-query', () => {
  it('parses neutral, allowed, contraindicated, and typo-ridden drug-class safety queries', () => {
    const neutral = parseDrugClassSafetyQuery('Антибиотики беременность');
    expect(neutral?.classLabel).toBe('Антибиотики');
    expect(neutral?.atcPrefixes).toEqual(['J01']);
    expect(neutral?.constraint).toBe('pregnancy');
    expect(neutral?.polarity).toBe('both');

    const allowed = parseDrugClassSafetyQuery('антибиотики можно при беременности');
    expect(allowed?.polarity).toBe('allowed');

    const contra = parseDrugClassSafetyQuery('антибиотики нельзя при беременности');
    expect(contra?.polarity).toBe('contraindicated');

    const typo = parseDrugClassSafetyQuery('антибеотики при беремености');
    expect(typo?.classLabel).toBe('Антибиотики');
    expect(typo?.constraint).toBe('pregnancy');
  });

  it('partitions antibiotics by pregnancy safety from the compiled codebook', () => {
    const pack = {
      schemaVersion: 1,
      builtAt: '2026-12-09',
      stats: {} as never,
      dict: {} as never,
      drugs: [
        {
          slug: 'amoksitsillin',
          inn: 'Амоксициллин',
          atc: ['J01CA04'],
          safety: { pregnancy: 'allowed' },
        },
        {
          slug: 'azitromitsin',
          inn: 'Азитромицин',
          atc: ['J01FA10'],
          safety: { pregnancy: 'caution' },
        },
        {
          slug: 'doksitsiklin',
          inn: 'Доксициклин',
          atc: ['J01AA02'],
          safety: { pregnancy: 'contraindicated', pregAvoidTri: [1, 2, 3] },
        },
        {
          slug: 'meldoniy',
          inn: 'Мельдоний',
          atc: ['C01EB22'],
          safety: { pregnancy: 'contraindicated' },
        },
      ],
    } as unknown as CompiledDrugCodebookPack;

    const parsed = parseDrugClassSafetyQuery('Антибиотики беременность');
    expect(parsed).not.toBeNull();
    if (!parsed) return;
    const res = evaluateDrugClassSafety(pack, parsed);
    expect(res.allowed.map((d) => d.inn)).toEqual(['Амоксициллин']);
    expect(res.caution.map((d) => d.inn)).toEqual(['Азитромицин']);
    expect(res.contraindicated.map((d) => d.inn)).toEqual(['Доксициклин']);
  });
});
