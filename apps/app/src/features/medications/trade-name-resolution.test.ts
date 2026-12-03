import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { MedicalDocument, MedicalDocumentSummary } from '@localmed/contracts';
import { describe, expect, it } from 'vitest';

import {
  esklpMnnDocumentIdFromInn,
  extractTradeNameRedirectHint,
  findPointerDocumentIdForTarget,
  isDocumentNotFoundError,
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
