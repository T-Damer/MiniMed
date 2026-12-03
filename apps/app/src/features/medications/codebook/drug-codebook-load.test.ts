import { gzipSync } from 'node:zlib';
import type { CompiledDrugCodebookPack } from '@localmed/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  decodeEffects,
  decodeTermRef,
  decodeTextbookGroups,
  normalizeLookupKey,
  routeLabelRu,
} from './drug-codebook-load';

const SAMPLE_PACK: CompiledDrugCodebookPack = {
  schemaVersion: 1,
  builtAt: '2026-11-30T00:00:00Z',
  stats: {
    sourceRecords: 2,
    uniqueDrugs: 1,
    icd10CodesUsed: 2,
    icd11CodesUsed: 2,
    customConditions: 1,
    effectsCount: 2,
    receptorsCount: 2,
    textbookGroupsCount: 1,
  },
  dict: {
    icd10: { F20: 'Шизофрения', R11: 'Тошнота и рвота' },
    icd11: { '6A20': 'Шизофрения', MD90: 'Тошнота или рвота' },
    icd10To11: { F20: ['6A20'], R11: ['MD90'] },
    cond: { C1: { ru: 'Гиперчувствительность к компонентам' } },
    eff: {
      E_ANTIPSYCH: { ru: 'Антипсихотический', rec: ['R_D2'] },
      E_SEDATIVE: { ru: 'Седативный', rec: ['R_H1'] },
    },
    rec: {
      R_D2: { name: 'D2-дофаминовые рецепторы', zone: 'ЦНС' },
      R_H1: { name: 'H1-гистаминовые рецепторы', zone: 'ЦНС' },
    },
    mon: { M_ECG: 'ЭКГ (вкл. интервал QTc)' },
    ant: {},
    grp: { G_AP2: { ru: 'Атипичный антипсихотик (II поколения)', short: 'ААП' } },
    formDesc: { oral_tab: { ru: 'Таблетки', route: 'oral', desc: 'Для приёма внутрь.' } },
  },
  drugs: [
    {
      slug: 'рисперидон',
      inn: 'Рисперидон',
      atc: ['N05AX08'],
      textbookGroups: ['G_AP2'],
      officialGroups: ['антипсихотическое средство (нейролептик)'],
      tradeNames: ['Торендо Ку-таб', 'Рисполепт'],
      aliases: [],
      safety: { minAgeY: 5, pregnancy: 'caution' },
      effects: [
        { e: 'E_ANTIPSYCH', r: ['R_D2'], confirmed: true },
        { e: 'E_SEDATIVE', r: ['R_H1'], confirmed: false },
      ],
      targets: [{ r: 'R_D2', action: 'antagonist', zone: 'ЦНС', confirmed: true }],
      pk: { tHalfMinH: 3, tHalfMaxH: 20, bbb: 'high', cyp: ['CYP2D6'] },
      indications: [['F20', 'Лечение шизофрении у взрослых и детей с 13 лет']],
      contraindications: ['C1'],
      caution: [],
      adverse: ['R11', '11:MD90'],
      redFlags: [],
      monitoring: ['M_ECG'],
      children: { minAgeY: 5, regimens: [] },
      combinations: { avoid: [] },
      schemas: [{ krId: 'kr.rf.451_2', krTitle: 'Шизофрения', sectionId: 'doc_3' }],
      antidotes: [],
      forms: [
        {
          form: 'Таблетки',
          route: 'oral',
          descKey: 'oral_tab',
          strengths: ['1 мг', '2 мг'],
          regimens: [],
          sourceDocIds: ['drug.rf.1'],
        },
      ],
      sourceDocIds: ['drug.rf.1'],
      verified: true,
    },
  ],
};

describe('drug-codebook-load decoders', () => {
  it('decodes ICD-10 with automatic ICD-11 crosswalk, direct ICD-11, and custom codes', () => {
    const f20 = decodeTermRef(['F20', 'Шизофрения с 13 лет'], SAMPLE_PACK.dict);
    expect(f20).toMatchObject({
      code: 'F20',
      label: 'Шизофрения с 13 лет',
      icd10: 'F20',
      icd11: ['6A20'],
    });

    const direct11 = decodeTermRef('11:MD90', SAMPLE_PACK.dict);
    expect(direct11).toMatchObject({
      label: 'Тошнота или рвота',
      icd11: ['MD90'],
    });

    const custom = decodeTermRef('C1', SAMPLE_PACK.dict);
    expect(custom.label).toBe('Гиперчувствительность к компонентам');
  });

  it('preserves confirmed vs unconfirmed receptor flags on effects and decodes textbook groups', () => {
    const drug = SAMPLE_PACK.drugs[0];
    expect(drug).toBeDefined();
    if (!drug) return;
    const effects = decodeEffects(drug, SAMPLE_PACK.dict);
    expect(effects).toHaveLength(2);
    expect(effects[0]?.confirmed).toBe(true);
    expect(effects[1]?.confirmed).toBe(false);
    expect(effects[1]?.receptors[0]?.name).toContain('H1');

    const groups = decodeTextbookGroups(drug, SAMPLE_PACK.dict);
    expect(groups[0]?.ru).toBe('Атипичный антипсихотик (II поколения)');
    expect(routeLabelRu('subcutaneous')).toBe('Подкожно');
    expect(normalizeLookupKey('Торендо® Ку-таб')).toBe('торендо ку-таб');
  });
});

describe('drug-codebook loading', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('uses the worker result once for concurrent requests', async () => {
    const terminate = vi.fn();
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    vi.stubGlobal(
      'Worker',
      class {
        terminate = terminate;
        onmessage: ((event: MessageEvent) => void) | undefined;
        postMessage = vi.fn(() =>
          this.onmessage?.({ data: { pack: SAMPLE_PACK } } as MessageEvent),
        );
      },
    );
    const { loadDrugCodebook, peekDrugCodebook } = await import(
      '@/features/medications/codebook/drug-codebook-load'
    );
    const first = loadDrugCodebook();
    expect(loadDrugCodebook()).toBe(first);
    const loaded = await first;
    expect(loaded?.byDocId.get('drug.rf.1')).toEqual(SAMPLE_PACK.drugs[0]);
    expect(peekDrugCodebook()).toBe(loaded);
    expect(fetch).not.toHaveBeenCalled();
    expect(terminate).toHaveBeenCalledOnce();
  });

  it('terminates a failed worker and loads the gzip pack on the main thread', async () => {
    const terminate = vi.fn();
    vi.stubGlobal(
      'Worker',
      class {
        terminate = terminate;
        onerror: (() => void) | undefined;
        postMessage = vi.fn(() => this.onerror?.());
      },
    );
    const fetch = vi.fn().mockResolvedValue(
      new Response(Uint8Array.from(gzipSync(JSON.stringify(SAMPLE_PACK))), {
        headers: { 'content-type': 'application/gzip' },
      }),
    );
    vi.stubGlobal('fetch', fetch);
    const { loadDrugCodebook } = await import('@/features/medications/codebook/drug-codebook-load');
    await expect(loadDrugCodebook()).resolves.toMatchObject({ pack: SAMPLE_PACK });
    expect(terminate).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledOnce();
  });

  it.each(['missing', 'constructor failure'])(
    'falls back to plain JSON with worker %s',
    async (mode) => {
      vi.stubGlobal(
        'Worker',
        mode === 'missing'
          ? undefined
          : class {
              constructor() {
                throw new Error('unsupported');
              }
            },
      );
      const fetch = vi
        .fn()
        .mockResolvedValueOnce(new Response(null, { status: 404 }))
        .mockResolvedValueOnce(Response.json(SAMPLE_PACK));
      vi.stubGlobal('fetch', fetch);
      const { loadDrugCodebook } = await import(
        '@/features/medications/codebook/drug-codebook-load'
      );
      const loaded = await loadDrugCodebook();
      expect(loaded?.pack).toEqual(SAMPLE_PACK);
      expect(fetch).toHaveBeenCalledTimes(2);
      expect(fetch.mock.calls[0]?.[0]).toMatch(/drug-codebook\.json\.gz$/u);
      expect(fetch.mock.calls[1]?.[0]).toMatch(/drug-codebook\.json$/u);
    },
  );
});
