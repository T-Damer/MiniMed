import type { CompiledDrugForm, CompiledDrugRecord } from '@localmed/contracts';
import { describe, expect, it } from 'vitest';

import {
  buildTradeNameItems,
  classifyDrugFormCategory,
  groupDrugForms,
  mergeConditionLevels,
  safetyLevelFromCodebook,
} from '@/features/medications/codebook/drug-unified-model';

const makeForm = (
  form: string,
  route: string,
  extra?: Partial<CompiledDrugForm>,
): CompiledDrugForm => ({
  form,
  route,
  strengths: extra?.strengths ?? ['200 мг'],
  regimens: extra?.regimens ?? [],
  sourceDocIds: ['doc.1'],
  ...extra,
});

describe('drug-unified-model', () => {
  it('groups dosage forms into distinct clinical paragraphs and deduplicates ESKLP fallbacks', () => {
    const compiled = [
      makeForm('таблетки покрытые оболочкой', 'oral', { strengths: ['200 мг', '400 мг'] }),
      makeForm('порошок для приготовления суспензии', 'oral', { strengths: ['100 мг'] }),
      makeForm('гель для наружного применения', 'topical', { strengths: ['5%'] }),
      makeForm('раствор для инъекций', 'iv', { strengths: ['5 мг/мл'] }),
    ];
    // Duplicate ESKLP strings for already-covered categories must NOT duplicate entries.
    const groups = groupDrugForms(compiled, [
      'таблетки, покрытые плёночной оболочкой',
      'капсулы',
      'гель наружный',
    ]);
    expect(groups.map((g) => g.id)).toEqual([
      'tablets',
      'capsules',
      'solutions',
      'powders',
      'topical',
    ]);
    expect(groups.find((g) => g.id === 'tablets')?.items).toHaveLength(1);
    expect(groups.find((g) => g.id === 'capsules')?.items).toHaveLength(1);
  });

  it('classifies injection powders under solutions rather than oral powders', () => {
    expect(classifyDrugFormCategory('порошок для приготовления раствора для инъекций', 'iv')).toBe(
      'solutions',
    );
    expect(classifyDrugFormCategory('порошок для приёма внутрь', 'oral')).toBe('powders');
  });

  it('filters out trade names identical to the canonical INN and promotes highlighted brand', () => {
    const compiled = {
      slug: 'ibuprofen',
      inn: 'Ибупрофен',
      atc: ['M01AE01'],
      textbookGroups: [],
      officialGroups: [],
      tradeNames: ['Ибупрофен', 'Ибупрофен (для приёма внутрь)', 'Нурофен', 'МИГ 400', 'Бруфен'],
      aliases: [],
      safety: {},
      effects: [],
      targets: [],
      pk: null,
      indications: [],
      contraindications: [],
      caution: [],
      adverse: [],
      redFlags: [],
      monitoring: [],
      antidotes: [],
      forms: [
        makeForm('таблетки', 'oral', {
          variantTag: 'Экспресс',
          tradeNames: ['Нурофен'],
          strengths: ['200 мг', '400 мг'],
        }),
      ],
      schemas: [],
      children: null,
      combinations: { avoid: [] },
      sourceDocIds: ['doc.1'],
    } as unknown as CompiledDrugRecord;

    const items = buildTradeNameItems({
      inn: 'Ибупрофен',
      compiledDrug: compiled,
      highlightedTradeName: 'МИГ 400',
    });

    expect(items.map((i) => i.name)).toEqual(['МИГ 400', 'Нурофен', 'Бруфен']);
    expect(items[0]?.highlighted).toBe(true);
    expect(items[1]?.variantTags).toEqual(['Экспресс']);
  });

  it('derives safety levels from CompiledDrugSafety and prefers full instruction when known', () => {
    const safety = {
      pregnancy: 'caution',
      pregAvoidTri: [1, 2, 3],
      lactation: 'avoid',
      renalRedEgfr: 30,
      hepaticCpContra: 'C',
      minAgeY: 6,
      driving: 'caution',
    };
    expect(safetyLevelFromCodebook(safety, 'pregnancy')).toBe('contraindicated');
    expect(safetyLevelFromCodebook(safety, 'lactation')).toBe('contraindicated');
    expect(safetyLevelFromCodebook(safety, 'kidney')).toBe('caution');
    expect(safetyLevelFromCodebook(safety, 'liver')).toBe('contraindicated');
    expect(safetyLevelFromCodebook(safety, 'children')).toBe('caution');
    expect(mergeConditionLevels('unknown', 'caution')).toBe('caution');
    expect(mergeConditionLevels('contraindicated', 'caution')).toBe('contraindicated');
  });
});
