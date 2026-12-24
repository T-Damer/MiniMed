import { ContentPackSeedSchema } from '@localmed/contracts';
import {
  colloquialSingleCanonicalTerm,
  colloquialSingleDrugAliasRecords,
  createMedicalCore,
  EXACT_MEDICATION_ALIAS_LABEL,
  INFORMAL_MIXTURE_BRANCH_LABEL,
  matchInformalMixtureQuery,
} from '@localmed/core';
import { buildNameVocabulary, normalizeForIndex } from '@localmed/search-lexical';
import { InMemoryMedicalStore } from '@localmed/storage';
import { afterEach, describe, expect, it, vi } from 'vitest';

const cores: ReturnType<typeof createMedicalCore>[] = [];

function medDoc(id: string, title: string, text: string, ageGroups: readonly string[] = []) {
  return {
    id,
    title,
    shortTitle: title,
    sourceType: 'core_catalog_pointer',
    status: 'active',
    specialties: ['therapy'],
    metadata: {
      catalogFamily: 'medication',
      contentMode: 'module-pointer',
      targetDocumentId: `esklp.mnn.${title.toLowerCase().replace(/\s+/gu, '-')}`,
      ageGroups,
    },
    version: {
      id: `${id}.v1`,
      label: '2026-10-01',
      effectiveFrom: null,
      effectiveTo: null,
      sourceChecksum: `sum:${id}`,
      extractedAt: '2026-10-01T00:00:00Z',
    },
    sections: [
      {
        id: `${id}.sec`,
        parentSectionId: null,
        title: 'Указатель препарата',
        normalizedTitle: 'указатель препарата',
        sectionType: 'other',
        depth: 1,
        orderIndex: 0,
        pageStart: null,
        pageEnd: null,
        anchor: 'main',
        sectionPath: ['Указатель препарата'],
        chunks: [
          {
            id: `${id}.c1`,
            orderIndex: 0,
            originalText: text,
            normalizedText: normalizeForIndex(text),
            pageStart: null,
            pageEnd: null,
            charStart: null,
            charEnd: null,
            anchor: 'c1',
            metadata: {},
          },
        ],
      },
    ],
  };
}

const TEST_SEED = ContentPackSeedSchema.parse({
  manifest: {
    id: 'test.colloquial.trade',
    version: '1.0.0',
    schemaVersion: 2,
    title: 'Colloquial and trade lookup test seed',
    checksum: 'test-colloquial-checksum',
    builtAt: '2026-10-01T00:00:00Z',
  },
  documents: [
    medDoc('med.rivaroxaban', 'РИВАРОКСАБАН', 'Стандартизированное МНН: РИВАРОКСАБАН.', ['adults']),
    medDoc('med.magnesia', 'МАГНИЯ СУЛЬФАТ', 'Стандартизированное МНН: МАГНИЯ СУЛЬФАТ.'),
    medDoc('med.saline', 'НАТРИЯ ХЛОРИД', 'Стандартизированное МНН: НАТРИЯ ХЛОРИД.'),
    medDoc('med.pregabalin', 'ПРЕГАБАЛИН', 'Торговое наименование: Лирика.'),
    medDoc('med.levetiracetam', 'ЛЕВЕТИРАЦЕТАМ', 'Торговое наименование: Элитика.'),
    medDoc(
      'med.amino-mix',
      'КЕТОКИСЛОТ УГЛЕВОДНЫХ СМЕСЬ',
      'Стандартизированное МНН: КЕТОКИСЛОТ УГЛЕВОДНЫХ СМЕСЬ.',
    ),
    {
      id: 'med.chlorpromazine',
      title: 'Хлорпромазин',
      shortTitle: 'Хлорпромазин',
      sourceType: 'allmed_reference',
      status: 'active',
      specialties: [],
      metadata: {},
      version: {
        id: 'med.chlorpromazine.v1',
        label: '1',
        effectiveFrom: null,
        effectiveTo: null,
        sourceChecksum: 'sum:chlor',
        extractedAt: '2026-10-01T00:00:00Z',
      },
      sections: [
        {
          id: 'med.chlorpromazine.sec',
          parentSectionId: null,
          title: 'Показания',
          normalizedTitle: 'показания',
          sectionType: 'indications',
          depth: 1,
          orderIndex: 0,
          pageStart: null,
          pageEnd: null,
          anchor: 'ind',
          sectionPath: ['Показания'],
          chunks: [
            {
              id: 'med.chlorpromazine.c1',
              orderIndex: 0,
              originalText: 'В составе «литических смесей» в анестезиологии.',
              normalizedText: normalizeForIndex('В составе литических смесей в анестезиологии.'),
              pageStart: null,
              pageEnd: null,
              charStart: null,
              charEnd: null,
              anchor: 'c1',
              metadata: {},
            },
          ],
        },
      ],
    },
    {
      id: 'kr.rf.25_3',
      title: 'Острая респираторная вирусная инфекция (ОРВИ)',
      shortTitle: 'ОРВИ у детей',
      sourceType: 'clinical_recommendation',
      status: 'active',
      specialties: ['pediatrics'],
      metadata: { ageGroups: ['children'] },
      version: {
        id: 'kr.rf.25_3.v1',
        label: '1',
        effectiveFrom: null,
        effectiveTo: null,
        sourceChecksum: 'sum:orvi',
        extractedAt: '2026-10-01T00:00:00Z',
      },
      sections: [
        {
          id: 'kr.rf.25_3.sec',
          parentSectionId: null,
          title: 'Лечение',
          normalizedTitle: 'лечение',
          sectionType: 'treatment',
          depth: 1,
          orderIndex: 0,
          pageStart: null,
          pageEnd: null,
          anchor: 'treat',
          sectionPath: ['Лечение'],
          chunks: [
            {
              id: 'kr.rf.25_3.c1',
              orderIndex: 0,
              originalText:
                'Не рекомендуется детям с ОРВИ при повышении температуры тела применять «литические смеси».',
              normalizedText: normalizeForIndex(
                'Не рекомендуется детям с ОРВИ при повышении температуры тела применять литические смеси.',
              ),
              pageStart: null,
              pageEnd: null,
              charStart: null,
              charEnd: null,
              anchor: 'c1',
              metadata: {},
            },
          ],
        },
      ],
    },
  ],
  aliases: [
    {
      id: 'alias.xarelto',
      canonicalTerm: 'РИВАРОКСАБАН',
      alias: 'Ксарелто',
      category: 'medication',
      weight: 1,
    },
    {
      id: 'alias.lyrica',
      canonicalTerm: 'ПРЕГАБАЛИН',
      alias: 'Лирика',
      category: 'medication',
      weight: 1,
    },
    {
      id: 'alias.elitica',
      canonicalTerm: 'ЛЕВЕТИРАЦЕТАМ',
      alias: 'Элитика',
      category: 'medication',
      weight: 1,
    },
  ],
});

afterEach(async () => {
  await Promise.all(cores.splice(0).map((core) => core.close()));
});

describe('colloquial medication helpers', () => {
  it('resolves verified single-substance colloquial names and skips existing aliases', () => {
    expect(colloquialSingleCanonicalTerm('магнезия')).toBe('МАГНИЯ СУЛЬФАТ');
    expect(colloquialSingleCanonicalTerm('физ. раствор')).toBe('НАТРИЯ ХЛОРИД');
    expect(colloquialSingleCanonicalTerm('Зелёнка')).toBe('БРИЛЛИАНТОВЫЙ ЗЕЛЕНЫЙ');
    expect(colloquialSingleCanonicalTerm('литичка')).toBeUndefined();

    const extra = colloquialSingleDrugAliasRecords([
      {
        id: 'x',
        alias: 'Магнезия',
        canonicalTerm: 'МАГНИЯ СУЛЬФАТ',
        category: 'medication',
        weight: 1,
      },
    ]);
    expect(extra.some((item) => item.alias === 'магнезия')).toBe(false);
    expect(extra.some((item) => item.alias === 'физраствор')).toBe(true);
  });

  it('recognizes informal mixtures without substituting unverified compositions', () => {
    expect(matchInformalMixtureQuery('литическая смесь')?.id).toBe('lytic-mixture');
    expect(matchInformalMixtureQuery('литичка')?.id).toBe('lytic-mixture');
    expect(matchInformalMixtureQuery('смесь Попова')?.id).toBe('popov-mixture');
    expect(matchInformalMixtureQuery('жидкость Попова')?.id).toBe('popov-mixture');
    expect(matchInformalMixtureQuery('тройчатка')?.id).toBe('troychatka');
    expect(matchInformalMixtureQuery('Ксарелто')).toBeUndefined();
  });
});

describe('fast trade-name quick search and informal mixtures', () => {
  it('resolves an exact trade name and colloquial single drug in quick mode without FTS or typo scans while respecting explicit filters', async () => {
    const store = new InMemoryMedicalStore();
    Object.assign(store, {
      lookupAliasTerms: vi.fn(async (spellings: readonly string[]) =>
        spellings.includes('Ксарелто') ? ['РИВАРОКСАБАН'] : [],
      ),
    });
    const core = createMedicalCore({
      store,
      seed: TEST_SEED,
      platform: 'test',
      discoveryOnly: true,
      loadPreparedNameIndex: async () => ({
        vocabulary: buildNameVocabulary(['ривароксабан', 'магния сульфат', 'лирика']),
        quickNameIds: (query: string) => {
          const normalized = query.toLowerCase();
          return new Set(
            normalized === 'ривароксабан'
              ? ['med.rivaroxaban']
              : normalized === 'магния сульфат'
                ? ['med.magnesia']
                : [],
          );
        },
      }),
    });
    cores.push(core);
    await core.initialize();
    const searchSpy = vi.spyOn(store, 'search');

    const tradeQuick = await core.search({
      query: 'Ксарелто',
      mode: 'lexical',
      analysisMode: 'lookup',
      filters: {},
      limit: 10,
      quick: true,
    });
    expect(tradeQuick.ok).toBe(true);
    if (!tradeQuick.ok) return;
    expect(tradeQuick.value.partial).toBe(true);
    expect(tradeQuick.value.groups[0]?.documentId).toBe('med.rivaroxaban');
    expect(tradeQuick.value.groups[0]?.results[0]?.matchedBranches).toContain(
      EXACT_MEDICATION_ALIAS_LABEL,
    );
    expect(searchSpy).not.toHaveBeenCalled();

    const colloquialQuick = await core.search({
      query: 'магнезия',
      mode: 'lexical',
      analysisMode: 'lookup',
      filters: {},
      limit: 10,
      quick: true,
    });
    expect(colloquialQuick.ok && colloquialQuick.value.groups[0]?.documentId).toBe('med.magnesia');
    expect(searchSpy).not.toHaveBeenCalled();

    const filteredOut = await core.search({
      query: 'Ксарелто',
      mode: 'lexical',
      analysisMode: 'lookup',
      filters: { documentIds: ['kr.rf.25_3'] },
      limit: 10,
      quick: true,
    });
    expect(filteredOut.ok && filteredOut.value.groups).toEqual([]);

    const wrongAge = await core.search({
      query: 'Ксарелто',
      mode: 'lexical',
      analysisMode: 'lookup',
      filters: { ageGroups: ['children'] },
      limit: 10,
      quick: true,
    });
    expect(wrongAge.ok && wrongAge.value.groups).toEqual([]);
  });

  it('finds verified source mentions for lytic mixture without spelling-hijacking to unrelated drugs or matching generic смесь', async () => {
    const store = new InMemoryMedicalStore();
    const core = createMedicalCore({ store, seed: TEST_SEED, platform: 'test' });
    cores.push(core);
    await core.initialize();

    const lytic = await core.search({
      query: 'литичка',
      mode: 'lexical',
      analysisMode: 'lookup',
      filters: {},
      limit: 10,
    });
    expect(lytic.ok).toBe(true);
    if (!lytic.ok) return;
    expect(lytic.value.queryCorrection).toBeUndefined();
    const lyticIds = lytic.value.groups.map((group) => group.documentId);
    expect(lyticIds).toContain('kr.rf.25_3');
    expect(lyticIds).toContain('med.chlorpromazine');
    expect(lyticIds).not.toContain('med.pregabalin');
    expect(lyticIds).not.toContain('med.levetiracetam');
    expect(lytic.value.groups[0]?.results[0]?.matchedBranches).toContain(
      INFORMAL_MIXTURE_BRANCH_LABEL,
    );

    const lyticKidsOnly = await core.search({
      query: 'литичка',
      mode: 'lexical',
      analysisMode: 'lookup',
      filters: { documentIds: ['kr.rf.25_3'] },
      limit: 10,
    });
    expect(lyticKidsOnly.ok && lyticKidsOnly.value.groups.map((g) => g.documentId)).toEqual([
      'kr.rf.25_3',
    ]);

    const popov = await core.search({
      query: 'смесь Попова',
      mode: 'lexical',
      analysisMode: 'lookup',
      filters: {},
      limit: 10,
    });
    expect(popov.ok).toBe(true);
    if (!popov.ok) return;
    expect(popov.value.groups).toEqual([]);
    expect(popov.value.queryCorrection).toBeUndefined();

    const saline = await core.search({
      query: 'физраствор',
      mode: 'lexical',
      analysisMode: 'lookup',
      filters: {},
      limit: 10,
    });
    expect(saline.ok && saline.value.groups[0]?.documentId).toBe('med.saline');
  });
});
