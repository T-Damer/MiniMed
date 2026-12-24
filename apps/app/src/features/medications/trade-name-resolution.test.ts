import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  type CompiledDrugRecord,
  err,
  type MedicalCore,
  type MedicalDocument,
  type MedicalDocumentSummary,
  ok,
} from '@localmed/contracts';
import { describe, expect, it, vi } from 'vitest';
import {
  COMPARISON_INDEX_SCHEMA_VERSION,
  createComparisonIndex,
} from '@/features/drug-comparison/comparison-index';
import type { LoadedDrugCodebook } from '@/features/medications/codebook/drug-codebook-load';

import {
  esklpMnnDocumentIdFromInn,
  extractTradeNameRedirectHint,
  findPointerDocumentIdForTarget,
  indexedTradeNameHint,
  isDocumentNotFoundError,
  medicationPointerId,
  readMedicationOnCurrentCore,
} from '@/features/medications/trade-name-resolution';

function makeDoc(
  overrides: Partial<Pick<MedicalDocument, 'id' | 'title' | 'sourceType' | 'metadata'>>,
): Pick<MedicalDocument, 'id' | 'title' | 'sourceType' | 'metadata'> {
  return {
    id: 'drug.rf.test.instruction',
    title: 'Домперидон-Эдвансд: инструкция по медицинскому применению',
    sourceType: 'official_drug_instruction',
    metadata: {
      tradeName: 'Домперидон-Эдвансд',
      inn: 'Домперидон',
    },
    ...overrides,
  };
}

describe('trade-name resolution helpers', () => {
  it('derives canonical ЕСКЛП МНН ids from single and combination INNs', () => {
    expect(esklpMnnDocumentIdFromInn('Домперидон')).toBe('esklp.mnn.домперидон');
    expect(esklpMnnDocumentIdFromInn('Домперидон+Омепразол')).toBe(
      'esklp.mnn.домперидон-омепразол',
    );
    expect(esklpMnnDocumentIdFromInn('Ёжик + Тест')).toBe('esklp.mnn.ежик-тест');
    expect(esklpMnnDocumentIdFromInn('   ')).toBeNull();
  });

  it('extracts derived МНН candidates for GRLS instructions lacking linkedMnnDocumentId', () => {
    const hint = extractTradeNameRedirectHint(makeDoc({}));
    expect(hint).toEqual({
      tradeName: 'Домперидон-Эдвансд',
      normalizedInn: 'домперидон',
      candidateMnnIds: ['esklp.mnn.домперидон'],
    });
  });

  it('prefers explicit linkedMnnDocumentId for Allmed trade-name monographs', () => {
    const hint = extractTradeNameRedirectHint(
      makeDoc({
        id: 'drug.allmed.1857',
        title: 'Домперидон',
        sourceType: 'allmed_reference',
        metadata: {
          linkedMnnDocumentId: 'esklp.mnn.домперидон',
        },
      }),
    );
    expect(hint).toEqual({
      tradeName: 'Домперидон',
      normalizedInn: '',
      candidateMnnIds: ['esklp.mnn.домперидон'],
    });
  });

  it('ignores non-drug source types', () => {
    expect(
      extractTradeNameRedirectHint(
        makeDoc({
          id: 'kr.rf.100_1',
          title: 'Гастрит',
          sourceType: 'clinical_recommendation',
          metadata: {},
        }),
      ),
    ).toBeNull();
  });

  it('finds core catalog pointers standing in for uninstalled МНН documents', () => {
    const listed: Pick<MedicalDocumentSummary, 'id' | 'sourceType' | 'metadata'>[] = [
      {
        id: 'core.catalog.pointer.medication.esklp.mnn.домперидон-c3abc84c7bf076de',
        sourceType: 'core_catalog_pointer',
        metadata: { targetDocumentId: 'esklp.mnn.домперидон' },
      },
      {
        id: 'drug.allmed.1857',
        sourceType: 'allmed_reference',
        metadata: { linkedMnnDocumentId: 'esklp.mnn.домперидон' },
      },
    ];
    expect(findPointerDocumentIdForTarget(listed, 'esklp.mnn.домперидон')).toBe(
      'core.catalog.pointer.medication.esklp.mnn.домперидон-c3abc84c7bf076de',
    );
    expect(findPointerDocumentIdForTarget(listed, 'esklp.mnn.ибупрофен')).toBeNull();
  });

  it('detects not-found errors by either structured code or worker boundary message', () => {
    expect(isDocumentNotFoundError({ code: 'CONTENT_NOT_FOUND', message: 'missing' })).toBe(true);
    expect(isDocumentNotFoundError({ code: 'UNKNOWN', message: 'Document not found: x' })).toBe(
      true,
    );
    expect(isDocumentNotFoundError({ code: 'DATABASE_UNAVAILABLE', message: 'locked' })).toBe(
      false,
    );
  });

  it('guards DocumentPageHost and OfficialDocumentReader against double-skeleton blinks and stuck trade-name loads', () => {
    const host = readFileSync(
      resolve(process.cwd(), 'apps/app/src/features/library/DocumentPageHost.tsx'),
      'utf8',
    );
    const reader = readFileSync(
      resolve(process.cwd(), 'apps/app/src/features/library/OfficialDocumentReader.tsx'),
      'utf8',
    );
    // Reader keyed by canonical identity + preparedTarget applied synchronously without blanking.
    expect(host).toContain('canonicalDocumentId(current.documentId)');
    expect(host).toContain('instructionDocument() ?? registryFreeDocument()');
    expect(host).toContain('tryRedirectTradeNameToCanonicalMnn');
    expect(host).toContain('findPointerDocumentIdForTarget');
    // OfficialDocumentReader must not use suspending createResource for codebook or KR briefings.
    expect(reader).not.toContain('createResource');
    expect(reader).toContain('const initialSliceCount = createMemo(');
  });
});

describe('medication links during a core reload', () => {
  const target = 'esklp.mnn.агомелатин';
  const branded: CompiledDrugRecord = {
    slug: 'агомелатин',
    inn: 'Агомелатин',
    tradeNames: ['Вальдоксан'],
    sourceDocIds: ['drug.rf.a85116d66a70d48ce339.instruction', 'drug.allmed.3275'],
    atc: [],
    textbookGroups: [],
    officialGroups: [],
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
    children: null,
    combinations: { avoid: [] },
    schemas: [],
    antidotes: [],
    forms: [],
    verified: true,
  };
  const codebook: LoadedDrugCodebook = {
    pack: {
      schemaVersion: 1,
      builtAt: '',
      stats: {
        sourceRecords: 1,
        uniqueDrugs: 1,
        icd10CodesUsed: 0,
        icd11CodesUsed: 0,
        customConditions: 0,
        effectsCount: 0,
        receptorsCount: 0,
        textbookGroupsCount: 0,
      },
      dict: {
        icd10: {},
        icd11: {},
        icd10To11: {},
        cond: {},
        eff: {},
        rec: {},
        mon: {},
        ant: {},
        grp: {},
        formDesc: {},
      },
      drugs: [branded],
    },
    bySlug: new Map([[branded.slug, branded]]),
    byInn: new Map([[branded.slug, branded]]),
    byTradeName: new Map([['вальдоксан', branded]]),
    byDocId: new Map(branded.sourceDocIds.map((id) => [id, branded])),
  };

  it.each([
    'drug.rf.a85116d66a70d48ce339.instruction',
    'drug.allmed.3275',
    'esklp.tn.brand',
    'grls.missing',
  ])('uses the bundled codebook for a missing %s without a core listing', (id) => {
    expect(indexedTradeNameHint(id, 'Вальдоксан®', codebook, null)).toEqual({
      tradeName: 'Вальдоксан®',
      normalizedInn: 'агомелатин',
      candidateMnnIds: [target],
    });
  });

  it('handles symbols, dosage labels and titles in the index', () => {
    expect(esklpMnnDocumentIdFromInn('АГОМЕЛАТИН™©')).toBe(target);
    expect(
      indexedTradeNameHint('grls.missing', 'Вальдоксан® 25 мг', codebook, null)?.candidateMnnIds,
    ).toEqual([target]);
    expect(
      indexedTradeNameHint('grls.missing', 'Вальдоксан® таблетки 25 мг', codebook, null)
        ?.candidateMnnIds,
    ).toEqual([target]);
    expect(indexedTradeNameHint('grls.missing', 'Неизвестный препарат', codebook, null)).toBeNull();
  });

  it('resolves a unique EAEU instruction identity using the comparison index with no codebook', () => {
    const comparison = createComparisonIndex({
      schemaVersion: COMPARISON_INDEX_SCHEMA_VERSION,
      basis: { esklp: { edition: '' }, grls: { edition: '' }, modules: [] },
      modules: ['minimed.medications.nervous-system.ru'],
      forms: [],
      cards: [
        { s: 'агомелатин', n: 'АГОМЕЛАТИН', a: [], g: [], f: [], r: 0, t: 0, m: 0, h: 0, x: null },
      ],
      documents: { 'drug.rf.eaeu': { c: [0], m: 0, t: 'Вальдоксан®', k: 0, s: 0, f: -1, y: 0 } },
    });
    expect(indexedTradeNameHint('drug.rf.eaeu', undefined, null, comparison)).toEqual({
      tradeName: 'Вальдоксан®',
      normalizedInn: 'агомелатин',
      candidateMnnIds: [target],
    });
  });

  it('derives the exact existing core pointer for the uninstalled group', async () => {
    expect(await medicationPointerId(target)).toBe(
      'core.catalog.pointer.medication.esklp.mnn.агомелатин-19e0d665ffe0998f',
    );
  });

  it('recognizes an ESKLP trade card independently of its source type', () => {
    expect(
      extractTradeNameRedirectHint(
        makeDoc({
          id: 'esklp.tn.brand',
          sourceType: 'official_registry_summary',
          title: 'Вальдоксан®',
          metadata: { inn: 'АГОМЕЛАТИН', tradeName: 'Вальдоксан®' },
        }),
      )?.candidateMnnIds,
    ).toEqual([target]);
  });

  it('retries an exact missing read on the replacement core, not a full navigation scan', async () => {
    const found: MedicalDocument = {
      id: target,
      title: 'АГОМЕЛАТИН',
      shortTitle: null,
      sourceType: 'official_registry_summary',
      status: 'active',
      specialties: [],
      versionId: 'v1',
      versionLabel: '1',
      effectiveFrom: null,
      metadata: { contentMode: 'esklp-mnn' },
      sections: [],
    };
    const replacement = { getDocument: vi.fn(async () => ok(found)) };
    let current: Pick<MedicalCore, 'getDocument'>;
    const original: Pick<MedicalCore, 'getDocument'> = {
      getDocument: vi.fn(async () => {
        current = replacement;
        return err({ code: 'CONTENT_NOT_FOUND' as const, message: 'Document not found' });
      }),
    };
    current = original;
    expect(await readMedicationOnCurrentCore(original, () => current, target)).toEqual(ok(found));
    expect(replacement.getDocument).toHaveBeenCalledExactlyOnceWith(target);
  });
});
