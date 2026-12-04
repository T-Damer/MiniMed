import { QueryDocumentIndex } from '@localmed/core/query-document-index';
import { type NameVocabulary, searchSubjectText } from '@localmed/search-lexical';
import type { SearchDocumentDescriptor } from '@localmed/storage';

export const PREPARED_NAME_INDEX_FILE = 'core-name-index.json.gz';
const FORMAT = 1;

export interface PreparedNameIndex {
  readonly vocabulary: NameVocabulary;
  quickNameIds(query: string): ReadonlySet<string>;
}

interface IndexArtifact {
  readonly format: number;
  readonly coreChecksum: string;
  readonly documents: readonly string[];
  readonly names: readonly (readonly [string, readonly number[]])[];
  readonly words: readonly string[];
  readonly weights: readonly number[];
}

/** The compiler uses the same normalization and dictionary as the existing runtime search. */
export function buildPreparedNameIndex(
  coreChecksum: string,
  documents: readonly SearchDocumentDescriptor[],
  identityNames: readonly string[],
): IndexArtifact {
  const index = new QueryDocumentIndex(documents);
  const ids = [...index.byId.keys()].sort();
  const ordinals = new Map(ids.map((id, ordinal) => [id, ordinal]));
  const vocabulary = index.nameVocabulary(identityNames);
  return {
    format: FORMAT,
    coreChecksum,
    documents: ids,
    names: index.quickNameEntries().map(([name, targets]) => [
      name,
      targets.map((id) => {
        const ordinal = ordinals.get(id);
        if (ordinal === undefined) throw new Error('Prepared name has no document.');
        return ordinal;
      }),
    ]),
    words: vocabulary.words,
    weights: Array.from(vocabulary.weights),
  };
}

function sortedStrings(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.every(
      (item, i) => typeof item === 'string' && item.length > 0 && (i === 0 || value[i - 1] < item),
    )
  );
}

/** Validate before use. A stale/malformed sidecar is never allowed to select a source document. */
export function readPreparedNameIndex(
  value: unknown,
  expectedChecksum: string,
): PreparedNameIndex | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Record<string, unknown>;
  if (raw['format'] !== FORMAT || raw['coreChecksum'] !== expectedChecksum) return undefined;
  const { documents, names, words, weights } = raw;
  if (
    !sortedStrings(documents) ||
    !sortedStrings(words) ||
    !Array.isArray(names) ||
    !Array.isArray(weights) ||
    weights.length !== words.length + 1 ||
    weights[0] !== 0 ||
    !weights.every(
      (weight, i) =>
        Number.isSafeInteger(weight) &&
        weight >= 0 &&
        weight <= 0xffffffff &&
        (i === 0 || weights[i - 1] < weight),
    )
  )
    return undefined;

  const entries: (readonly [string, readonly number[]])[] = [];
  let previous: string | undefined;
  for (const entry of names) {
    if (!Array.isArray(entry) || entry.length !== 2) return undefined;
    const [name, ids] = entry;
    if (
      typeof name !== 'string' ||
      !name ||
      (previous !== undefined && previous >= name) ||
      !Array.isArray(ids) ||
      !ids.length ||
      !ids.every(
        (id, i) =>
          Number.isSafeInteger(id) &&
          id >= 0 &&
          id < documents.length &&
          (i === 0 || ids[i - 1] < id),
      )
    )
      return undefined;
    entries.push([name, ids]);
    previous = name;
  }
  return {
    vocabulary: { words, weights: Uint32Array.from(weights) },
    quickNameIds(query) {
      const wanted = searchSubjectText(query);
      let low = 0;
      let high = entries.length;
      while (low < high) {
        const middle = (low + high) >>> 1;
        if ((entries[middle]?.[0] ?? '') < wanted) low = middle + 1;
        else high = middle;
      }
      const entry = entries[low];
      return new Set(entry?.[0] === wanted ? entry[1].map((id) => documents[id] as string) : []);
    },
  };
}
