import type { MedicalCore, MedicalDocumentSummary } from '@localmed/contracts';
import type { DocumentLinkPreview } from '@/features/library/document-medication-links';
import { parseClinicalMedicationLinks } from '@/features/medications/clinical-medication-links';

type Reader = Pick<MedicalCore, 'getDocumentSummary' | 'getDocument'>;

/** A module can be updated after the name index was built. Don't attach a new quotation to an old anchor. */
async function readSameVersion(
  core: Reader,
  {
    id,
    versionId,
    sourceChecksum,
  }: Pick<MedicalDocumentSummary, 'id' | 'versionId' | 'sourceChecksum'>,
) {
  const result = await (core.getDocumentSummary?.(id) ?? core.getDocument(id));
  if (
    !result.ok ||
    result.value.id !== id ||
    result.value.versionId !== versionId ||
    (sourceChecksum !== undefined && result.value.sourceChecksum !== sourceChecksum)
  )
    return undefined;
  return result.value;
}

export async function readLinkDefinition(
  core: Reader | undefined,
  definition: DocumentLinkPreview['definition'],
): Promise<string | undefined> {
  if (typeof definition === 'string') return definition;
  if (!core) return undefined;
  const doc = await readSameVersion(core, definition);
  const value = doc?.metadata?.['canonicalDefinition'];
  if (!value || typeof value !== 'object' || !('text' in value) || typeof value.text !== 'string')
    return undefined;
  return value.text.trim() || undefined;
}

/** Full listings already contain evidence. A compact listing points only to relevant recommendations. */
export async function loadClinicalMedicationLinks(
  core: Reader,
  listed: readonly MedicalDocumentSummary[],
  mnnId: string,
) {
  const sources = listed.filter((row) => {
    if (row.sourceType !== 'core_catalog_pointer' || row.metadata?.['catalogFamily'] !== 'clinical')
      return false;
    const ids = row.metadata['linkedMedicationIds'];
    return Array.isArray(ids)
      ? ids.includes(mnnId)
      : Boolean(row.metadata?.['clinicalMedicationLinks']);
  });
  const resolved: MedicalDocumentSummary[] = [];
  for (let start = 0; start < sources.length; start += 8) {
    const batch = await Promise.all(
      sources
        .slice(start, start + 8)
        .map((row) =>
          row.metadata?.['clinicalMedicationLinks'] ? row : readSameVersion(core, row),
        ),
    );
    for (const item of batch) {
      if (!item) throw new Error('Не удалось открыть связанную рекомендацию этой версии.');
      resolved.push(item);
    }
  }
  return parseClinicalMedicationLinks(resolved, mnnId);
}
