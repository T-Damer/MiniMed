import { describe, expect, it } from 'vitest';
import { getAssessmentCatalog } from '@/features/assessments/assessment-catalog';
import {
  CUSTOM_CALCULATOR,
  CUSTOM_QUESTIONNAIRE,
  matchingCatalogTools,
  matchingCatalogToolsSliced,
  queryAsksForTool,
  SETTINGS_SEARCH_RESULT,
  searchCatalogSections,
  searchCatalogSectionsSliced,
  searchCatalogTools,
  toolsFollowResults,
} from '@/features/search/searchCatalog';

describe('official forms in a search (S2)', () => {
  it('matches the same tools in slices, and abandons superseded queries', async () => {
    const tools = searchCatalogTools();
    const controller = new AbortController();
    for (const query of ['070/у', 'шкала Апгар', '!!!', '']) {
      expect(
        await matchingCatalogToolsSliced(tools, 'all', undefined, query, controller.signal),
      ).toEqual(matchingCatalogTools(tools, 'all', undefined, query));
    }
    controller.abort();
    expect(
      await matchingCatalogToolsSliced(tools, 'all', undefined, '070', controller.signal),
    ).toEqual([]);
  });

  it('finds a form by its number and opens the filling screen', () => {
    const tools = searchCatalogTools();
    for (const query of ['070/у', '070', 'форма 070/у', '070у']) {
      const forms = matchingCatalogTools(tools, 'all', undefined, query).filter((entry) =>
        entry.id.startsWith('ru.'),
      );
      expect(forms.map((entry) => entry.href)).toEqual(['#/notes/forms/ru.minzdrav.274n.070u']);
      expect(forms[0]?.title).toBe(
        'Форма № 070/у — Справка для получения путевки на санаторно-курортное лечение',
      );
    }
  });

  it('keeps forms out of the sections and of an empty query', () => {
    const tools = searchCatalogTools();
    expect(tools.some((entry) => entry.group === 'forms')).toBe(false);
    expect(
      matchingCatalogTools(tools, 'all', undefined, '').some((entry) => entry.group === 'forms'),
    ).toBe(false);
    expect(
      matchingCatalogTools(tools, 'calculators', undefined, '070').some(
        (entry) => entry.group === 'forms',
      ),
    ).toBe(false);
  });
});

describe('tools after the documents (S5)', () => {
  const tools = searchCatalogTools();
  const matches = (query: string) => matchingCatalogTools(tools, 'all', undefined, query);

  it('lets a bare disease name lead with its article, not with a scale that mentions it', () => {
    expect(queryAsksForTool('Депрессия')).toBe(false);
    expect(toolsFollowResults('Депрессия', matches('Депрессия'))).toBe(true);
  });

  it('keeps tools first when the query asks for one or names one', () => {
    expect(toolsFollowResults('шкала депрессии', matches('шкала депрессии'))).toBe(false);
    expect(toolsFollowResults('070/у', matches('070/у'))).toBe(false);
    expect(toolsFollowResults('шкала Апгар', matches('шкала Апгар'))).toBe(false);
    expect(toolsFollowResults('Апгар', matches('Апгар'))).toBe(false);
    expect(toolsFollowResults('', matches(''))).toBe(false);
  });

  it('puts the calculators that mention a drug behind the drug card (SRCH1)', () => {
    // «Апгар» names a scale: it leads. A drug name that a calculator also names does not.
    const naming = matches('Апгар');
    expect(toolsFollowResults('Апгар', naming, false)).toBe(false);
    expect(toolsFollowResults('Апгар', naming, true)).toBe(true);
    // A query that asks for a tool still leads with it, whatever the first result is.
    expect(toolsFollowResults('шкала Апгар', matches('шкала Апгар'), true)).toBe(false);
    expect(toolsFollowResults('', matches(''), true)).toBe(false);
  });
});

describe('unified tool catalog', () => {
  it('counts real tools and keeps the creation action searchable within subsections', () => {
    const tools = searchCatalogTools();
    const assessments = searchCatalogSections([], tools).find(
      (section) => section.id === 'assessments',
    );
    expect(assessments?.count).toBe(getAssessmentCatalog().length);
    expect(assessments?.groups.reduce((count, group) => count + group.count, 0)).toBe(
      assessments?.count,
    );
    const matches = matchingCatalogTools(tools, 'assessments', 'pediatrics', 'создать свое');
    expect(matches.map((entry) => entry.href)).toEqual(['#/assessments/mine/new']);
    expect(
      matchingCatalogTools(tools, 'calculators', undefined, 'создать свое').map(
        (entry) => entry.href,
      ),
    ).toEqual(['#/calculators/mine/new']);
  });
  it('offers the create-your-own calculator card in the calculators list and in a search', () => {
    const tools = searchCatalogTools();
    const calculators = matchingCatalogTools(tools, 'calculators', undefined, '');
    expect(calculators[0]).toBe(CUSTOM_CALCULATOR);
    expect(CUSTOM_CALCULATOR).toMatchObject({
      scope: 'calculators',
      title: 'Создать свой калькулятор',
      href: '#/calculators/mine/new',
      createsNew: true,
    });
    // No age filter hides an action card, and the questionnaire card stays out of this list.
    expect(matchingCatalogTools(tools, 'calculators', undefined, '', 'adults')[0]).toBe(
      CUSTOM_CALCULATOR,
    );
    expect(calculators).not.toContain(CUSTOM_QUESTIONNAIRE);
    expect(matchingCatalogTools(tools, 'assessments', undefined, '')).not.toContain(
      CUSTOM_CALCULATOR,
    );
    const searched = matchingCatalogTools(tools, 'all', undefined, 'создать свое');
    expect(searched).toEqual(expect.arrayContaining([CUSTOM_CALCULATOR, CUSTOM_QUESTIONNAIRE]));
    // Without a query the all-sources list stays a list of real tools.
    expect(matchingCatalogTools(tools, 'all', undefined, '')).not.toContain(CUSTOM_CALCULATOR);
    expect(matchingCatalogTools(tools, 'legal', undefined, '')).not.toContain(CUSTOM_CALCULATOR);
  });
  it('lists no tool for a clinical abbreviation that only occurs inside longer words', () => {
    const tools = searchCatalogTools();
    expect(matchingCatalogTools(tools, 'all', undefined, 'АГ').map((entry) => entry.title)).toEqual(
      [],
    );
    // ОКС and ХСН are whole-word aliases of the cardiology scales, not substrings of longer words
    // (not «оксигенация»).
    expect(
      matchingCatalogTools(tools, 'all', undefined, 'ОКС').map((entry) => entry.title),
    ).toEqual([
      'TIMI — нестабильная стенокардия и ИМ без подъёма ST',
      'CRUSADE — риск кровотечения при ИМ без подъёма ST',
      'HEART — боль в груди в отделении неотложной помощи',
      'GRACE — риск смерти в стационаре при ОКС',
      'GRACE — риск смерти за 6 месяцев при ОКС',
    ]);
    expect(
      matchingCatalogTools(tools, 'all', undefined, 'ХСН').map((entry) => entry.title),
    ).toEqual(['Функциональный класс по NYHA']);
    // A word start still finds a tool while the query is being typed.
    const scales = matchingCatalogTools(tools, 'all', undefined, 'шк').map((entry) => entry.title);
    expect(scales.length).toBeGreaterThan(0);
  });
  it('combines document and tool counts and filters the same unified specialty', () => {
    const tools = searchCatalogTools();
    const document = {
      id: 'gynecology-source',
      title: 'Source',
      shortTitle: null,
      sourceType: 'clinical_recommendation',
      status: 'active' as const,
      specialties: ['gynecology', 'obstetrics'],
      versionId: 'v1',
      versionLabel: '1',
      effectiveFrom: null,
    };
    const all = searchCatalogSections([document], tools).find((section) => section.id === 'all');
    expect(all?.count).toBe(1 + tools.length);
    const specialtyTools = matchingCatalogTools(tools, 'all', 'gynecology', '');
    expect(specialtyTools.some((entry) => entry.scope === 'assessments')).toBe(true);
    expect(specialtyTools.some((entry) => entry.scope === 'calculators')).toBe(true);
    expect(all?.groups.find((group) => group.id === 'gynecology')).toMatchObject({
      documentCount: 1,
      kinds: expect.arrayContaining(['clinical-recommendation', 'assessment', 'calculator']),
    });
    expect(all?.groups.find((group) => group.id === 'anthropometry')).toMatchObject({
      documentCount: 0,
      kinds: ['calculator'],
    });
    expect(all?.groups.find((group) => group.id === 'gynecology')?.count).toBe(
      1 + specialtyTools.length,
    );
    expect(
      specialtyTools.every((entry) => ['obstetrics', 'gynecology'].includes(entry.group)),
    ).toBe(true);
    const queryTools = matchingCatalogTools(tools, 'all', undefined, 'Гинекология');
    expect(queryTools.filter((entry) => entry.scope === 'assessments')).toHaveLength(4);
    expect(
      queryTools.filter((entry) => entry.scope === 'calculators').length,
    ).toBeGreaterThanOrEqual(2);
    expect(matchingCatalogTools(tools, 'legal', undefined, 'Гинекология')).toEqual([]);
    expect(matchingCatalogTools(tools, 'all', undefined, 'несуществующийинструмент')).toEqual([]);
  });
  it('offers real entity filters in the conditions dropdown', () => {
    const docs = ['symptom', 'condition', 'syndrome', 'disease'].map((entityType) => ({
      id: entityType,
      title: entityType,
      shortTitle: null,
      sourceType: 'core_catalog_pointer',
      status: 'active' as const,
      specialties: [],
      versionId: 'v1',
      versionLabel: '1',
      effectiveFrom: null,
      metadata: {
        catalogFamily: 'reference',
        entityType,
        sourceType: entityType === 'syndrome' ? 'krasotaimedicina_reference' : 'rls_mkb_reference',
      },
    }));
    const conditions = searchCatalogSections(docs, []).find(
      (section) => section.id === 'conditions',
    );
    expect(conditions?.count).toBe(4);
    expect(conditions?.groups.map(({ id, count }) => [id, count])).toEqual([
      ['kind:icd', 3],
      ['kind:symptom', 1],
      ['kind:condition', 1],
      ['kind:syndrome', 1],
      ['kind:disease', 1],
    ]);
  });

  it('counts only clinical recommendations in the «Клинические рекомендации» counter', () => {
    const base = {
      shortTitle: null,
      status: 'active' as const,
      specialties: ['pediatrics'],
      versionId: 'v1',
      versionLabel: '1',
      effectiveFrom: null,
    };
    const documents = [
      { ...base, id: 'kr.1', title: 'КР', sourceType: 'clinical_recommendation' },
      {
        ...base,
        id: 'pointer.kr.2',
        title: 'КР 2',
        sourceType: 'core_catalog_pointer',
        metadata: { catalogFamily: 'clinical' },
      },
      // Searched in the same section, but not a recommendation: an installed reference pack.
      { ...base, id: 'rls.1', title: 'МКБ', sourceType: 'rls_mkb_reference' },
      { ...base, id: 'ref.1', title: 'Справочник', sourceType: 'medical_reference' },
    ];
    const guidelines = searchCatalogSections(documents, []).find(
      (section) => section.id === 'guidelines',
    );
    expect(guidelines?.count).toBe(2);
  });
  it('takes a section counter from the catalog manifest, not from the mounted documents', async () => {
    const base = {
      shortTitle: null,
      status: 'active' as const,
      specialties: ['pediatrics'],
      versionId: 'v1',
      versionLabel: '1',
      effectiveFrom: null,
    };
    const mounted = [
      { ...base, id: 'esklp.1', title: 'МНН', sourceType: 'official_registry_summary' },
      {
        ...base,
        id: 'instruction.1',
        title: 'Инструкция',
        sourceType: 'official_drug_instruction',
      },
    ];
    const counts = { medications: 3324, guidelines: 763 };
    const before = searchCatalogSections(mounted, [], counts);
    expect(await searchCatalogSectionsSliced(mounted, [], counts)).toEqual(before);
    const ready: string[] = [];
    expect(
      await searchCatalogSectionsSliced(
        mounted,
        [],
        counts,
        undefined,
        [],
        new Map(),
        'medications',
        (id) => ready.push(id),
      ),
    ).toEqual(before);
    expect(ready[0]).toBe('medications');
    const cancelled = new AbortController();
    cancelled.abort();
    expect(
      await searchCatalogSectionsSliced(mounted, [], counts, cancelled.signal),
    ).toBeUndefined();
    const after = searchCatalogSections(
      [...mounted, ...mounted.map((d) => ({ ...d, id: `${d.id}.b` }))],
      [],
      counts,
    );
    for (const sections of [before, after]) {
      expect(sections.find((section) => section.id === 'medications')?.count).toBe(3324);
      expect(sections.find((section) => section.id === 'guidelines')?.count).toBe(763);
      // A section the manifest does not size still counts what is mounted.
      expect(sections.find((section) => section.id === 'legal')?.count).toBe(0);
    }
  });

  it('counts «Все источники» as the sum of the other counters, whatever is mounted', () => {
    const base = {
      shortTitle: null,
      status: 'active' as const,
      specialties: ['pediatrics'],
      versionId: 'v1',
      versionLabel: '1',
      effectiveFrom: null,
    };
    const document = {
      ...base,
      id: 'esklp.1',
      title: 'МНН',
      sourceType: 'official_registry_summary',
    };
    const counts = { conditions: 15904, guidelines: 763, medications: 3324, legal: 31 };
    const tools = searchCatalogTools();
    const total = (documents: readonly (typeof document)[]) => {
      const sections = searchCatalogSections(documents, tools, counts);
      const others = sections
        .filter((section) => section.id !== 'all' && section.id !== 'diagnosis')
        .reduce((sum, section) => sum + (section.count ?? 0), 0);
      const all = sections.find((section) => section.id === 'all')?.count;
      expect(all).toBe(others);
      return all;
    };
    // A core that read nothing and one that holds every pack agree.
    expect(total([])).toBe(total([document, { ...document, id: 'esklp.2' }]));
    expect(total([])).toBeGreaterThanOrEqual(15904 + 763 + 3324 + 31);
  });
});

describe('«МКБ-11» section', () => {
  const icd11Card = {
    id: 'who.icd11.mms.257068234',
    title: '1A00 Холера, МКБ-11 (ВОЗ)',
    shortTitle: null,
    sourceType: 'who_icd11_reference',
    status: 'active' as const,
    specialties: [],
    versionId: 'v1',
    versionLabel: '1',
    effectiveFrom: null,
  };

  it('stands right after the ICD-10 section, sized in entries by the catalog', () => {
    const sections = searchCatalogSections([], [], { icd11: 37_052, conditions: 15_904 });
    const ids = sections.map((section) => section.id);
    expect(ids.indexOf('icd11')).toBe(ids.indexOf('conditions') + 1);
    const icd11 = sections.find((section) => section.id === 'icd11');
    expect(icd11?.count).toBe(37_052);
    expect(icd11?.countNoun).toEqual(['запись', 'записи', 'записей']);
  });

  it('adds to «Все источники» whether or not the pack is installed', () => {
    const counts = { conditions: 15_904, icd11: 37_052, guidelines: 763 };
    const allOf = (documents: readonly (typeof icd11Card)[]) => {
      const sections = searchCatalogSections(documents, [], counts);
      const others = sections
        .filter((section) => section.id !== 'all' && section.id !== 'diagnosis')
        .reduce((sum, section) => sum + (section.count ?? 0), 0);
      const all = sections.find((section) => section.id === 'all')?.count;
      expect(all).toBe(others);
      return all;
    };
    expect(allOf([])).toBe(allOf([icd11Card]));
    expect(allOf([])).toBeGreaterThanOrEqual(15_904 + 37_052 + 763);
  });

  it('counts the installed cards when the catalog gives no size, and keeps them out of ICD-10', () => {
    const sections = searchCatalogSections([icd11Card], []);
    expect(sections.find((section) => section.id === 'icd11')?.count).toBe(1);
    expect(sections.find((section) => section.id === 'conditions')?.count).toBe(0);
  });
});

describe('Settings as an app section', () => {
  it('finds the Settings route by its name and aliases in both matching paths', async () => {
    const tools = searchCatalogTools();
    const controller = new AbortController();
    for (const query of ['Настройки', 'настройки', 'параметры', 'обновления', 'загрузки', 'тема']) {
      const matches = matchingCatalogTools(tools, 'all', undefined, query);
      expect(matches[0]).toEqual(SETTINGS_SEARCH_RESULT);
      expect(matches[0]?.href).toBe('#/settings');
      expect(toolsFollowResults(query, matches)).toBe(false);
      expect(
        await matchingCatalogToolsSliced(tools, 'all', undefined, query, controller.signal),
      ).toEqual(matches);
    }
  });

  it('does not add Settings to clinical inventories or filtered catalogs', () => {
    const tools = searchCatalogTools();
    expect(tools.some((entry) => entry.id === SETTINGS_SEARCH_RESULT.id)).toBe(false);
    for (const [scope, query] of [
      ['all', ''],
      ['calculators', 'настройки'],
      ['assessments', 'тема'],
    ] as const) {
      expect(matchingCatalogTools(tools, scope, undefined, query)).not.toContain(
        SETTINGS_SEARCH_RESULT,
      );
    }
  });
});
