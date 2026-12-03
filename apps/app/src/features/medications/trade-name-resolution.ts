import type { MedicalDocument, MedicalDocumentSummary } from '@localmed/contracts';

import { canonicalDocumentId } from '@/state/document-identity';

const ESKLP_MNN_PREFIX = 'esklp.mnn.';
const INSTRUCTION_TITLE_SUFFIX = /:\s*(?:инструкция|общая характеристика|листок-вкладыш).*$/iu;

export interface TradeNameRedirectHint {
  readonly tradeName: string;
  readonly normalizedInn: string;
  readonly candidateMnnIds: readonly string[];
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

export function normalizeMedicationLookupKey(value: string): string {
  return value.toLocaleLowerCase('ru-RU').replaceAll('ё', 'е').replace(/\s+/gu, ' ').trim();
}

/**
 * Turns a Russian INN (including combinations like «Домперидон+Омепразол») into the slug format
 * used by ЕСКЛП substance document ids (`esklp.mnn.домперидон`, `esklp.mnn.домперидон-омепразол`).
 */
export function esklpMnnDocumentIdFromInn(inn: string): string | null {
  const normalized = normalizeMedicationLookupKey(inn)
    .replace(/[+\s/_]+/gu, '-')
    .replace(/-+/gu, '-')
    .replace(/^-|-$/gu, '');
  return normalized ? `${ESKLP_MNN_PREFIX}${normalized}` : null;
}

/**
 * Extracts trade-name highlight and ordered canonical МНН candidate document ids from a drug
 * instruction or reference monograph without requiring a full navigation listing first.
 */
export function extractTradeNameRedirectHint(
  document: Pick<MedicalDocument, 'id' | 'title' | 'sourceType' | 'metadata'>,
): TradeNameRedirectHint | null {
  if (
    document.sourceType !== 'official_drug_instruction' &&
    document.sourceType !== 'allmed_reference'
  ) {
    return null;
  }
  const meta = document.metadata;
  const tradeName =
    nonEmptyString(meta['tradeName']) ??
    document.title.replace(INSTRUCTION_TITLE_SUFFIX, '').trim();
  if (!tradeName) return null;

  const rawInn = nonEmptyString(meta['standardizedInn']) ?? nonEmptyString(meta['inn']) ?? '';
  const normalizedInn = rawInn ? normalizeMedicationLookupKey(rawInn) : '';

  const candidates = new Set<string>();
  const linkedMnn = nonEmptyString(meta['linkedMnnDocumentId']);
  if (linkedMnn && linkedMnn !== document.id) candidates.add(linkedMnn);
  const directMnn = nonEmptyString(meta['mnnDocumentId']);
  if (directMnn && directMnn !== document.id) candidates.add(directMnn);
  const derivedMnn = rawInn ? esklpMnnDocumentIdFromInn(rawInn) : null;
  if (derivedMnn && derivedMnn !== document.id) candidates.add(derivedMnn);

  return {
    tradeName,
    normalizedInn,
    candidateMnnIds: [...candidates],
  };
}

/**
 * Finds the core catalog pointer standing in for an uninstalled target document id (for example,
 * `core.catalog.pointer.medication.esklp.mnn.домперидон-...` for `esklp.mnn.домперидон`).
 */
export function findPointerDocumentIdForTarget(
  documents: readonly Pick<MedicalDocumentSummary, 'id' | 'sourceType' | 'metadata'>[],
  targetDocumentId: string,
): string | null {
  for (const item of documents) {
    if (item.sourceType !== 'core_catalog_pointer') continue;
    const target = item.metadata?.['targetDocumentId'];
    if (target === targetDocumentId || canonicalDocumentId(item.id) === targetDocumentId) {
      return item.id;
    }
  }
  return null;
}

/**
 * Errors crossing worker boundaries can lose their structured error code, so check both code and
 * message consistently when distinguishing missing documents from storage faults.
 */
export function isDocumentNotFoundError(error: {
  readonly code?: string;
  readonly message: string;
}): boolean {
  return error.code === 'CONTENT_NOT_FOUND' || error.message.includes('Document not found');
}
