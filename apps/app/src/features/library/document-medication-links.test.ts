import type { MedicalDocumentSummary } from '@localmed/contracts';
import { describe, expect, it } from 'vitest';

import {
  buildDocumentLinkPhrases,
  buildMedicationLinkPhrases,
  createDocumentLinkMatcher,
  documentLinkMatcherFor,
  parseDocumentText,
  prepareDocumentLinkMatcher,
  segmentTextWithMedicationLinks,
} from '@/features/library/document-medication-links';

it('keeps extracted closing punctuation and opening brackets with their prose', () => {
  expect(parseDocumentText('Слово, слово, слово\n;\n\nSome sentence (\n\nexplanation).')).toEqual([
    { kind: 'paragraph', text: 'Слово, слово, слово;' },
    { kind: 'paragraph', text: 'Some sentence (explanation).' },
  ]);
  expect(parseDocumentText('• Сначала слово ;\n\n• Потом ( объяснение )')).toEqual([
    { kind: 'bullet', text: 'Сначала слово;' },
    { kind: 'bullet', text: 'Потом (объяснение)' },
  ]);
});

it('keeps reference prose searchable across source discretionary hyphens', () => {
  // The released «Рахит» article includes soft hyphens throughout this sentence.
  expect(
    parseDocumentText(
      'Диагноз устанавливается на основании выявления ла\u00adбо\u00adра\u00adтор\u00adных и рентгеноло\u00adги\u00adче\u00adских маркеров.',
    ),
  ).toEqual([
    {
      kind: 'paragraph',
      text: 'Диагноз устанавливается на основании выявления лабораторных и рентгенологических маркеров.',
    },
  ]);
});

it('keeps a percentage on the same line as its number', () => {
  expect(parseDocumentText('Распространённость варьировалась от 9,9 до 40,4 % [29].')).toEqual([
    { kind: 'paragraph', text: 'Распространённость варьировалась от 9,9 до 40,4\u00a0% [29].' },
  ]);
});

const medication = (
  id: string,
  title: string,
  shortTitle: string | null = null,
): MedicalDocumentSummary => ({
  id,
  title,
  shortTitle,
  sourceType: 'official_registry_summary',
  status: 'active',
  specialties: [],
  versionId: 'v1',
  versionLabel: 'registry',
  effectiveFrom: null,
});

const recommendation = (
  id: string,
  title: string,
  shortTitle: string | null = null,
): MedicalDocumentSummary => ({
  ...medication(id, title, shortTitle),
  sourceType: 'clinical_recommendation_summary',
});

describe('document-medication-links', () => {
  it('renders GFM tables between prose without losing values or surrounding text', () => {
    const blocks = parseDocumentText(
      'До таблицы.\n\n| Возраст | Мальчики |\n| --- | ---: |\n| 0–<1 года | 93–134 |\n\nПосле таблицы.',
    );
    expect(blocks.map((block) => block.kind)).toEqual(['paragraph', 'table', 'paragraph']);
    expect(blocks[1]).toMatchObject({
      kind: 'table',
      text: 'Возраст\nМальчики\n0–<1 года\n93–134',
      table: {
        rows: [
          {
            cells: [
              { text: 'Возраст', header: true },
              { text: 'Мальчики', header: true, align: 'right' },
            ],
          },
          {
            cells: [
              { text: '0–<1 года', header: false },
              { text: '93–134', header: false, align: 'right' },
            ],
          },
        ],
      },
    });
    expect(blocks[0]).toMatchObject({ text: 'До таблицы.' });
    expect(blocks[2]).toMatchObject({ text: 'После таблицы.' });
  });

  it('uses GFM escaping and ignores table-like text inside a fenced code block', () => {
    const table = '| Название | Значение |\n| :- | -: |\n| **A** \\| B | `1 < 2` |';
    expect(parseDocumentText(table)[0]).toMatchObject({
      kind: 'table',
      text: 'Название\nЗначение\nA | B\n1 < 2',
    });
    expect(
      parseDocumentText(`\u0060\u0060\u0060\n${table}\n\u0060\u0060\u0060`).some(
        (block) => block.kind === 'table',
      ),
    ).toBe(false);
  });

  it('does not turn a generic search alias into an unrelated syndrome link', () => {
    const matcher = createDocumentLinkMatcher(
      buildDocumentLinkPhrases([
        {
          ...recommendation(
            'kr.rf.154_4',
            'Острый коронарный синдром без подъема сегмента ST электрокардиограммы',
          ),
          metadata: { declaredAliases: ['острый коронарный синдром', 'ОКС', 'Синдром'] },
        },
      ]),
    );
    expect(matcher.segment('ПАС - периферический ангиодистонический синдром')).toEqual([
      { kind: 'text', value: 'ПАС - периферический ангиодистонический синдром' },
    ]);
  });

  it('rejects broader and symptom search aliases found in the vibration-disease document', () => {
    const examples = [
      ['Меланома кожи и слизистых оболочек', 'кожи'],
      ['Перемежающаяся хромота', 'ангиоспазм'],
      ['Аллергия на инсулин', 'лекарственная зависимость'],
      ['ACNES-синдром', 'Мононевропатия'],
      ['Другие виды недостаточности питания', 'физические перегрузки'],
    ] as const;
    const documents = examples.map(([title, alias], index) => ({
      ...recommendation(`source-${index}`, title),
      metadata: { declaredAliases: [alias] },
    }));
    const matcher = createDocumentLinkMatcher(buildDocumentLinkPhrases(documents));
    for (const [, value] of examples) {
      expect(matcher.segment(value)).toEqual([{ kind: 'text', value }]);
    }
    expect(matcher.segment(examples[0][0])[0]).toMatchObject({
      kind: 'link',
      documentId: 'source-0',
    });
  });

  it('keeps precise single-word names without linking a journal abbreviation to honey', () => {
    const matcher = createDocumentLinkMatcher(
      buildDocumentLinkPhrases([
        recommendation('arthrosis', 'Артроз'),
        medication('papaverine', 'ПАПАВЕРИН'),
        medication('honey', 'МЕД'),
      ]),
    );
    expect(matcher.segment('Мед. журнал')).toEqual([{ kind: 'text', value: 'Мед. журнал' }]);
    expect(
      matcher
        .segment('артроз, папаверин')
        .filter((item) => item.kind === 'link')
        .map((item) => item.documentId),
    ).toEqual(['arthrosis', 'papaverine']);
  });

  it('offers every meaning of МКБ and preserves the longer classification alias and source anchor', () => {
    const documents: MedicalDocumentSummary[] = [
      {
        ...recommendation('disease', 'Мочекаменная болезнь'),
        metadata: {
          navigationAliases: ['МКБ'],
          canonicalDefinition: {
            text: 'Определение из рекомендаций.',
            sourceDocumentId: 'disease',
            sourceAnchor: 'definition',
          },
        },
      },
      {
        ...recommendation('classification', 'Международная классификация болезней'),
        sourceType: 'medical_reference',
        metadata: { navigationAliases: ['МКБ', 'МКБ-10'] },
      },
    ];
    const matcher = createDocumentLinkMatcher(buildDocumentLinkPhrases(documents));
    const [ambiguous, , specific] = matcher.segment('МКБ и МКБ-10');
    expect(ambiguous?.kind).toBe('link');
    if (ambiguous?.kind !== 'link') throw new Error('Missing abbreviation link');
    expect(ambiguous.alternatives?.map((item) => item.documentId)).toEqual([
      'classification',
      'disease',
    ]);
    expect(ambiguous.alternatives?.[1]?.preview?.source).toMatchObject({
      documentId: 'disease',
      anchor: 'definition',
    });
    expect(specific).toMatchObject({ kind: 'link', value: 'МКБ-10', documentId: 'classification' });
    expect(specific?.kind === 'link' && specific.alternatives).toBeUndefined();
    const [other] = createDocumentLinkMatcher(
      buildDocumentLinkPhrases(documents, 'disease'),
    ).segment('МКБ');
    expect(other).toMatchObject({ kind: 'link', documentId: 'classification' });
  });

  it('leaves an external Markdown label intact for the URL renderer', () => {
    const matcher = createDocumentLinkMatcher([
      { phrase: 'ВИЧ', documentId: 'hiv', kind: 'document' },
    ]);
    const source = 'При [ВИЧ] (krasotaimedicina.ru/diseases/hiv)';
    expect(matcher.segment(source)).toEqual([{ kind: 'text', value: source }]);
  });

  it('offers one defined meaning for case variants of the same reference name', () => {
    const matcher = createDocumentLinkMatcher([
      { phrase: 'эпилепсия', documentId: 'empty', kind: 'document', title: 'эпилепсия' },
      {
        phrase: 'Эпилепсия',
        documentId: 'defined',
        kind: 'document',
        title: 'Эпилепсия',
        preview: { title: 'Эпилепсия', definition: 'Повторные приступы.' },
      },
    ]);
    expect(matcher.segment('эпилепсия')[0]).toMatchObject({
      kind: 'link',
      documentId: 'defined',
      preview: { definition: 'Повторные приступы.' },
    });
    const [link] = matcher.segment('эпилепсия');
    expect(link?.kind === 'link' && link.alternatives).toBeUndefined();
  });

  it('keeps a recommendation distinct from a definition with the same title', () => {
    const matcher = createDocumentLinkMatcher([
      { phrase: 'эпилепсия', documentId: 'definition', kind: 'document', title: 'Эпилепсия' },
      { phrase: 'эпилепсия', documentId: 'guideline', kind: 'recommendation', title: 'Эпилепсия' },
    ]);
    const [link] = matcher.segment('эпилепсия');
    expect(link?.kind === 'link' ? link.alternatives?.map((item) => item.documentId) : []).toEqual([
      'definition',
      'guideline',
    ]);
  });

  it('turns OCR bullets into list items without losing the text', () => {
    expect(
      parseDocumentText(
        'Введение • Рекомендуется #дексаметазон** (H02AB)\n\nдля лечения.\n\n• Наблюдать.',
      ),
    ).toEqual([
      { kind: 'paragraph', text: 'Введение' },
      {
        kind: 'bullet',
        text: 'Рекомендуется #дексаметазон** (H02AB) для лечения.',
      },
      { kind: 'bullet', text: 'Наблюдать.' },
    ]);
  });

  it('keeps numbered instructions as an ordered list', () => {
    expect(parseDocumentText('1. Первый шаг\n\n2. Второй шаг')).toEqual([
      { kind: 'ordered', ordinal: 1, text: 'Первый шаг' },
      { kind: 'ordered', ordinal: 2, text: 'Второй шаг' },
    ]);
  });

  it('keeps localizable reference illustrations as image blocks', () => {
    expect(
      parseDocumentText(
        'Описание заболевания.\n\n![Иллюстрация](https://www.krasotaimedicina.ru/upload/iblock/a/a.jpg)\n\n[Источник изображения](https://www.krasotaimedicina.ru/upload/iblock/a/a.jpg)',
      ),
    ).toEqual([
      { kind: 'paragraph', text: 'Описание заболевания.' },
      {
        kind: 'image',
        alt: 'Иллюстрация',
        source: 'https://www.krasotaimedicina.ru/upload/iblock/a/a.jpg',
      },
    ]);
  });

  it('recognizes PDF paragraphs that form an implicit list', () => {
    expect(
      parseDocumentText(
        'Медицинская помощь оказывается в следующих условиях:\n\nвне медицинской организации;\n\nамбулаторно;\n\nстационарно.',
      ),
    ).toEqual([
      { kind: 'paragraph', text: 'Медицинская помощь оказывается в следующих условиях:' },
      { kind: 'bullet', text: 'вне медицинской организации;' },
      { kind: 'bullet', text: 'амбулаторно;' },
      { kind: 'bullet', text: 'стационарно.' },
    ]);
  });

  it('uses PDF indentation to stop a list before the following paragraph', () => {
    expect(
      parseDocumentText('• Пункт начинается\n\nи продолжается.\n\nСледующий раздел', [
        { bbox: [100, 0, 0, 0] },
        { bbox: [120, 0, 0, 0] },
        { bbox: [80, 0, 0, 0] },
      ]),
    ).toEqual([
      { kind: 'bullet', text: 'Пункт начинается и продолжается.' },
      { kind: 'paragraph', text: 'Следующий раздел' },
    ]);
  });

  it('ends a list before a paragraph of its own: evidence lines, comments, text after it (FMT-AUDIT)', () => {
    expect(
      parseDocumentText(
        '- Рекомендуется исследование [2].\n\nУровень убедительности рекомендации C (уровень достоверности доказательств — 5)\n\nКомментарии: частота 1 раз в 3 месяца.\n\n- клиторную эписпадию\n- тотальную эписпадию.\n\nУ девочек принято различать:',
      ),
    ).toEqual([
      { kind: 'bullet', text: 'Рекомендуется исследование [2].' },
      {
        kind: 'paragraph',
        text: 'Уровень убедительности рекомендации C (уровень достоверности доказательств — 5)',
      },
      { kind: 'paragraph', text: 'Комментарии: частота 1 раз в 3 месяца.' },
      { kind: 'bullet', text: 'клиторную эписпадию' },
      { kind: 'bullet', text: 'тотальную эписпадию.' },
      { kind: 'paragraph', text: 'У девочек принято различать:' },
    ]);
  });

  it('reads dash items and lists the source ran into one line (FMT-AUDIT)', () => {
    expect(parseDocumentText('Симптомы:\n\n− гиперкальциемия;\n\n– жажда.')).toEqual([
      { kind: 'paragraph', text: 'Симптомы:' },
      { kind: 'bullet', text: 'гиперкальциемия;' },
      { kind: 'bullet', text: 'жажда.' },
    ]);
    expect(
      parseDocumentText(
        'Сообщите врачу, что: - у Вас аллергия; - нарушена функция почек; - Вы беременны.',
      ),
    ).toEqual([
      { kind: 'paragraph', text: 'Сообщите врачу, что:' },
      { kind: 'bullet', text: 'у Вас аллергия;' },
      { kind: 'bullet', text: 'нарушена функция почек;' },
      { kind: 'bullet', text: 'Вы беременны.' },
    ]);
    // One dash in a sentence is not a list.
    expect(parseDocumentText('Доза: - 5 мг в сутки.')).toEqual([
      { kind: 'paragraph', text: 'Доза: - 5 мг в сутки.' },
    ]);
  });

  it('draws table rows that lost their header as a table (FMT-AUDIT)', () => {
    const [continued] = parseDocumentText(
      '| Соматропин | раствор | 15 МЕ/мл |\n| Соматропин | лиофилизат |  |',
    );
    expect(continued).toMatchObject({ kind: 'table' });
    expect(
      continued?.kind === 'table' &&
        continued.table.rows.map((row) => row.cells.map((cell) => cell.text)),
    ).toEqual([
      ['Соматропин', 'раствор', '15 МЕ/мл'],
      ['Соматропин', 'лиофилизат', ''],
    ]);
    // A row the chunking cut keeps its cells under the right columns.
    const [cut] = parseDocumentText(
      'раствор | 15 МЕ/мл | ГЕНЕРИУМ |\n| Соматропин | раствор | 15 МЕ/мл | ГЕНЕРИУМ |\n| Итого |',
    );
    expect(
      cut?.kind === 'table' && cut.table.rows.map((row) => row.cells.map((cell) => cell.text)),
    ).toEqual([
      ['', 'раствор', '15 МЕ/мл', 'ГЕНЕРИУМ'],
      ['Соматропин', 'раствор', '15 МЕ/мл', 'ГЕНЕРИУМ'],
      ['Итого', '', '', ''],
    ]);
    expect(parseDocumentText('| Общее количество баллов |')).toEqual([
      { kind: 'paragraph', text: 'Общее количество баллов' },
    ]);
    const [glossary] = parseDocumentText('АтД | Атопический дерматит\nБА | Бронхиальная астма');
    expect(glossary?.kind === 'table' && glossary.table.rows.length).toBe(2);
    // A lone «a | b» line stays prose.
    expect(parseDocumentText('ClinGen | Clinical Genome Resource.')).toEqual([
      { kind: 'paragraph', text: 'ClinGen | Clinical Genome Resource.' },
    ]);
  });

  it('drops whole-line Markdown italics and quote marks (FMT-AUDIT)', () => {
    expect(parseDocumentText('*Источник: ВОЗ, 2023*\n\n> Примечание: до 6 месяцев.')).toEqual([
      { kind: 'paragraph', text: 'Источник: ВОЗ, 2023' },
      { kind: 'paragraph', text: 'Примечание: до 6 месяцев.' },
    ]);
  });

  it('mends a word a wrapped line cut when it joins the lines (FMT-AUDIT)', () => {
    expect(
      parseDocumentText(
        '• Риск сердечно-\n\nсосудистых осложнений и двух-\n\nили трёхкратного',
        [],
      ),
    ).toEqual([
      { kind: 'bullet', text: 'Риск сердечно-сосудистых осложнений и двух- или трёхкратного' },
    ]);
  });

  it('keeps a short sub-heading apart from the PDF paragraph after it (FMT-AUDIT)', () => {
    expect(
      parseDocumentText('Дети\n\nБезопасность у детей не установлена.\n\nДанные', [
        { bbox: [80, 0, 0, 0] },
        { bbox: [80, 0, 0, 0] },
        { bbox: [80, 0, 0, 0] },
      ]),
    ).toEqual([
      { kind: 'paragraph', text: 'Дети' },
      { kind: 'paragraph', text: 'Безопасность у детей не установлена.' },
      { kind: 'paragraph', text: 'Данные' },
    ]);
  });

  it('indexes INN phrases from installed medication cards', () => {
    const links = buildMedicationLinkPhrases([
      medication(
        'drug.rf.ceftriaxone.injection-1g',
        'Цефтриаксон — порошок 1 г',
        'Цефтриаксон 1 г',
      ),
    ]);

    expect(links.map((link) => link.phrase)).toEqual(['Цефтриаксон 1 г', 'Цефтриаксон']);
  });

  it('links medication mentions inside clinical text', () => {
    const links = buildMedicationLinkPhrases([
      medication('drug.rf.ceftriaxone.injection-1g', 'Цефтриаксон — порошок 1 г'),
    ]);
    const segments = segmentTextWithMedicationLinks(
      'При тяжёлом течении назначают цефтриаксон внутримышечно.',
      links,
    );

    expect(segments).toEqual([
      { kind: 'text', value: 'При тяжёлом течении назначают ' },
      {
        kind: 'link',
        value: 'цефтриаксон',
        documentId: 'drug.rf.ceftriaxone.injection-1g',
        linkKind: 'medication',
      },
      { kind: 'text', value: ' внутримышечно.' },
    ]);
  });

  it('keeps all medication targets while preferring a unique longer phrase', () => {
    const documents = [
      medication('drug.rf.paracetamol.tablet', 'Парацетамол 500 мг — таблетки', 'Парацетамол'),
      medication(
        'drug.rf.paracetamol.suspension',
        'парацетамол — суспензия 120 мг/5 мл',
        'ПАРАЦЕТАМОЛ',
      ),
    ];

    const forward = buildMedicationLinkPhrases(documents);
    const reverse = buildMedicationLinkPhrases([...documents].reverse());

    expect(forward.filter((link) => link.phrase === 'Парацетамол 500 мг')).toEqual([
      {
        phrase: 'Парацетамол 500 мг',
        documentId: 'drug.rf.paracetamol.tablet',
        kind: 'medication',
      },
    ]);
    expect(reverse).toEqual(forward);
    const [segment] = createDocumentLinkMatcher(forward).segment('Парацетамол');
    expect(segment?.kind).toBe('link');
    if (segment?.kind === 'link')
      expect(segment.alternatives?.map((item) => item.documentId).toSorted()).toEqual(
        documents.map((item) => item.id).toSorted(),
      );
  });

  it('indexes installed conditions and laws as cross-links', () => {
    const documents: MedicalDocumentSummary[] = [
      {
        ...medication('clinical.pneumonia', 'Клинические рекомендации — Пневмония у детей'),
        sourceType: 'clinical_recommendation_summary',
        shortTitle: 'Пневмония у детей',
      },
      {
        ...medication('law.323-fz', 'Федеральный закон № 323-ФЗ'),
        sourceType: 'regulatory_act',
        shortTitle: '323-ФЗ',
      },
    ];

    expect(buildDocumentLinkPhrases(documents).map((link) => link.phrase)).toEqual([
      'Федеральный закон № 323-ФЗ',
      'Пневмония у детей',
      '323-ФЗ',
    ]);

    const links = buildDocumentLinkPhrases(documents);
    expect(links.find((link) => link.documentId === 'law.323-fz')?.kind).toBe('document');
    expect(links.find((link) => link.documentId === 'clinical.pneumonia')?.kind).toBe(
      'recommendation',
    );
  });

  it('indexes bundled disease pointers by title and editorial aliases, not search expansions', () => {
    const pointer: MedicalDocumentSummary = {
      ...medication('core.catalog.pointer.clinical.kr.rf.1006_1', 'Острая ишемия конечностей'),
      sourceType: 'core_catalog_pointer',
      metadata: {
        entityType: 'disease',
        navigationAliases: ['ОИК'],
        declaredAliases: ['ишемия'],
        keywords: ['острая артериальная окклюзия'],
        canonicalDefinition: { text: 'Острое снижение кровотока в конечности.' },
      },
    };
    const preview = {
      title: 'Острая ишемия конечностей',
      definition: 'Острое снижение кровотока в конечности.',
    };

    expect(buildDocumentLinkPhrases([pointer])).toEqual([
      {
        phrase: 'Острая ишемия конечностей',
        documentId: pointer.id,
        kind: 'document',
        preview,
      },
      { phrase: 'ОИК', documentId: pointer.id, kind: 'document', preview },
    ]);
  });

  it('routes pointer aliases and definitions to an installed full document', () => {
    const full = recommendation('kr.rf.1006_1', 'Острая ишемия конечностей');
    const pointer: MedicalDocumentSummary = {
      ...medication('core.catalog.pointer.clinical.kr.rf.1006_1', 'Острая ишемия конечностей'),
      sourceType: 'core_catalog_pointer',
      metadata: {
        targetDocumentId: full.id,
        navigationAliases: ['ОИК'],
        canonicalDefinition: { text: 'Острое снижение кровотока в конечности.' },
      },
    };
    const preview = {
      title: 'Острая ишемия конечностей',
      definition: 'Острое снижение кровотока в конечности.',
    };

    expect(buildDocumentLinkPhrases([pointer, full])).toEqual([
      {
        phrase: 'Острая ишемия конечностей',
        documentId: full.id,
        kind: 'recommendation',
        preview,
      },
      { phrase: 'ОИК', documentId: full.id, kind: 'recommendation', preview },
    ]);
  });

  it('keeps all condition targets while preferring a unique longer phrase', () => {
    const documents: MedicalDocumentSummary[] = [
      recommendation(
        'condition-one',
        'Клинические рекомендации — Пневмония у детей тяжелая',
        'Пневмония у детей',
      ),
      {
        ...medication(
          'reference-one',
          'Пневмония у детей — медицинский справочник',
          'пневмония   у   детей',
        ),
        sourceType: 'medical_reference',
      },
    ];

    const forward = buildDocumentLinkPhrases(documents);
    const reverse = buildDocumentLinkPhrases([...documents].reverse());

    expect(forward.filter((link) => link.phrase === 'Пневмония у детей тяжелая')).toEqual([
      {
        phrase: 'Пневмония у детей тяжелая',
        documentId: 'condition-one',
        kind: 'recommendation',
      },
    ]);
    expect(reverse).toEqual(forward);
    const [segment] = createDocumentLinkMatcher(forward).segment('Пневмония у детей');
    expect(segment?.kind).toBe('link');
    if (segment?.kind === 'link')
      expect(segment.alternatives?.map((item) => item.documentId)).toEqual([
        'condition-one',
        'reference-one',
      ]);
  });

  it('does not link a recommendation to its own topic card or title', () => {
    const documents: MedicalDocumentSummary[] = [
      recommendation('kr.rf.281_3', 'Инфекция мочевых путей', 'ИМП'),
      recommendation('kr.rf.281_3.uti', 'Инфекция мочевых путей', 'ИМП у детей'),
      recommendation('clinical.pneumonia', 'Пневмония у детей', 'Пневмония у детей'),
    ];

    const links = buildDocumentLinkPhrases(documents, 'kr.rf.281_3');
    expect(links.map((link) => link.documentId)).toEqual(['clinical.pneumonia']);

    const segments = segmentTextWithMedicationLinks(
      'ИМП — инфекция мочевых путей. См. также пневмония у детей.',
      links,
    );
    expect(segments).toEqual([
      { kind: 'text', value: 'ИМП — инфекция мочевых путей. См. также ' },
      {
        kind: 'link',
        value: 'пневмония у детей',
        documentId: 'clinical.pneumonia',
        linkKind: 'recommendation',
      },
      { kind: 'text', value: '.' },
    ]);
  });

  it("excludes a reader's own document family from a shared matcher exactly as a rebuild would", () => {
    const documents: MedicalDocumentSummary[] = [
      recommendation('kr.rf.281_3', 'Инфекция мочевых путей', 'ИМП'),
      recommendation('kr.rf.281_3.uti', 'Инфекция мочевых путей', 'ИМП у детей'),
      recommendation('clinical.pneumonia', 'Пневмония у детей', 'Пневмония у детей'),
      recommendation('clinical.cystitis', 'Инфекция мочевых путей', 'Цистит'),
    ];
    const text = 'ИМП — инфекция мочевых путей. См. также пневмония у детей и цистит.';
    for (const current of ['kr.rf.281_3', 'clinical.pneumonia', undefined]) {
      const rebuilt = createDocumentLinkMatcher(buildDocumentLinkPhrases(documents, current));
      expect(documentLinkMatcherFor(documents, current).segment(text)).toEqual(
        rebuilt.segment(text),
      );
    }
    // The index is built once per list: the second reader gets a view of the same one.
    const first = documentLinkMatcherFor(documents, 'kr.rf.281_3');
    const second = documentLinkMatcherFor(documents, 'clinical.pneumonia');
    expect(first.segment(text)).not.toEqual(second.segment(text));
  });

  it('prepares the matcher of a list in slices and a reader then finds it ready', async () => {
    const documents: MedicalDocumentSummary[] = Array.from({ length: 3000 }, (_, index) =>
      recommendation(`clinical.item-${index}`, `Состояние номер ${index}`, `Синдром-${index}`),
    );
    documents.push(recommendation('clinical.pneumonia', 'Пневмония у детей', 'Пневмония у детей'));
    let yields = 0;
    await prepareDocumentLinkMatcher(documents, () => {
      yields += 1;
      return Promise.resolve();
    });
    // The work was handed back to the thread more than once, not done in one go.
    expect(yields).toBeGreaterThan(2);
    const text = 'Пневмония у детей и синдром-5 описаны.';
    const rebuilt = createDocumentLinkMatcher(buildDocumentLinkPhrases(documents));
    expect(documentLinkMatcherFor(documents).segment(text)).toEqual(rebuilt.segment(text));
    expect(
      documentLinkMatcherFor(documents)
        .segment(text)
        .filter((part) => part.kind === 'link'),
    ).toHaveLength(2);
    // Asking again does nothing.
    const before = yields;
    await prepareDocumentLinkMatcher(documents, () => {
      yields += 1;
      return Promise.resolve();
    });
    expect(yields).toBe(before);
  });

  it('stops preparing when a reader built the matcher first', async () => {
    const documents: MedicalDocumentSummary[] = Array.from({ length: 3000 }, (_, index) =>
      recommendation(`clinical.item-${index}`, `Состояние номер ${index}`, `Синдром-${index}`),
    );
    let built = false;
    await prepareDocumentLinkMatcher(documents, () => {
      if (!built) {
        built = true;
        documentLinkMatcherFor(documents);
      }
      return Promise.resolve();
    });
    expect(documentLinkMatcherFor(documents).segment('синдром-7').length).toBeGreaterThan(0);
  });

  it('does not link a phrase inside a longer word', () => {
    const segments = segmentTextWithMedicationLinks('цефтриаксонный раствор', [
      { phrase: 'цефтриаксон', documentId: 'drug.rf.ceftriaxone', kind: 'medication' },
    ]);
    expect(segments).toEqual([{ kind: 'text', value: 'цефтриаксонный раствор' }]);
  });

  it('matches flexible whitespace and ё/е', () => {
    const segments = segmentTextWithMedicationLinks('Пневмония   у   детёй.', [
      {
        phrase: 'Пневмония у детей',
        documentId: 'clinical.pneumonia',
        kind: 'recommendation',
      },
    ]);
    expect(segments).toEqual([
      {
        kind: 'link',
        value: 'Пневмония   у   детёй',
        documentId: 'clinical.pneumonia',
        linkKind: 'recommendation',
      },
      { kind: 'text', value: '.' },
    ]);
  });

  it('indexes a large phrase list without compiling a catalog-sized regex', () => {
    const links = Array.from({ length: 4000 }, (_, index) => ({
      phrase: `препарат-${index}`,
      documentId: `drug.rf.example-${index}`,
      kind: 'medication' as const,
    }));
    links[42] = {
      phrase: 'цефтриаксон',
      documentId: 'drug.rf.ceftriaxone.injection-1g',
      kind: 'medication',
    };

    const matcher = createDocumentLinkMatcher(links);

    const paragraphs = Array.from(
      { length: 350 },
      (_, index) =>
        `Раздел ${index + 1}. При тяжёлом течении назначают цефтриаксон внутримышечно. Контроль состояния обязателен.`,
    );

    // Every paragraph links the one phrase it names, to the right document, and nothing else:
    // correctness over the whole index, no wall-clock budget (it flakes on a loaded machine).
    let hits = 0;
    for (const paragraph of paragraphs) {
      const linked = matcher.segment(paragraph).filter((segment) => segment.kind === 'link');
      if (
        linked.length === 1 &&
        linked[0]?.kind === 'link' &&
        linked[0].documentId === 'drug.rf.ceftriaxone.injection-1g'
      ) {
        hits += 1;
      }
    }

    expect(hits).toBe(paragraphs.length);
  });
});

it('keeps exact definition source navigation when the source is installed', () => {
  const source = recommendation('kr.rf.source', 'Источник');
  const pointer: MedicalDocumentSummary = {
    ...recommendation('pointer', 'Термин'),
    sourceType: 'core_catalog_pointer',
    metadata: {
      targetDocumentId: source.id,
      canonicalDefinition: {
        text: 'Точная цитата.',
        sourceDocumentId: source.id,
        sourceAnchor: 'source/definition',
        sourceSectionTitle: 'Определение',
      },
    },
  };
  const link = buildDocumentLinkPhrases([pointer, source]).find((item) => item.phrase === 'Термин');
  expect(link?.preview?.source).toMatchObject({
    documentId: source.id,
    anchor: 'source/definition',
  });
  const missing = buildDocumentLinkPhrases([pointer])[0];
  expect(missing?.preview?.source?.documentId).toBe(pointer.id);
  expect(missing?.preview?.source?.anchor).toBe('source/definition');
});

describe('cells of a table held cell by cell', () => {
  it('stay cells, not prose glued across columns', () => {
    const text = 'Нарушения со стороны почек\n\nпозывы к\n\nмочеиспуска-\n\nЗадержка мочи';
    const spans = [
      { kind: 'paragraph', bbox: [85, 100, 500, 110] },
      { kind: 'table_candidate', bbox: [186, 120, 250, 130] },
      { kind: 'table_candidate', bbox: [186, 140, 250, 150] },
      { kind: 'table_candidate', bbox: [378, 140, 450, 150] },
    ];
    expect(parseDocumentText(text, spans)).toEqual([
      { kind: 'paragraph', text: 'Нарушения со стороны почек' },
      { kind: 'cell', text: 'позывы к', cells: ['позывы к'] },
      { kind: 'cell', text: 'мочеиспуска-', cells: ['мочеиспуска-'] },
      { kind: 'cell', text: 'Задержка мочи', cells: ['Задержка мочи'] },
    ]);
  });

  it('split a scanned row at « | » and leave the prose of the chunk prose', () => {
    const text = 'Таблица 6. Влияние на глюкуронизацию\n\nПрепараты, | Препараты, | Препараты';
    const spans = [{ kind: 'paragraph' }, { kind: 'table_candidate' }];
    expect(parseDocumentText(text, spans)).toEqual([
      { kind: 'paragraph', text: 'Таблица 6. Влияние на глюкуронизацию' },
      {
        kind: 'cell',
        text: 'Препараты, | Препараты, | Препараты',
        cells: ['Препараты,', 'Препараты,', 'Препараты'],
      },
    ]);
  });
});

it('keeps a flattened full-page extraction block as prose rather than a scan table', () => {
  const text = 'Текст инструкции без разделителей столбцов. '.repeat(16).trim();
  expect(parseDocumentText(text, [{ kind: 'table_candidate', bbox: [85, 56, 555, 718] }])).toEqual([
    { kind: 'paragraph', text },
  ]);
});

it('retains empty scan-table cells and GFM line breaks inside cells', () => {
  expect(parseDocumentText('A |  | C', [{ kind: 'table_candidate' }])[0]).toMatchObject({
    kind: 'cell',
    cells: ['A', '', 'C'],
  });
  const table = parseDocumentText('| A | B |\n| --- | --- |\n| One<br>Two | |')[0];
  expect(table).toMatchObject({
    kind: 'table',
    table: {
      rows: [
        { cells: [{ text: 'A' }, { text: 'B' }] },
        { cells: [{ text: 'One\nTwo' }, { text: '' }] },
      ],
    },
  });
});

it('links ambiguous acronym aliases only in uppercase', () => {
  const matcher = createDocumentLinkMatcher([
    { phrase: 'ваш', documentId: 'vas', kind: 'document' },
  ]);
  expect(matcher.segment('Ваш врач')).toEqual([{ kind: 'text', value: 'Ваш врач' }]);
  expect(matcher.segment('шкала ВАШ')).toMatchObject([
    { kind: 'text', value: 'шкала ' },
    { kind: 'link', value: 'ВАШ' },
  ]);
});
