import type { MedicalDocumentSummary, SearchResult, SearchResultGroup } from '@localmed/contracts';
import {
  collapseGroupsByTargetDocument,
  isRecommendationOrItsPointer,
  queryGroupRelevanceBoost,
  rankSearchGroupsByQuery,
} from '@localmed/core';
import { analyzeClinicalQuery } from '@localmed/search-lexical';
import { describe, expect, it } from 'vitest';

it('ranks the lookup subject above matches limited to patient age or sex', () => {
  for (const query of ['менингит у ребенка', 'энцефалит у взрослого', 'мужчина 60 лет пневмония']) {
    const subject = query.includes('менингит')
      ? 'Менингит'
      : query.includes('энцефалит')
        ? 'Энцефалит'
        : 'Пневмония';
    const ranked = rankSearchGroupsByQuery(
      [
        group('qualifier', 'Уход за ребенком и взрослым мужчиной', 100, [
          result('qualifier', 'Уход за ребенком и взрослым мужчиной', 'Уход за ребенком.', [
            subject,
          ]),
        ]),
        group('subject', subject, 0.1),
      ],
      query,
    );
    expect(ranked[0]?.documentId).toBe('subject');
  }
});

it('keeps explicit opposite-age sources below actual lookup subjects without penalizing neutral scope', () => {
  for (const [qualifier, matching, opposite] of [
    ['ребенка', 'детей', 'взрослых'],
    ['детей', 'детей', 'взрослых'],
    ['взрослого', 'взрослых', 'детей'],
  ]) {
    const query = `Вирусный энцефалит у ${qualifier}`;
    const groups = [
      group('opposite', `Вирусный энцефалит у ${opposite}`, 100, [
        result('opposite', 'Рекомендации', query, ['энцефалит', qualifier ?? '']),
      ]),
      group('wrong-topic', `Травмы у ${matching}`, 200, [
        result('wrong-topic', 'Травмы', `Осмотр ${qualifier}`, ['вирусный', 'энцефалит']),
      ]),
      group('matching', `Вирусный энцефалит у ${matching}`, 0.1),
      group('generic', 'Вирусный энцефалит', 0.5),
      group('combined', 'Вирусный энцефалит у детей и взрослых', 0.3),
    ];
    const ranked = rankSearchGroupsByQuery(groups, query).map((entry) => entry.documentId);
    for (const compatible of ['generic', 'combined', 'matching']) {
      expect(ranked.indexOf(compatible)).toBeLessThan(ranked.indexOf('opposite'));
    }
    expect(ranked.indexOf('opposite')).toBeLessThan(ranked.indexOf('wrong-topic'));
    // Neither an unspecified nor a combined query declares a competing population.
    for (const neutralQuery of ['энцефалит', 'энцефалит у детей и взрослых']) {
      expect(
        rankSearchGroupsByQuery(groups.slice(0, 1).concat(groups.slice(2)), neutralQuery)[0]
          ?.documentId,
      ).toBe('opposite');
    }
  }
});

it('does not apply lookup population priority to clinical analysis', () => {
  const query = 'Вирусный энцефалит у ребенка';
  const groups = [
    group('adult', 'Вирусный энцефалит у взрослых', 100),
    group('child', 'Вирусный энцефалит у детей', 0.1),
  ];
  const { analysis } = analyzeClinicalQuery(query, []);
  expect(rankSearchGroupsByQuery(groups, query, [], analysis)[0]?.documentId).toBe('adult');
});

it('makes navigation aliases strict identities without promoting broad declared aliases', () => {
  const documents = [
    {
      id: 'classifier',
      sourceType: 'core_catalog_pointer',
      metadata: { navigationAliases: ['МКБ', 'МКБ-10'] },
    },
    { id: 'disease', sourceType: 'core_catalog_pointer', metadata: { declaredAliases: ['МКБ'] } },
  ] satisfies Pick<MedicalDocumentSummary, 'id' | 'sourceType' | 'metadata'>[];
  const groups = [
    group('incidental', 'Коды МКБ в документации', 10),
    group('disease', 'Мочекаменная болезнь', 0.1),
    group('classifier', 'Международная классификация болезней', 0.2),
  ];

  const ranked = rankSearchGroupsByQuery(groups, 'МКБ', documents);
  expect(ranked[0]?.documentId).toBe('classifier');
  expect(ranked.findIndex((entry) => entry.documentId === 'incidental')).toBeLessThan(
    ranked.findIndex((entry) => entry.documentId === 'disease'),
  );
  expect(rankSearchGroupsByQuery(groups, 'МКБ-10', documents)[0]?.documentId).toBe('classifier');
});

it('requires a positive symptom match before background words can promote a clinical result', () => {
  const query = 'апноэ у грудного ребенка на фоне вирусной инфекции';
  const { analysis } = analyzeClinicalQuery(query, []);
  const ranked = rankSearchGroupsByQuery(
    [
      group('background', 'Вирусная инфекция', 2, [
        result('background', 'Вирусная инфекция', 'Вирусная инфекция у грудного ребенка.', [
          'апноэ',
        ]),
      ]),
      group('symptom', 'Клиническая картина', 1, [
        result('symptom', 'Клиническая картина', 'Возможны эпизоды апноэ.'),
      ]),
    ],
    query,
    [],
    analysis,
  );
  expect(ranked[0]?.documentId).toBe('symptom');
});

it('prefers several clinical clues in one passage over a single symptom in a title', () => {
  const query = 'кашель высокая температура боль в груди у ребенка';
  const { analysis } = analyzeClinicalQuery(query, []);
  const ranked = rankSearchGroupsByQuery(
    [
      group('cough', 'Кашель', 1.5, [result('cough', 'Кашель', 'Кашель — симптом.')]),
      group('source', 'Клиническая картина', 1, [
        result(
          'source',
          'Клиническая картина',
          'Кашель, высокая температура и боль в груди у ребенка.',
        ),
      ]),
    ],
    query,
    [],
    analysis,
  );
  expect(ranked[0]?.documentId).toBe('source');
});

it('ranks broader positive-finding coverage above a high-score single-symptom match', () => {
  const query = 'кашель высокая температура боль в груди у ребенка';
  const { analysis } = analyzeClinicalQuery(query, []);
  const ranked = rankSearchGroupsByQuery(
    [
      group('single', 'Кашель', 100, [
        result('single', 'Кашель', 'Отмечается кашель.', ['кашель']),
      ]),
      group('multi', 'Клиническая картина', 0.1, [
        result(
          'multi',
          'Клиническая картина',
          'Боль в груди сочетается с высокой температурой и кашлем.',
          ['кашель', 'температура', 'боль', 'груди'],
        ),
      ]),
    ],
    query,
    [],
    analysis,
  );

  expect(ranked[0]?.documentId).toBe('multi');
});

it('uses positive measurement context when ordering clinical candidates', () => {
  const query = 'у ребенка сатурация 88 процентов — когда нужна госпитализация';
  const { analysis } = analyzeClinicalQuery(query, []);
  expect(analysis.clinicalContext?.positiveFindings).toEqual(
    expect.arrayContaining([expect.objectContaining({ kind: 'measurement' })]),
  );

  const ranked = rankSearchGroupsByQuery(
    [
      group('generic', 'Госпитализация детей', 100, [
        result('generic', 'Госпитализация детей', 'Общие организационные сведения.', []),
      ]),
      group('hypoxemia', 'Дыхательная недостаточность', 0.1, [
        result(
          'hypoxemia',
          'Дыхательная недостаточность',
          'Низкая сатурация требует оценки тяжести и маршрутизации.',
          ['сатурация'],
        ),
      ]),
    ],
    query,
    [],
    analysis,
  );

  expect(ranked[0]?.documentId).toBe('hypoxemia');
});

it('does not promote plant medicines for a chest pain query', () => {
  const ranked = rankSearchGroupsByQuery(
    [group('plant', 'ПОДОРОЖНИКА БОЛЬШОГО ЛИСТЬЯ', 0.9), group('clinical', 'Боль в груди', 1.1)],
    'кашель высокая температура боль в груди у ребенка',
    [
      document('plant', 'core_catalog_pointer', { catalogFamily: 'medication' }),
      document('clinical', 'medical_reference'),
    ],
  );
  expect(ranked[0]?.documentId).toBe('clinical');
});

it('does not give a title bonus to an explicitly absent finding', () => {
  const query = 'кашель без признаков пневмонии';
  const { analysis } = analyzeClinicalQuery(query, []);
  const ranked = rankSearchGroupsByQuery(
    [group('negative', 'Пневмония', 1.5), group('positive', 'Кашель', 1)],
    query,
    [],
    analysis,
  );
  expect(ranked[0]?.documentId).toBe('positive');
});

it('ranks the named condition above narrower variants and preserves short disease terms', () => {
  expect(
    rankSearchGroupsByQuery(
      [group('a', 'Острый гепатит А', 2), group('c', 'Острый гепатит С (ОГС) у взрослых', 1)],
      'документы по заболеванию острый гепатит С',
    )[0]?.documentId,
  ).toBe('c');
  expect(
    rankSearchGroupsByQuery(
      [group('child', 'Экзема у детей', 1.5), group('eczema', 'Экзема', 1)],
      'описание болезни Экзема',
    )[0]?.documentId,
  ).toBe('eczema');
  expect(
    rankSearchGroupsByQuery(
      [group('ulcer', 'Язвенная болезнь желудка', 1.5), group('cancer', 'Рак желудка', 1)],
      'описание болезни Рак желудка',
    )[0]?.documentId,
  ).toBe('cancer');
});

it('does not treat body weight as a clinical finding that outranks a named medicine', () => {
  const query = 'Цефтриаксон ребенку 3 лет вес 20 кг при пневмонии как второй антибиотик';
  const { analysis } = analyzeClinicalQuery(query, []);
  const ranked = rankSearchGroupsByQuery(
    [
      group('bronchiolitis', 'Бронхиолит', 0.35, [
        result('bronchiolitis', 'Бронхиолит', 'Дозу рассчитывают на массу тела ребенка.'),
      ]),
      group('ceftriaxone', 'Цефтриаксон', 0.56, [
        result('ceftriaxone', 'Цефтриаксон', 'Цефтриаксон, порошок для приготовления раствора.'),
      ]),
    ],
    query,
    [],
    analysis,
  );
  expect(ranked[0]?.documentId).toBe('ceftriaxone');
});

function result(
  documentId: string,
  title: string,
  snippet: string,
  matchedTerms: readonly string[] = ['парацетамол', 'суспензия'],
): SearchResult {
  return {
    chunkId: `${documentId}.chunk`,
    documentId,
    documentVersionId: `${documentId}.v1`,
    sectionId: `${documentId}.section`,
    anchor: 'registration-1',
    title,
    sectionPath: ['Регистрационные сведения'],
    snippet,
    highlightedRanges: [],
    lexicalScore: 1,
    semanticScore: null,
    finalScore: 1,
    matchedTerms,
    matchedBranches: [],
    sectionType: 'definition',
    category: 'overview',
  };
}

function group(
  documentId: string,
  title: string,
  bestScore: number,
  results: readonly SearchResult[] = [],
): SearchResultGroup {
  return {
    documentId,
    title,
    bestScore,
    categories: ['other'],
    results,
  };
}

function document(
  id: string,
  sourceType: string,
  metadata?: MedicalDocumentSummary['metadata'],
): MedicalDocumentSummary {
  return {
    id,
    title: id,
    shortTitle: null,
    sourceType,
    status: 'active',
    specialties: [],
    versionId: `${id}.v1`,
    versionLabel: '1',
    effectiveFrom: null,
    ...(metadata ? { metadata } : {}),
  };
}

describe('query-aware group ranking', () => {
  it('makes an exact title a hard invariant over stronger body-text evidence', () => {
    const query = 'Шкала депрессии Бека';
    const ranked = rankSearchGroupsByQuery(
      [
        group('body', 'Обзор психиатрических шкал', 100, [
          result(
            'body',
            'Обзор психиатрических шкал',
            'В тексте несколько раз упоминается шкала депрессии Бека.',
          ),
        ]),
        group('exact', 'Шкала депрессии Бека', 0.01),
      ],
      query,
    );

    expect(ranked[0]?.documentId).toBe('exact');
  });

  it('prefers an exact title over another document that declares the same surface as an alias', () => {
    const query = 'Ясперс';
    const ranked = rankSearchGroupsByQuery(
      [group('alias', 'Общая психопатология', 100), group('title', 'Ясперс', 0.01)],
      query,
      [
        document('alias', 'medical_reference', { declaredAliases: ['Ясперс'] }),
        document('title', 'medical_reference'),
      ],
    );

    expect(ranked[0]?.documentId).toBe('title');
  });

  it('does not promote generic legal titles above the requested health-group section', () => {
    const groups = [
      group('tuberculosis', 'Диспансерное наблюдение больных туберкулезом', 0.9),
      group('health', 'Группы здоровья взрослого населения — приказ № 404н', 0.72),
    ];
    for (const sourceType of ['regulatory_act_summary', 'medical_reference']) {
      const documents = groups.map((entry) =>
        document(entry.documentId, sourceType, { notLegalAdvice: true }),
      );
      expect(
        rankSearchGroupsByQuery(
          groups,
          'У взрослого пациента ХОБЛ и требуется диспансерное наблюдение. Какая группа здоровья?',
          documents,
        )[0]?.documentId,
      ).toBe('health');
    }
  });

  it('gives an explicit legal document number priority over generic wording matches', () => {
    const ranked = rankSearchGroupsByQuery(
      [
        group('preventive', 'Профилактические осмотры детей — приказ № 211н', 0.95),
        group('law', 'Охрана здоровья граждан — Федеральный закон № 323-ФЗ', 0.65),
      ],
      'Кто подписывает согласие ребенку по 323-ФЗ?',
    );

    expect(ranked.map((item) => item.documentId)).toEqual(['law', 'preventive']);
  });

  it('distinguishes a health-group question from a disability question with the same diagnosis', () => {
    const ranked = rankSearchGroupsByQuery(
      [
        group('disability', 'Критерии инвалидности для взрослых и детей', 0.9),
        group('health', 'Группы здоровья взрослого населения — приказ № 404н', 0.72),
      ],
      'Сахарный диабет 2 типа у взрослого. Какая группа здоровья?',
    );

    expect(ranked.map((item) => item.documentId)).toEqual(['health', 'disability']);
  });

  it('recognizes the colloquial profosmot wording as a preventive-exam request', () => {
    const ranked = rankSearchGroupsByQuery(
      [
        group('follow-up', 'Диспансерное наблюдение несовершеннолетних — приказ № 192н', 1.1),
        group('pediatrics', 'Порядок оказания помощи по профилю «Педиатрия»', 1.05),
        group(
          'preventive',
          'Профилактические медицинские осмотры несовершеннолетних — приказ № 211н',
          0.72,
        ),
      ],
      'Как провести детский профосмотр, если в медицинской организации нет нужного специалиста?',
    );

    expect(ranked.map((item) => item.documentId)).toEqual([
      'preventive',
      'follow-up',
      'pediatrics',
    ]);
  });

  it('demotes a superseded card when the query asks for the current order', () => {
    const ranked = rankSearchGroupsByQuery(
      [
        group('old', 'Порядок оказания педиатрической помощи — приказ № 366н (утратил силу)', 1.1),
        group(
          'current',
          'Порядок оказания медицинской помощи по профилю «Педиатрия» — приказ № 120н',
          0.75,
        ),
      ],
      'Какой действующий приказ устанавливает порядок оказания медицинской помощи по профилю педиатрия?',
    );

    expect(ranked.map((item) => item.documentId)).toEqual(['current', 'old']);
  });

  it('keeps the current act first for a plain clinical question and the old order first when it is named', () => {
    const groups = [
      group(
        'old',
        'Профилактические медицинские осмотры несовершеннолетних — приказ № 514н (утратил силу)',
        0.8,
      ),
      group(
        'current',
        'Профилактические медицинские осмотры несовершеннолетних — приказ № 211н',
        0.78,
      ),
    ];
    expect(
      rankSearchGroupsByQuery(groups, 'Какая группа здоровья у ребенка после профосмотра?').map(
        (item) => item.documentId,
      ),
    ).toEqual(['current', 'old']);
    expect(
      rankSearchGroupsByQuery(groups, 'Что говорит приказ 514н о группах здоровья?').map(
        (item) => item.documentId,
      ),
    ).toEqual(['old', 'current']);
  });

  it('keeps a historical redirect discoverable when the query asks about an obsolete order', () => {
    const ranked = rankSearchGroupsByQuery(
      [
        group('current', 'Экспертиза временной нетрудоспособности — приказ № 195н', 0.95),
        group('old', 'Экспертиза временной нетрудоспособности — приказ № 625н (утратил силу)', 0.5),
      ],
      'Приказ 625н утратил силу?',
    );

    expect(ranked.map((item) => item.documentId)).toEqual(['old', 'current']);
  });

  it('preserves the base order when titles have equal query relevance', () => {
    const ranked = rankSearchGroupsByQuery(
      [group('first', 'Первый документ', 0.8), group('second', 'Второй документ', 0.7)],
      'неуточненный вопрос',
    );

    expect(ranked.map((item) => item.documentId)).toEqual(['first', 'second']);
  });

  it('ranks the exact drug name above a similarly named drug that only mentions it in passing', () => {
    const ranked = rankSearchGroupsByQuery(
      [
        group('cefazolin', 'Цефазолин, порошок для приготовления раствора для инъекций', 1.4),
        group('ceftriaxone', 'Цефтриаксон, порошок для приготовления раствора для инъекций', 0.6),
      ],
      'Цефтриаксон',
    );

    expect(ranked.map((item) => item.documentId)).toEqual(['ceftriaxone', 'cefazolin']);
  });

  it('uses the ESKLP pointer as the canonical medication result unless a source is requested', () => {
    const groups = [
      group('instruction', 'Нурофен: инструкция', 3),
      group('registry', 'Нурофен: регистрационная карточка ГРЛС', 2.5),
      group('mnn', 'Нурофен · ИБУПРОФЕН', 0.4),
    ];
    const documents = [
      document('instruction', 'official_drug_instruction'),
      document('registry', 'official_registry_summary'),
      document('mnn', 'core_catalog_pointer', { catalogFamily: 'medication' }),
    ];

    expect(rankSearchGroupsByQuery(groups, 'нурофен', documents)[0]?.documentId).toBe('mnn');
    expect(rankSearchGroupsByQuery(groups, 'инструкция нурофен', documents)[0]?.documentId).toBe(
      'instruction',
    );
    expect(
      rankSearchGroupsByQuery(groups, 'регистрационный номер нурофен', documents)[0]?.documentId,
    ).toBe('registry');
  });

  it('ranks a dedicated paracetamol card above combinations and documents that only mention it', () => {
    const ranked = rankSearchGroupsByQuery(
      [
        group('pneumonia', 'Внебольничная пневмония у детей', 1.45),
        group('coldrex', 'Колдрекс ХотРем', 1.2),
        group('combo', 'Парацетамол + римантадин', 1.1),
        group('paracetamol', 'Парацетамол, таблетки 500 мг', 0.4),
      ],
      'Парацетамол',
    );

    expect(ranked[0]?.documentId).toBe('paracetamol');
    expect(ranked.map((item) => item.documentId).slice(0, 2)).toEqual(['paracetamol', 'combo']);
  });

  it('ranks the direct medication title above a combination when both have suspension evidence', () => {
    const ranked = rankSearchGroupsByQuery(
      [
        group('combination', 'ПАРАЦЕТАМОЛ+ФЕНИЛЭФРИН+ХЛОРФЕНАМИН', 1, [
          result(
            'combination',
            'ПАРАЦЕТАМОЛ+ФЕНИЛЭФРИН+ХЛОРФЕНАМИН',
            'Лекарственная форма: СУСПЕНЗИЯ ДЛЯ ПРИЕМА ВНУТРЬ.',
          ),
        ]),
        group('direct', 'ПАРАЦЕТАМОЛ', 0.4, [
          result('direct', 'ПАРАЦЕТАМОЛ', 'Лекарственная форма: СУСПЕНЗИЯ ДЛЯ ПРИЕМА ВНУТРЬ.'),
        ]),
      ],
      'ПАРАЦЕТАМОЛ СУСПЕНЗИЯ',
    );

    expect(ranked[0]?.documentId).toBe('direct');
  });

  it('does not mistake a presentation heading with a repeated MNN for a combination', () => {
    const ranked = rankSearchGroupsByQuery(
      [
        group('combination', 'ПАРАЦЕТАМОЛ+ХЛОРФЕНАМИН', 1.48),
        group('direct', 'ПАРАЦЕТАМОЛ СИРОП · ПАРАЦЕТАМОЛ', 0.4),
      ],
      'ПАРАЦЕТАМОЛ СИРОП',
    );

    expect(ranked[0]?.documentId).toBe('direct');
  });

  it('lets a specific title term beat a higher-scoring frequent body match', () => {
    const ranked = rankSearchGroupsByQuery(
      [
        group('pneumonia', 'Внебольничная пневмония у детей', 1.48),
        group('drug', 'Цефтриаксон — порошок для инъекций 1 г', 0.97),
      ],
      'Цефтриаксон ребенку 3 лет вес 20 кг при пневмонии как второй антибиотик',
    );

    expect(ranked.map((item) => item.documentId)).toEqual(['drug', 'pneumonia']);
  });

  it.each([
    'чем лечить пневмонию у ребенка если амоксициллин не помог',
    'ребенок получает амоксициллин второй день, улучшения нет — что пересмотреть',
    'нет эффекта от амоксициллина у ребенка с кашлем и высокой температурой',
    'улучшения нет на амоксициллине, что пересмотреть',
  ])('does not promote a failed prior medication over the condition card: %s', (query) => {
    const { analysis } = analyzeClinicalQuery(query, [
      {
        id: 'alias.amoxicillin',
        canonicalTerm: 'амоксициллин',
        alias: 'амоксициллин',
        category: 'medication',
        weight: 1,
      },
    ]);
    const ranked = rankSearchGroupsByQuery(
      [
        group('drug', 'Амоксициллин — таблетки 500 мг', 0.37),
        group('pneumonia', 'Внебольничная пневмония у детей', 0.84),
      ],
      query,
      [],
      analysis,
    );

    expect(ranked.map((item) => item.documentId)).toEqual(['pneumonia', 'drug']);
  });

  it('uses failed prior medication only as context inside a clinical recommendation', () => {
    const query =
      'ребенок с кашлем и высокой температурой получает амоксициллин второй день, улучшения нет — что пересмотреть';
    const { analysis } = analyzeClinicalQuery(query, [
      {
        id: 'alias.amoxicillin',
        canonicalTerm: 'амоксициллин',
        alias: 'амоксициллин',
        category: 'medication',
        weight: 1,
      },
    ]);
    const ranked = rankSearchGroupsByQuery(
      [
        group('bronchitis', 'Бронхит у детей', 1.4, [
          result(
            'bronchitis',
            'Лечение',
            'При бронхите антибактериальная терапия не назначается рутинно.',
            ['кашель', 'температура'],
          ),
        ]),
        group('pneumonia', 'Внебольничная пневмония у детей', 0.8, [
          result(
            'pneumonia',
            'Лечение',
            'Амоксициллин является препаратом выбора; при отсутствии ответа через 48–72 часа нужна повторная оценка.',
            ['кашель', 'температура'],
          ),
        ]),
        group('drug', 'Амоксициллин — таблетки 500 мг', 20, [
          result('drug', 'Амоксициллин', 'Инструкция по медицинскому применению амоксициллина.'),
        ]),
      ],
      query,
      [
        document('bronchitis', 'clinical_recommendation_summary'),
        document('pneumonia', 'clinical_recommendation_summary'),
        document('drug', 'official_drug_instruction'),
      ],
      analysis,
    );

    expect(ranked[0]?.documentId).toBe('pneumonia');
    expect(ranked.findIndex((item) => item.documentId === 'drug')).toBeGreaterThan(
      ranked.findIndex((item) => item.documentId === 'pneumonia'),
    );
  });

  it('does not hard-rank failed prior medication as broader clinical evidence', () => {
    const query =
      'ребенок с кашлем получает амоксициллин второй день, улучшения нет — что пересмотреть';
    const { analysis } = analyzeClinicalQuery(query, [
      {
        id: 'alias.amoxicillin',
        canonicalTerm: 'амоксициллин',
        alias: 'амоксициллин',
        category: 'medication',
        weight: 1,
      },
    ]);
    const ranked = rankSearchGroupsByQuery(
      [
        group('drug', 'Амоксициллин', 0.1, [
          result('drug', 'Амоксициллин', 'Амоксициллин. Кашель у ребенка.', [
            'амоксициллин',
            'кашель',
          ]),
        ]),
        group('condition', 'Клиническая картина', 1, [
          result('condition', 'Клиническая картина', 'Кашель у ребенка.', ['кашель']),
        ]),
      ],
      query,
      [],
      analysis,
    );

    expect(ranked[0]?.documentId).toBe('condition');
  });

  it('binds delayed treatment failure to the medication instead of a preceding disease term', () => {
    const query =
      'пневмония у ребенка, получает амоксициллин второй день, улучшения нет — что пересмотреть';
    const { analysis } = analyzeClinicalQuery(query, [
      {
        id: 'alias.amoxicillin',
        canonicalTerm: 'амоксициллин',
        alias: 'амоксициллин',
        category: 'medication',
        weight: 1,
      },
    ]);
    const ranked = rankSearchGroupsByQuery(
      [
        group('drug', 'Амоксициллин — таблетки 500 мг', 0.37),
        group('pneumonia', 'Пневмония у детей', 0.2),
      ],
      query,
      [],
      analysis,
    );

    expect(ranked[0]?.documentId).toBe('pneumonia');
  });

  it('does not classify a medication that helped as failed prior treatment', () => {
    const query = 'амоксициллин помог ребенку, как продолжить лечение';
    const { analysis } = analyzeClinicalQuery(query, [
      {
        id: 'alias.amoxicillin',
        canonicalTerm: 'амоксициллин',
        alias: 'амоксициллин',
        category: 'medication',
        weight: 1,
      },
    ]);
    const ranked = rankSearchGroupsByQuery(
      [
        group('drug', 'Амоксициллин — таблетки 500 мг', 0.37),
        group('pneumonia', 'Внебольничная пневмония у детей', 0.84),
      ],
      query,
      [],
      analysis,
    );

    expect(ranked[0]?.documentId).toBe('drug');
  });

  it('recognizes compact and hyphenated document numbers as the same reference', () => {
    expect(
      queryGroupRelevanceBoost(
        'Что говорит приказ 1122н о календаре прививок?',
        'Национальный календарь профилактических прививок — приказ № 1122н',
      ),
    ).toBeGreaterThanOrEqual(1);
    expect(
      queryGroupRelevanceBoost(
        'Отказ от прививки по 157-ФЗ',
        'Иммунопрофилактика — Федеральный закон № 157-ФЗ',
      ),
    ).toBeGreaterThanOrEqual(1);
  });
});

describe('collapseGroupsByTargetDocument', () => {
  it('keeps only the earliest occurrence of a resolved target identity', () => {
    const documentsById = new Map([
      [
        'core.catalog.pointer.reference.rls.mkb.node.j18-9',
        {
          id: 'core.catalog.pointer.reference.rls.mkb.node.j18-9',
          sourceType: 'core_catalog_pointer',
          metadata: { catalogFamily: 'reference', targetDocumentId: 'rls.mkb.node.j18-9' },
        },
      ],
      [
        'rls.mkb.node.j18-9',
        { id: 'rls.mkb.node.j18-9', sourceType: 'rls_mkb_reference', metadata: {} },
      ],
      [
        'rls.mkb.node.j18-1',
        { id: 'rls.mkb.node.j18-1', sourceType: 'rls_mkb_reference', metadata: {} },
      ],
      ['kr.rf.654_2', { id: 'kr.rf.654_2', sourceType: 'clinical_recommendation', metadata: {} }],
    ]);
    const groups = [
      group('rls.mkb.node.j18-9', 'J18.9', 3),
      group('core.catalog.pointer.reference.rls.mkb.node.j18-9', 'J18.9 · указатель', 2.9),
      group('rls.mkb.node.j18-1', 'J18.1', 2),
      group('kr.rf.654_2', 'Пневмония у взрослых', 1),
    ];

    const collapsed = collapseGroupsByTargetDocument(groups, documentsById);

    expect(collapsed.map((entry) => entry.documentId)).toEqual([
      'rls.mkb.node.j18-9',
      'rls.mkb.node.j18-1',
      'kr.rf.654_2',
    ]);
  });

  it('never removes the top-ranked group, even when it is itself a pointer', () => {
    const documentsById = new Map([
      [
        'pointer',
        {
          id: 'pointer',
          sourceType: 'core_catalog_pointer',
          metadata: { catalogFamily: 'reference', targetDocumentId: 'target' },
        },
      ],
      ['target', { id: 'target', sourceType: 'rls_mkb_reference', metadata: {} }],
    ]);
    const groups = [group('pointer', 'Указатель', 5), group('target', 'Полная запись', 1)];

    expect(collapseGroupsByTargetDocument(groups, documentsById)[0]?.documentId).toBe('pointer');
    expect(collapseGroupsByTargetDocument(groups, documentsById)).toHaveLength(1);
  });

  it('leaves unrelated groups and documents without a target untouched', () => {
    const documentsById = new Map([
      ['a', { id: 'a', sourceType: 'medical_reference', metadata: {} }],
      ['b', { id: 'b', sourceType: 'medical_reference', metadata: {} }],
    ]);
    const groups = [group('a', 'A', 2), group('b', 'B', 1)];

    expect(collapseGroupsByTargetDocument(groups, documentsById)).toEqual(groups);
  });

  it('does not conflate the unrelated terminology discovery/detail targetDocumentId with a catalog pointer target', () => {
    // The terminology discovery mechanism reuses the same metadata key for an edition-gated
    // discovery-to-detail relation; only a real core_catalog_pointer with a declared catalogFamily
    // stands for the document it names, so this pairing must never be collapsed by this pass.
    const documentsById = new Map([
      [
        'discovery.medical.term.mesh.M0000001',
        {
          id: 'discovery.medical.term.mesh.M0000001',
          sourceType: 'core_catalog_pointer',
          metadata: { pointerKind: 'terminology', targetDocumentId: 'medical.term.mesh.M0000001' },
        },
      ],
      [
        'medical.term.mesh.M0000001',
        { id: 'medical.term.mesh.M0000001', sourceType: 'medical_reference', metadata: {} },
      ],
    ]);
    const groups = [
      group('discovery.medical.term.mesh.M0000001', 'Discovery', 2),
      group('medical.term.mesh.M0000001', 'Detail', 1),
    ];

    expect(collapseGroupsByTargetDocument(groups, documentsById)).toEqual(groups);
  });

  describe('a reference monograph of the substance', () => {
    const documentsById = new Map([
      [
        'core.catalog.pointer.medication.esklp.mnn.амоксициллин-39ac',
        {
          id: 'core.catalog.pointer.medication.esklp.mnn.амоксициллин-39ac',
          sourceType: 'core_catalog_pointer',
          metadata: { catalogFamily: 'medication', targetDocumentId: 'esklp.mnn.амоксициллин' },
        },
      ],
      [
        'drug.allmed.8',
        {
          id: 'drug.allmed.8',
          sourceType: 'allmed_reference',
          metadata: { linkedMnnDocumentId: 'esklp.mnn.амоксициллин' },
        },
      ],
      [
        'drug.allmed.1977',
        {
          id: 'drug.allmed.1977',
          sourceType: 'allmed_reference',
          metadata: { linkedMnnDocumentId: 'esklp.mnn.парацетамол-фенилэфрин-фенирамин' },
        },
      ],
      [
        'core.catalog.pointer.medication.esklp.mnn.парацетамол-фенилэфрин-фенирамин-1',
        {
          id: 'core.catalog.pointer.medication.esklp.mnn.парацетамол-фенилэфрин-фенирамин-1',
          sourceType: 'core_catalog_pointer',
          metadata: {
            catalogFamily: 'medication',
            targetDocumentId: 'esklp.mnn.парацетамол-фенилэфрин-фенирамин',
          },
        },
      ],
    ]);

    it('is one result with the registry card of the same name, spelt in capitals there', () => {
      const groups = [
        group('core.catalog.pointer.medication.esklp.mnn.амоксициллин-39ac', 'АМОКСИЦИЛЛИН', 3),
        group('drug.allmed.8', 'Амоксициллин', 2),
      ];
      expect(collapseGroupsByTargetDocument(groups, documentsById).map((g) => g.title)).toEqual([
        'АМОКСИЦИЛЛИН',
      ]);
    });

    it('keeps a trade-name monograph beside its substance', () => {
      const groups = [
        group(
          'core.catalog.pointer.medication.esklp.mnn.парацетамол-фенилэфрин-фенирамин-1',
          'ПАРАЦЕТАМОЛ+ФЕНИЛЭФРИН+ФЕНИРАМИН',
          3,
        ),
        group('drug.allmed.1977', 'Терафлю', 2),
      ];
      expect(collapseGroupsByTargetDocument(groups, documentsById)).toEqual([
        { ...groups[0], targetDocumentId: 'esklp.mnn.парацетамол-фенилэфрин-фенирамин' },
        groups[1],
      ]);
    });

    it('keeps the monograph when the substance is not among the results', () => {
      const groups = [group('drug.allmed.8', 'Амоксициллин', 2)];
      expect(collapseGroupsByTargetDocument(groups, documentsById)).toEqual(groups);
    });
  });

  describe('duplicate trade-name medication cards', () => {
    const documentsById = new Map([
      [
        'drug.allmed.akineton-stub',
        {
          id: 'drug.allmed.akineton-stub',
          sourceType: 'allmed_reference',
          metadata: { linkedMnnDocumentId: 'esklp.mnn.бипериден', incomplete: true },
        },
      ],
      [
        'drug.allmed.akineton-2',
        {
          id: 'drug.allmed.akineton-2',
          sourceType: 'allmed_reference',
          metadata: { linkedMnnDocumentId: 'esklp.mnn.бипериден' },
        },
      ],
      [
        'grls.instruction.akineton',
        {
          id: 'grls.instruction.akineton',
          sourceType: 'official_drug_instruction',
          metadata: { linkedMnnDocumentId: 'esklp.mnn.бипериден' },
        },
      ],
      [
        'esklp.mnn.бипериден',
        {
          id: 'esklp.mnn.бипериден',
          sourceType: 'official_registry_summary',
          metadata: {},
        },
      ],
    ]);

    it('collapses trademark and dosage-form variants («Акинетон», «Акинетон®») and prefers the complete instruction', () => {
      const groups = [
        group('drug.allmed.akineton-stub', 'Акинетон®', 4, [
          result('drug.allmed.akineton-stub', 'Акинетон®', 'Краткая запись.'),
        ]),
        group('drug.allmed.akineton-2', 'Акинетон (таблетки)', 3.5, [
          result(
            'drug.allmed.akineton-2',
            'Акинетон (таблетки)',
            'Бипериден, антихолинергическое средство центрального действия для лечения паркинсонизма.',
          ),
        ]),
        group('grls.instruction.akineton', 'Акинетон', 3.2, [
          result(
            'grls.instruction.akineton',
            'Акинетон',
            'Показания к применению: болезнь Паркинсона, экстрапирамидные симптомы.',
          ),
        ]),
        group('esklp.mnn.бипериден', 'БИПЕРИДЕН', 2.8),
      ];

      const collapsed = collapseGroupsByTargetDocument(groups, documentsById);

      expect(collapsed.map((entry) => entry.documentId)).toEqual([
        'grls.instruction.akineton',
        'esklp.mnn.бипериден',
      ]);
    });

    it('collapses multiple single-INN GRLS/EAEU/manufacturer variants of «Изониазид» into one card while preserving combinations', () => {
      const izoniazidDocs = new Map<
        string,
        Pick<MedicalDocumentSummary, 'id' | 'title' | 'sourceType' | 'metadata'>
      >([
        [
          'esklp.mnn.izoniazid',
          {
            id: 'esklp.mnn.izoniazid',
            title: 'ИЗОНИАЗИД',
            sourceType: 'official_registry_summary',
            metadata: { contentMode: 'esklp-mnn', standardizedInn: 'ИЗОНИАЗИД' },
          },
        ],
        [
          'drug.rf.1.instruction',
          {
            id: 'drug.rf.1.instruction',
            title: 'Изониазид: инструкция по медицинскому применению',
            sourceType: 'official_drug_instruction',
            metadata: {
              inn: 'Изониазид',
              tradeName: 'Изониазид',
              documentKind: 'national-instruction',
            },
          },
        ],
        [
          'drug.rf.2.instruction',
          {
            id: 'drug.rf.2.instruction',
            title: 'Изониазид: листок-вкладыш',
            sourceType: 'official_drug_instruction',
            metadata: { inn: 'Изониазид', tradeName: 'Изониазид', documentKind: 'leaflet' },
          },
        ],
        [
          'drug.rf.3.instruction',
          {
            id: 'drug.rf.3.instruction',
            title: 'Изониазид-АКОС: общая характеристика лекарственного препарата (ОХЛП)',
            sourceType: 'official_drug_instruction',
            metadata: { inn: 'Изониазид', tradeName: 'Изониазид-АКОС', documentKind: 'ohlp' },
          },
        ],
        [
          'drug.rf.4.instruction',
          {
            id: 'drug.rf.4.instruction',
            title: 'Изониазид-Ферейн: инструкция по медицинскому применению',
            sourceType: 'official_drug_instruction',
            metadata: {
              inn: 'Изониазид',
              tradeName: 'Изониазид-Ферейн',
              documentKind: 'national-instruction',
            },
          },
        ],
        [
          'esklp.mnn.izoniazid-rifampicin',
          {
            id: 'esklp.mnn.izoniazid-rifampicin',
            title: 'ИЗОНИАЗИД + РИФАМПИЦИН',
            sourceType: 'official_registry_summary',
            metadata: {
              contentMode: 'esklp-mnn',
              standardizedInn: 'ИЗОНИАЗИД + РИФАМПИЦИН',
            },
          },
        ],
      ]);

      const groups = [
        group('drug.rf.1.instruction', 'Изониазид: инструкция по медицинскому применению', 9),
        group('drug.rf.2.instruction', 'Изониазид: листок-вкладыш', 8.5),
        group('esklp.mnn.izoniazid', 'ИЗОНИАЗИД', 8.2),
        group(
          'drug.rf.3.instruction',
          'Изониазид-АКОС: общая характеристика лекарственного препарата (ОХЛП)',
          7.5,
        ),
        group(
          'drug.rf.4.instruction',
          'Изониазид-Ферейн: инструкция по медицинскому применению',
          7.1,
        ),
        group('esklp.mnn.izoniazid-rifampicin', 'ИЗОНИАЗИД + РИФАМПИЦИН', 6.5),
      ];

      const collapsed = collapseGroupsByTargetDocument(groups, izoniazidDocs);
      expect(collapsed.map((entry) => entry.documentId)).toEqual([
        'esklp.mnn.izoniazid',
        'esklp.mnn.izoniazid-rifampicin',
      ]);
    });

    it('returns only the canonical INN when searching by INN, and trade name + INN when searching by trade name', () => {
      const risperidoneDocs = new Map([
        [
          'esklp.mnn.risperidon',
          {
            id: 'esklp.mnn.risperidon',
            title: 'РИСПЕРИДОН',
            sourceType: 'official_registry_summary',
            metadata: { contentMode: 'esklp-mnn', standardizedInn: 'РИСПЕРИДОН' },
          },
        ],
        [
          'drug.rf.torendo.instruction',
          {
            id: 'drug.rf.torendo.instruction',
            title: 'Торендо Ку-таб: инструкция по медицинскому применению',
            sourceType: 'official_drug_instruction',
            metadata: { inn: 'Рисперидон', tradeName: 'Торендо Ку-таб', documentKind: 'ohlp' },
          },
        ],
        [
          'drug.rf.rispolept.instruction',
          {
            id: 'drug.rf.rispolept.instruction',
            title: 'Рисполепт: инструкция по медицинскому применению',
            sourceType: 'official_drug_instruction',
            metadata: { inn: 'Рисперидон', tradeName: 'Рисполепт', documentKind: 'ohlp' },
          },
        ],
      ]);

      const innQueryGroups = [
        group('esklp.mnn.risperidon', 'РИСПЕРИДОН', 10),
        group('drug.rf.torendo.instruction', 'Торендо Ку-таб: инструкция', 8),
        group('drug.rf.rispolept.instruction', 'Рисполепт: инструкция', 7),
      ];
      expect(
        collapseGroupsByTargetDocument(innQueryGroups, risperidoneDocs, 'рисперидон').map(
          (entry) => entry.documentId,
        ),
      ).toEqual(['esklp.mnn.risperidon']);

      const tradeQueryGroups = [
        group('drug.rf.torendo.instruction', 'Торендо Ку-таб: инструкция', 10),
      ];
      expect(
        collapseGroupsByTargetDocument(tradeQueryGroups, risperidoneDocs, 'торендо').map(
          (entry) => entry.documentId,
        ),
      ).toEqual(['drug.rf.torendo.instruction', 'esklp.mnn.risperidon']);
    });
  });
});

it('ranks a verbatim source phrase above documents matching individual words in their titles', () => {
  const query = 'двигательной заторможенностью и нарушением мышления';
  const exact = group('source', 'Депрессия', 1, [
    result('source', 'Депрессия', `Расстройство проявляется ${query}.`),
  ]);
  const generic = group('other', 'Нарушения мышления и двигательной активности', 2, [
    result('other', 'Нарушения мышления', 'Иной текст.'),
  ]);
  expect(rankSearchGroupsByQuery([generic, exact], query)[0]?.documentId).toBe('source');
});

describe('isRecommendationOrItsPointer (roadmap item 12)', () => {
  const descriptor = (sourceType: string, metadata: Record<string, unknown> = {}) =>
    ({ id: 'd', title: 'Мигрень', shortTitle: null, sourceType, metadata }) as never;

  it('knows a recommendation and the core pointer to one', () => {
    expect(isRecommendationOrItsPointer(descriptor('clinical_recommendation'))).toBe(true);
    expect(isRecommendationOrItsPointer(descriptor('clinical_recommendation_summary'))).toBe(true);
    expect(
      isRecommendationOrItsPointer(
        descriptor('core_catalog_pointer', { catalogFamily: 'clinical' }),
      ),
    ).toBe(true);
  });

  it('does not take a reference article, its pointer or a missing document for one', () => {
    expect(isRecommendationOrItsPointer(descriptor('medical_reference'))).toBe(false);
    expect(
      isRecommendationOrItsPointer(
        descriptor('core_catalog_pointer', { catalogFamily: 'reference' }),
      ),
    ).toBe(false);
    expect(isRecommendationOrItsPointer(undefined)).toBe(false);
  });
});

it('promotes the actual INN pointer over linked monographs, brand instructions and a definition', () => {
  const target = 'esklp.mnn.мельдоний';
  const pointer = 'core.catalog.pointer.medication.meldonium';
  const documents = [
    {
      id: pointer,
      title: 'МЕЛЬДОНИЙ',
      sourceType: 'core_catalog_pointer',
      metadata: {
        catalogFamily: 'medication',
        targetDocumentId: target,
        standardizedInn: 'МЕЛЬДОНИЙ',
      },
    },
    {
      id: 'drug.allmed.1836',
      title: 'Мельдоний',
      sourceType: 'allmed_reference',
      metadata: { linkedMnnDocumentId: target },
    },
    {
      id: 'drug.allmed.896',
      title: 'Милдронат',
      sourceType: 'allmed_reference',
      metadata: { linkedMnnDocumentId: target },
    },
    {
      id: 'instruction',
      title: 'Милдронат: инструкция',
      sourceType: 'official_drug_instruction',
      metadata: { inn: ['Мельдоний'] },
    },
    {
      id: 'combination',
      title: 'Комбинация',
      sourceType: 'official_drug_instruction',
      metadata: { inn: ['Мельдоний', 'Другое вещество'] },
    },
    { id: 'reference', title: 'Мельдоний', sourceType: 'medical_reference', metadata: {} },
  ];
  const groups = documents
    .toSorted((a, b) => Number(a.id === pointer) - Number(b.id === pointer))
    .map((doc, index) => group(doc.id, doc.title, 10 - index));
  const found = collapseGroupsByTargetDocument(
    groups,
    new Map(documents.map((doc) => [doc.id, doc])),
    'Мельдоний',
  );
  expect(found.map((entry) => entry.documentId)).toEqual([pointer, 'combination', 'reference']);
  expect(found[0]?.results).toEqual(groups.at(-1)?.results);
});
