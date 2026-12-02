import type {
  CompiledDrugForm,
  CompiledDrugRecord,
  CompiledIvProtocol,
  MedicalDocument,
} from '@localmed/contracts';
import { describe, expect, it } from 'vitest';

import {
  buildTradeNameItems,
  classifyDrugFormCategory,
  cleanAndDedupeCodebookTerms,
  cleanCodebookLabel,
  describeConditionContext,
  extractInstructionListItems,
  filterConditionTerms,
  findDocumentSectionAnchor,
  findParentSectionAnchor,
  formatIvProtocolLine,
  groupDrugForms,
  localizeRegimenIndication,
  matchKrLinksForIndication,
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

  it('filters empty IV infusion protocols and humanizes diluent and rate codes', () => {
    const empty: CompiledIvProtocol = {
      dilSol: null,
      volMlMin: null,
      volMlMax: null,
      rateMin: null,
      rateMax: null,
      rateU: null,
      durMinM: null,
      durMaxM: null,
      device: null,
      rateDep: null,
    };
    expect(formatIvProtocolLine(empty)).toBeNull();

    const populated: CompiledIvProtocol = {
      dilSol: 'nacl_09',
      volMlMin: 120,
      volMlMax: 120,
      rateMin: 40,
      rateMax: 60,
      rateU: 'gtt_min',
      durMinM: 3,
      durMaxM: 5,
      device: 'drip',
      rateDep: 'dose',
    };
    expect(formatIvProtocolLine(populated)).toBe(
      'Растворитель: 0,9% NaCl · объём 120 мл · капельно · скорость 40–60 кап/мин · время 3–5 мин',
    );
  });

  it('cleans truncation artefacts and collapses prefix-duplicate codebook indications', () => {
    expect(cleanCodebookLabel('Острый период ишемического инсульта (в составе комплексной 1')).toBe(
      'Острый период ишемического инсульта (в составе комплексной…)',
    );
    expect(cleanCodebookLabel('предобморочное состояние)')).toBe('Предобморочное состояние');

    const deduped = cleanAndDedupeCodebookTerms([
      { code: 'C1', label: 'Восстановительный период ишемического и геморрагического ин' },
      { code: 'C2', label: 'Восстановительный период ишемического и геморрагического инсульта' },
      { code: 'C3', label: 'Черепно-мозговая травма' },
    ]);
    expect(deduped.map((t) => t.label)).toEqual([
      'Восстановительный период ишемического и геморрагического инсульта',
      'Черепно-мозговая травма',
    ]);
  });

  it('extracts full non-truncated indications & contraindications from official instruction with anchors', () => {
    const doc = {
      id: 'drug.citicoline.inst',
      title: 'Цитиколин',
      sourceType: 'official_drug_instruction',
      metadata: {},
      sections: [
        {
          id: 's1',
          anchor: 'sec-ind',
          title: 'Показания к применению',
          chunks: [
            {
              id: 'c1',
              anchor: 'chk-ind-1',
              originalText:
                '• Острый период ишемического инсульта (в составе комплексной терапии);\n• Восстановительный период ишемического и геморрагического инсультов.',
            },
          ],
        },
        {
          id: 's2',
          anchor: 'sec-contra',
          title: 'Противопоказания',
          chunks: [
            {
              id: 'c2',
              anchor: 'chk-contra-1',
              originalText:
                '- повышенная чувствительность к цитиколину;\n- выраженная ваготония (преобладание тонуса парасимпатической части вегетативной нервной системы).',
            },
          ],
        },
      ],
    } as unknown as MedicalDocument;

    expect(findDocumentSectionAnchor(doc, 'indications')).toBe('sec-ind');
    expect(findDocumentSectionAnchor(doc, 'contraindications')).toBe('sec-contra');

    const indItems = extractInstructionListItems(doc, 'indications');
    expect(indItems.map((i) => i.text)).toEqual([
      'Острый период ишемического инсульта (в составе комплексной терапии)',
      'Восстановительный период ишемического и геморрагического инсультов.',
    ]);
    expect(indItems[0]?.anchor).toBe('chk-ind-1');

    const contraItems = extractInstructionListItems(doc, 'contraindications');
    expect(contraItems.map((i) => i.text)).toEqual([
      'Повышенная чувствительность к цитиколину',
      'Выраженная ваготония (преобладание тонуса парасимпатической части вегетативной нервной системы).',
    ]);
  });

  it('matches relevant clinical recommendations (КР) to an indication by clinical stems', () => {
    const matched = matchKrLinksForIndication(
      'Острый период ишемического инсульта (в составе комплексной терапии)',
      [
        {
          pointerDocumentId: 'kr.stroke',
          targetDocumentId: 'kr.stroke.full',
          relationId: 'rel-1',
          recommendationTitle: 'Ишемический инсульт и транзиторная ишемическая атака',
          mnnDocumentId: 'esklp.mnn.цитиколин',
          inn: 'Цитиколин',
          ageGroups: ['adult'],
          evidenceQuote: 'Применяется в остром периоде.',
          sourceAnchor: 'sec-3',
        },
        {
          pointerDocumentId: 'kr.asthma',
          targetDocumentId: 'kr.asthma.full',
          relationId: 'rel-2',
          recommendationTitle: 'Бронхиальная астма',
          mnnDocumentId: 'esklp.mnn.цитиколин',
          inn: 'Цитиколин',
          ageGroups: ['adult'],
          evidenceQuote: '',
          sourceAnchor: '',
        },
      ],
      [],
    );
    expect(matched.map((m) => m.id)).toEqual(['kr.stroke']);
  });

  it('translates English regimen indication keys into Russian labels', () => {
    expect(localizeRegimenIndication('initial titration')).toBe('Стартовое титрование');
    expect(localizeRegimenIndication('maintenance')).toBe('Поддерживающая доза');
    expect(localizeRegimenIndication('adults_and_children_over_15')).toBe(
      'Взрослые и дети старше 15 лет',
    );
    expect(localizeRegimenIndication('children 6-12 years')).toBe('Дети 6–12 лет');
    expect(localizeRegimenIndication('children 6-12 months')).toBe('Дети 6–12 мес.');
    expect(localizeRegimenIndication('renal_impairment')).toBe('Почечная недостаточность');
    expect(
      localizeRegimenIndication('деменция альцгеймеровского типа умеренной и тяжелой степени'),
    ).toBe('Деменция альцгеймеровского типа умеренной и тяжелой степени');
  });

  it('provides concrete pregnancy/lactation context, trimester pills, and filters relevant codebook terms', () => {
    const pregTri = describeConditionContext('pregnancy', 'caution', {
      pregnancy: 'caution',
      pregAvoidTri: [1, 3],
    });
    expect(pregTri.trimesters).toEqual([
      { trimester: 1, label: 'I трим.', avoid: true },
      { trimester: 2, label: 'II трим.', avoid: false },
      { trimester: 3, label: 'III трим.', avoid: true },
    ]);
    expect(pregTri.explanation).toContain('I, III');
    expect(pregTri.packHint).toContain('полном наборе инструкций');

    const lacContra = describeConditionContext('lactation', 'contraindicated', {
      lactation: 'contraindicated',
    });
    expect(lacContra.explanation).toContain('грудное молоко');
    expect(lacContra.packHint).toContain('полном наборе инструкций');

    const filtered = filterConditionTerms(
      [
        { code: '1', label: 'Беременность (I триместр)' },
        { code: '2', label: 'Период грудного вскармливания' },
        { code: '3', label: 'Артериальная гипертензия' },
      ],
      'lactation',
    );
    expect(filtered.map((t) => t.label)).toEqual(['Период грудного вскармливания']);
  });

  it('resolves parent section anchor from chunk or section anchors', () => {
    const doc = {
      id: 'drug.test',
      title: 'Тест',
      sourceType: 'official_drug_instruction',
      metadata: {},
      sections: [
        {
          id: 's1',
          anchor: 'sec-preg',
          title: 'Беременность и лактация',
          chunks: [{ id: 'c1', anchor: 'chk-preg-1', originalText: 'Противопоказано.' }],
        },
      ],
    } as unknown as MedicalDocument;

    expect(findParentSectionAnchor(doc, 'chk-preg-1')).toBe('sec-preg');
    expect(findParentSectionAnchor(doc, 'sec-preg')).toBe('sec-preg');
    expect(findParentSectionAnchor(doc, 'unknown-anchor')).toBeNull();
  });
});
