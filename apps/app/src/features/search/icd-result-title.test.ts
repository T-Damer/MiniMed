import { describe, expect, it } from 'vitest';
import { icdResultTitle } from '@/features/search/icd-result-title';

describe('ICD-10 leaf result titles', () => {
  const metadata = {
    mkbCode: 'T42.4',
    sourceType: 'rls_mkb_reference',
    classificationPath: [
      {
        code: 'T42',
        title:
          'Отравление противосудорожными, седативными, снотворными и противопаркинсоническими средствами',
      },
      { code: 'T36-T50', title: 'Отравления лекарственными средствами' },
    ],
  };
  it('adds the poisoning event from the immediate rubric for both pointer and full record', () => {
    for (const sourceType of ['rls_mkb_reference', 'core_catalog_pointer']) {
      expect(icdResultTitle('T42.4 Бензодиазепинами, МКБ-10', { sourceType, metadata })).toBe(
        'T42.4 Отравление: бензодиазепинами',
      );
    }
    expect(
      icdResultTitle('T42.4 Отравление бензодиазепинами', {
        sourceType: 'rls_mkb_reference',
        metadata,
      }),
    ).toBe('T42.4 Отравление бензодиазепинами');
  });
  it('adds the rubric context to other dependent leaf titles without guessing missing source data', () => {
    expect(
      icdResultTitle('W01.0 Дом', {
        sourceType: 'rls_mkb_reference',
        metadata: { mkbCode: 'W01.0', classificationParentTitle: 'Падение на одном уровне' },
      }),
    ).toBe('W01.0 Падение на одном уровне — Дом');
    expect(
      icdResultTitle('T42.4 Бензодиазепинами', {
        sourceType: 'rls_mkb_reference',
        metadata: { mkbCode: 'T42.4' },
      }),
    ).toBe('T42.4 Бензодиазепинами');
    expect(
      icdResultTitle('Бензодиазепинами', {
        sourceType: 'medical_reference',
        metadata: { mkbCode: 'T42.4' },
      }),
    ).toBe('Бензодиазепинами');
  });
});
