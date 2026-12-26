import type {
  CompiledDrugCodebookPack,
  CompiledDrugForm,
  CompiledDrugRecord,
  CompiledIvProtocol,
  DrugCodebookDictionary,
  MedicalDocument,
} from '@localmed/contracts';
import { describe, expect, it } from 'vitest';
import { briefInstructionSections } from '@/features/medications/codebook/brief-instruction';

import {
  buildConditionTermDetail,
  buildTradeNameItems,
  classifyDrugFormCategory,
  cleanAndDedupeCodebookTerms,
  cleanCodebookLabel,
  computeChipRowClamp,
  describeConditionContext,
  extractInstructionListItems,
  filterConditionTerms,
  findDocumentSectionAnchor,
  findParentSectionAnchor,
  formatIvProtocolLine,
  formatReceptorAction,
  groupDrugForms,
  localizeRegimenIndication,
  matchKrLinksForIndication,
  mergeConditionLevels,
  previewClinicalItemText,
  resolveAvoidCombinations,
  safetyLevelFromCodebook,
  usableBriefText,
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

    expect(briefInstructionSections(doc, 'indications').map((section) => section.anchor)).toEqual([
      'sec-ind',
      'sec-contra',
    ]);
    expect(briefInstructionSections(doc, 'pk').map((section) => section.anchor)).toEqual([
      'sec-ind',
    ]);
    expect(briefInstructionSections(undefined, 'pk')).toEqual([]);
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

  it('clamps dosage-form chip rows to at most 2 rows and hides toggle when everything fits', () => {
    // 2 visual rows -> no overflow, no toggle
    const fits = computeChipRowClamp(
      [
        { top: 0, bottom: 28 },
        { top: 2, bottom: 28 },
        { top: 34, bottom: 62 },
        { top: 34, bottom: 62 },
      ],
      2,
    );
    expect(fits.overflows).toBe(false);
    expect(fits.rowCount).toBe(2);
    expect(fits.hiddenCount).toBe(0);
    expect(fits.cutoffHeight).toBeNull();

    // 4 visual rows (6 chips) -> clamps right under row 2, reporting 3 hidden chips
    const overflows = computeChipRowClamp(
      [
        { top: 0, bottom: 30 },
        { top: 0, bottom: 30 },
        { top: 36, bottom: 66 },
        { top: 72, bottom: 102 },
        { top: 72, bottom: 102 },
        { top: 108, bottom: 138 },
      ],
      2,
    );
    expect(overflows.overflows).toBe(true);
    expect(overflows.rowCount).toBe(4);
    expect(overflows.cutoffHeight).toBe(68);
    expect(overflows.hiddenCount).toBe(3);
    expect([...overflows.hiddenIndices]).toEqual([3, 4, 5]);
  });

  it('resolves incompatible combinations into complete ATC classes and clickable drugs without truncation', () => {
    const makeDrug = (slug: string, inn: string, atc: readonly string[]): CompiledDrugRecord =>
      ({
        slug,
        inn,
        atc,
        textbookGroups: [],
        officialGroups: [],
        tradeNames: [],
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
        forms: [],
        schemas: [],
        children: null,
        combinations: { avoid: [] },
        sourceDocIds: [],
      }) as unknown as CompiledDrugRecord;

    const samplePack = {
      schemaVersion: 1,
      builtAt: '2026-12-03T00:00:00Z',
      stats: {
        sourceRecords: 10,
        uniqueDrugs: 10,
        icd10CodesUsed: 1,
        icd11CodesUsed: 1,
        customConditions: 0,
        effectsCount: 0,
        receptorsCount: 0,
        textbookGroupsCount: 0,
      },
      dict: {
        icd10: { 'R00.1': 'Брадикардия неуточненная' },
        icd11: { 'MC81.1': 'Брадикардия неуточненная' },
        icd10To11: { 'R00.1': ['MC81.1'] },
        cond: {},
        eff: {},
        rec: {},
        mon: {},
        ant: {},
        grp: {},
        formDesc: {},
      },
      drugs: [
        makeDrug('прокаинамид', 'Прокаинамид', ['C01BA02']),
        makeDrug('дизопирамид', 'Дизопирамид', []),
        makeDrug('гидрохлоротиазид', 'Гидрохлоротиазид', ['C03AA03']),
        makeDrug('гидроксизин', 'Гидроксизин', ['N05BB01']),
        makeDrug('амиодарон', 'Амиодарон', ['C01BD01']),
        makeDrug('дофетилид', 'Дофетилид', []),
        makeDrug('кларитромицин', 'Кларитромицин', ['J01FA09']),
        makeDrug('эритромицин', 'Эритромицин', ['J01FA01']),
        makeDrug('кетоконазол', 'Кетоконазол', ['J02AB02']),
        makeDrug('итраконазол', 'Итраконазол', ['J02AC02']),
        makeDrug('флуконазол', 'Флуконазол', ['J02AC01']),
        makeDrug('саквинавир', 'Саквинавир', ['J05AE01']),
        makeDrug('фамотидин', 'Фамотидин', ['A02BA03']),
      ],
    } as unknown as CompiledDrugCodebookPack;

    const atcNames: Record<string, string> = {
      C01BA: 'Антиаритмические препараты, класс Ia',
      C01BD: 'Антиаритмические препараты, класс III',
      J02AC: 'Производные триазола и тетразола',
      J02AB: 'Производные имидазола',
      J01FA: 'Макролиды',
      J05AE: 'Ингибиторы ВИЧ-протеаз',
      A02BA: 'Блокаторы H2-гистаминовых рецепторов',
    };

    const resolved = resolveAvoidCombinations({
      terms: [
        // Cyrillic «А» inside «IА» + truncated «гидрох» + duplicate Latin «IA»
        {
          code: 'C30265',
          label: 'Антиаритмические средства класса IА (дизопирамид, гидрох',
        },
        {
          code: 'C30267',
          label: 'Антиаритмические препараты класса IA (дизопирамид, гидро',
        },
        // Class III with uniquely recoverable «дофет» -> Дофетилид
        {
          code: 'C30266',
          label: 'Антиаритмические препараты класса III (амиодарон, дофет',
        },
        // CYP3A4 inhibitors with Russian genitive inflections + recoverable «итраконаз»
        {
          code: 'C30243',
          label:
            'Пероральные формы кетоконазола, эритромицина и других мощных ингибиторов CYP3A4, удлиняющих QT (кларитромицин, итраконаз',
        },
        // Pure drug list with recoverable «саквина»
        {
          code: 'C30258',
          label: 'Итраконазол, флуконазол, саквина',
        },
        // Automatic match against atcNames title
        {
          code: 'C99999',
          label: 'Блокаторы H2-гистаминовых рецепторов',
        },
        // Pure ICD condition term
        {
          code: 'R00.1',
          label: 'Брадикардия неуточненная',
          icd10: 'R00.1',
          icd11: ['MC81.1'],
        },
      ],
      pack: samplePack,
      atcNames,
    });

    // Duplicate IA / IА entries collapsed into a single C01BA entry
    const classIaEntries = resolved.filter((r) => r.classes.some((c) => c.code === 'C01BA'));
    expect(classIaEntries).toHaveLength(1);
    const classIa = classIaEntries[0];
    expect(classIa?.title).not.toContain('…');
    expect(classIa?.title).not.toContain('гидрох');
    expect(classIa?.classes[0]?.drugs.map((d) => d.inn)).toEqual(['Прокаинамид']);
    // Ambiguous «гидрох» was NOT guessed as Гидрохлоротиазид; valid Дизопирамид was kept
    expect(classIa?.drugs.map((d) => d.inn)).toEqual(['Дизопирамид']);

    // Class III entry resolves C01BD + Амиодарон + recovered Дофетилид
    const classIii = resolved.find((r) => r.classes.some((c) => c.code === 'C01BD'));
    expect(classIii?.title).toBe('Антиаритмические препараты класса III');
    expect(classIii?.drugs.map((d) => d.inn)).toEqual(['Амиодарон', 'Дофетилид']);
    expect(classIii?.classes[0]?.drugs.map((d) => d.inn)).toEqual(['Амиодарон']);

    // CYP3A4 entry resolves all 4 ATC classes + inflected drugs + recovered Итраконазол
    const cyp = resolved.find((r) => r.classes.some((c) => c.code === 'J02AC'));
    expect(cyp?.classes.map((c) => c.code)).toEqual(['J02AC', 'J02AB', 'J01FA', 'J05AE']);
    expect(cyp?.drugs.map((d) => d.inn)).toEqual([
      'Кетоконазол',
      'Эритромицин',
      'Кларитромицин',
      'Итраконазол',
    ]);

    // Pure drug list recovers Саквинавир and never leaves truncated «саквина» in title
    const pureList = resolved.find((r) => r.key.startsWith('C30258'));
    expect(pureList?.title).toBe('Итраконазол, Флуконазол, Саквинавир');
    expect(pureList?.drugs.map((d) => d.inn)).toEqual(['Итраконазол', 'Флуконазол', 'Саквинавир']);

    // Automatic atcNames match for A02BA
    const h2 = resolved.find((r) => r.classes.some((c) => c.code === 'A02BA'));
    expect(h2?.classes[0]?.drugs.map((d) => d.inn)).toEqual(['Фамотидин']);

    // Pure ICD condition term stays a conditionTerm
    const brady = resolved.find((r) => r.conditionTerm?.icd10 === 'R00.1');
    expect(brady?.classes).toEqual([]);
    expect(brady?.drugs).toEqual([]);
    expect(brady?.conditionTerm?.label).toBe('Брадикардия неуточненная');

    // Never emit ellipsis truncation on any combination title
    for (const item of resolved) {
      expect(item.title).not.toMatch(/…|\.\.\./u);
    }
  });

  it('builds offline inline condition/ICD definition tooltip details with ICD-10 chapter and ICD-11 mapping', () => {
    const dict: DrugCodebookDictionary = {
      icd10: { 'R00.1': 'Брадикардия неуточненная', F20: 'Шизофрения' },
      icd11: { 'MC81.1': 'Брадикардия неуточненная', '6A20': 'Шизофрения' },
      icd10To11: { 'R00.1': ['MC81.1'], F20: ['6A20'] },
      cond: {},
      eff: {},
      rec: {},
      mon: {},
      ant: {},
      grp: {},
      formDesc: {},
    };

    const brady = buildConditionTermDetail({
      term: {
        code: 'R00.1',
        label: 'Брадикардия неуточненная',
        icd10: 'R00.1',
        icd11: ['MC81.1'],
      },
      dict,
      drugName: 'Домперидон',
      contextKind: 'avoid',
    });

    expect(brady.title).toBe('Брадикардия неуточненная');
    expect(brady.customNote).toBeUndefined();
    expect(brady.icd10).toEqual({
      code: 'R00.1',
      title: 'Брадикардия неуточненная',
      chapterRoman: 'XVIII',
      chapterTitle: 'Симптомы, признаки и отклонения от нормы',
    });
    expect(brady.icd11).toEqual([{ code: 'MC81.1', title: 'Брадикардия неуточненная' }]);
    expect(brady.definition).toContain('60 уд/мин');
    expect(brady.contextDescription).toContain('Домперидон');
    expect(brady.openIcdCode).toBe('R00.1');

    const schizo = buildConditionTermDetail({
      term: {
        code: 'F20',
        label: 'Лечение шизофрении у взрослых и детей с 13 лет',
        icd10: 'F20',
        icd11: ['6A20'],
      },
      dict,
      drugName: 'Рисперидон',
      contextKind: 'indications',
    });

    expect(schizo.title).toBe('Шизофрения');
    expect(schizo.customNote).toBe('Лечение шизофрении у взрослых и детей с 13 лет');
    expect(schizo.icd10?.chapterRoman).toBe('V');
    expect(schizo.definition).toContain('психическое расстройство');
  });

  it('keeps moderate clinical items whole and folds very long ones cleanly without mid-word or dangling preposition cuts', () => {
    const shortItem = 'Острый период ишемического инсульта (в составе комплексной терапии).';
    expect(previewClinicalItemText(shortItem)).toEqual({
      folded: false,
      preview: shortItem,
    });

    // Near threshold where a sentence cut leaves fewer than 100 hidden chars: show whole, no pointless «…».
    const nearThreshold =
      'Длинное клиническое показание для комплексной терапии хронических состояний и осложнений у взрослых и пожилых пациентов. Второе предложение с подробным описанием клинической ситуации и особенностей течения болезни у разных групп. Третье предложение уточняет показания в периоде реабилитации. Показано также в составе поддерживающей схемы при рецидивах у взрослых.';
    expect(nearThreshold.length).toBeGreaterThan(360);
    expect(previewClinicalItemText(nearThreshold).folded).toBe(false);

    // Lipopolysaccharide full indication (~1200 chars): folds at a clean sentence/word boundary
    // without dangling prepositions («в») or mid-word cuts («гинекологи», «тера…»).
    const lipo =
      'Лекарственный препарат показан взрослым, подросткам и детям в возрасте от 2 лет. Широкий спектр лечебно-профилактического действия лекарственного препарата Пирогенал обусловливает эффективность его использования как неспецифического средства при лечении различных заболеваний в хирургической, нейрохирургической, урологической, гинекологической, кожно-венерологической, терапевтической, психиатрической практике, офтальмологии, педиатрии, наркологии и т.д. Как пирогенный лекарственный препарат его применяют в случаях показания к пиротерапии (дерматовенерология, наркология, психиатрия).';
    const preview = previewClinicalItemText(lipo);
    expect(preview.folded).toBe(true);
    expect(preview.preview).not.toMatch(/\s[вксоуиа]…$/iu);
    expect(preview.preview).not.toContain('гинекологи…');
    expect(preview.preview.length).toBeGreaterThanOrEqual(160);
    expect(preview.preview.length).toBeLessThan(lipo.length - 100);
  });
});

it('distinguishes an antagonist and rejects clipped cautions without discarding short terms', () => {
  expect(formatReceptorAction('selective_antagonist').label).toBe('Антагонист');
  expect(usableBriefText('Боль')).toBe(true);
  expect(usableBriefText('Приём в первые')).toBe(false);
  expect(usableBriefText('Вождение (в первые дни')).toBe(false);
  expect(usableBriefText('Осторожность в первые дни')).toBe(true);
});
