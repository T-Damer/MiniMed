import type { ContentModuleCatalogEntry } from '@localmed/contracts';
import type { ComparisonIndex } from '@/features/drug-comparison/comparison-index';
import { normalizeAtcCode } from '@/features/medications/atc-code';
import type { AtcSubstance, AtcTree, AtcTreeNode } from '@/features/medications/atc-tree';
import { displayDrugName } from '@/features/medications/drug-screen';

const PREFIX = 'esklp.mnn.';

/** Project only installed leaves. A substance can also belong to groups outside its own pack.
 * An incomplete directory must fall back to the installed data, never silently omit leaves. */
export function indexedAtcSubstances(
  modules: readonly Pick<ContentModuleCatalogEntry, 'documents' | 'previewDocumentCount'>[],
  index: Pick<ComparisonIndex, 'asset' | 'cardBySlug'>,
): readonly AtcSubstance[] | null {
  const leaves = new Map<string, AtcSubstance>();
  for (const module of modules) {
    if ((module.previewDocumentCount ?? 0) > module.documents.length) return null;
    for (const { documentId, status } of module.documents) {
      if (status !== 'active' || !documentId.startsWith(PREFIX)) continue;
      const position = index.cardBySlug.get(documentId.slice(PREFIX.length));
      const card = position === undefined ? undefined : index.asset.cards[position];
      if (!card) return null;
      const codes = new Set<string>();
      for (const raw of [...card.a, ...(card.q ?? []).flat()]) {
        const normalized = normalizeAtcCode(raw);
        if (normalized) codes.add(normalized.code);
      }
      leaves.set(documentId, {
        documentId,
        name: displayDrugName(card.n),
        codes: [...codes].sort(),
      });
    }
  }
  return [...leaves.values()];
}

/** A full ATC code selects only its own leaves under the chemical subgroup. */
export function atcNode(tree: AtcTree, code: string): AtcTreeNode | undefined {
  if (code.length !== 7) return tree.nodes.get(code);
  const parent = tree.nodes.get(code.slice(0, 5));
  const entries = parent?.entries.filter((entry) => entry.codes.includes(code));
  if (!parent || !entries?.length) return undefined;
  return {
    ...parent,
    code,
    parentCode: parent.code,
    children: [],
    entries,
    substanceCount: entries.length,
  };
}
