import { gzipSync } from 'node:zlib';
import type { CompiledDrugCodebookPack } from '@localmed/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  CodebookWorkerRequest,
  CodebookWorkerResponse,
} from '@/features/medications/codebook/drug-codebook.worker';
import {
  decodeEffects,
  decodeTermRef,
  decodeTextbookGroups,
  normalizeLookupKey,
  routeLabelRu,
} from '@/features/medications/codebook/drug-codebook-load';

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
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('streams the actual worker in ack-paced chunks and matches the fallback indexes', async () => {
    const sample = SAMPLE_PACK.drugs[0];
    if (!sample) throw new Error('Missing sample drug');
    const pack: CompiledDrugCodebookPack = {
      ...SAMPLE_PACK,
      dict: {
        ...SAMPLE_PACK.dict,
        icd10: Object.fromEntries(Array.from({ length: 401 }, (_, i) => [`C${i}`, `Title ${i}`])),
        cond: Object.fromEntries(Array.from({ length: 201 }, (_, i) => [`C${i}`, { ru: `${i}` }])),
        ant: { A1: { ru: 'Test antidote' } },
      },
      drugs: Array.from({ length: 101 }, (_, i) => ({
        ...sample,
        slug: `drug-${i}`,
        inn: `INN ${i}`,
        tradeNames: ['Shared®', `Trade ${i}`],
        sourceDocIds: ['shared-doc', `doc-${i}`],
      })),
    };
    vi.stubGlobal('Worker', undefined);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(pack)));
    const fallback = await import('@/features/medications/codebook/drug-codebook-load');
    const expected = await fallback.loadDrugCodebook();
    expect(expected?.pack).toEqual(pack);
    vi.resetModules();

    const pending: CodebookWorkerResponse[] = [];
    const scope = {
      onmessage: null as ((event: MessageEvent<CodebookWorkerRequest>) => void) | null,
      postMessage: vi.fn((message: CodebookWorkerResponse) =>
        pending.push(structuredClone(message)),
      ),
    };
    const fetch = vi.fn().mockResolvedValue(
      new Response(Uint8Array.from(gzipSync(JSON.stringify(pack))), {
        headers: { 'content-type': 'application/gzip' },
      }),
    );
    vi.stubGlobal('fetch', fetch);
    vi.stubGlobal('self', scope);
    await import('@/features/medications/codebook/drug-codebook.worker');
    vi.stubGlobal('MessageChannel', undefined);
    const terminate = vi.fn();
    let worker: MockWorker | undefined;
    class MockWorker {
      constructor() {
        worker = this;
      }
      terminate = terminate;
      onmessage: ((event: MessageEvent<CodebookWorkerResponse>) => void) | undefined;
      postMessage = vi.fn((data: CodebookWorkerRequest) =>
        scope.onmessage?.(new MessageEvent('message', { data })),
      );
    }
    vi.stubGlobal('Worker', MockWorker);
    const { loadDrugCodebook, peekDrugCodebook } = await import(
      '@/features/medications/codebook/drug-codebook-load'
    );
    const first = loadDrugCodebook();
    expect(loadDrugCodebook()).toBe(first);
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    expect(pending[0]).toEqual({
      type: 'header',
      header: {
        schemaVersion: pack.schemaVersion,
        builtAt: pack.builtAt,
        stats: pack.stats,
        dict: Object.fromEntries(Object.keys(pack.dict).map((key) => [key, {}])),
      },
    });
    if (!worker) throw new Error('Worker was not created');
    vi.useFakeTimers();
    const dictionarySizes: number[] = [];
    const drugSizes: number[] = [];
    for (;;) {
      const message = pending.shift();
      if (!message) throw new Error('Expected exactly one worker message per ack');
      if (message.type === 'dictionary') dictionarySizes.push(message.entries.length);
      if (message.type === 'drugs') drugSizes.push(message.drugs.length);
      const acknowledgements = worker.postMessage.mock.calls.length;
      worker.onmessage?.(new MessageEvent('message', { data: message }));
      expect(peekDrugCodebook()).toBeNull();
      expect(worker.postMessage).toHaveBeenCalledTimes(acknowledgements);
      expect(pending).toHaveLength(0);
      if (message.type === 'done') break;
      await vi.runOnlyPendingTimersAsync();
      expect(worker.postMessage).toHaveBeenCalledTimes(acknowledgements + 1);
      expect(worker.postMessage).toHaveBeenLastCalledWith('next');
      expect(pending).toHaveLength(1);
    }
    const loaded = await first;
    expect(dictionarySizes).toEqual([200, 200, 1, 2, 2, 200, 1, 2, 2, 1, 1, 1, 1]);
    expect(drugSizes).toEqual([50, 50, 1]);
    expect(loaded).toEqual(expected);
    expect(loaded?.byTradeName.get('shared')).toBe(loaded?.pack.drugs[0]);
    expect(loaded?.byDocId.get('shared-doc')).toBe(loaded?.pack.drugs[0]);
    expect(loaded?.bySlug.get('drug-100')).toBe(loaded?.pack.drugs[100]);
    expect(loaded?.byInn.get('inn 100')).toBe(loaded?.pack.drugs[100]);
    expect(peekDrugCodebook()).toBe(loaded);
    expect(fetch).toHaveBeenCalledOnce();
    expect(terminate).toHaveBeenCalledOnce();
  });

  it('discards partially indexed worker data when a later chunk fails', async () => {
    const { drugs, ...header } = SAMPLE_PACK;
    const sample = drugs[0];
    if (!sample) throw new Error('Missing sample drug');
    const responses: CodebookWorkerResponse[] = [
      { type: 'header', header },
      { type: 'drugs', drugs: [{ ...sample, slug: 'partial-drug' }] },
      { type: 'error' },
    ];
    const terminate = vi.fn();
    vi.stubGlobal('MessageChannel', undefined);
    vi.stubGlobal(
      'Worker',
      class {
        terminate = terminate;
        onmessage: ((event: MessageEvent<CodebookWorkerResponse>) => void) | undefined;
        postMessage = vi.fn(() => {
          const data = responses.shift();
          if (!data) throw new Error('Unexpected acknowledgement');
          this.onmessage?.(new MessageEvent('message', { data }));
        });
      },
    );
    const fetch = vi.fn().mockResolvedValue(Response.json(SAMPLE_PACK));
    vi.stubGlobal('fetch', fetch);
    const { loadDrugCodebook, peekDrugCodebook } = await import(
      '@/features/medications/codebook/drug-codebook-load'
    );
    const loading = loadDrugCodebook();
    expect(peekDrugCodebook()).toBeNull();
    const loaded = await loading;
    expect(loaded?.pack).toEqual(SAMPLE_PACK);
    expect(loaded?.bySlug.has('partial-drug')).toBe(false);
    expect(loaded?.bySlug.get(sample.slug)).toBe(loaded?.pack.drugs[0]);
    expect(peekDrugCodebook()).toBe(loaded);
    expect(fetch).toHaveBeenCalledOnce();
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
