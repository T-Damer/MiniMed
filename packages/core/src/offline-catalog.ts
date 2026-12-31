import { normalizeTransientSurfaceText } from '@localmed/search-lexical';

export const OFFLINE_CATALOG_FILE = 'offline-catalog.json.gz';
const KINDS = [
  'clinical-recommendation',
  'medication',
  'icd10',
  'reference',
  'definition',
] as const;
export type CatalogKind = (typeof KINDS)[number];
export type CatalogRow = readonly [id: string, title: string, kind: CatalogKind, keys: string];
export interface CatalogHit {
  readonly id: string;
  readonly title: string;
  readonly kind: CatalogKind;
  readonly match: string;
}

/** One row per source identity. The first line is always the title, then the source's other names. */
export function catalogRow(
  id: string,
  title: string,
  kind: CatalogKind,
  names: readonly string[],
): CatalogRow {
  const keys = new Set([title, ...names].map(normalizeTransientSurfaceText).filter(Boolean));
  return [id, title, kind, [...keys].join('\n')];
}

export function readOfflineCatalog(data: unknown, checksum: string): readonly CatalogRow[] {
  if (
    !data ||
    typeof data !== 'object' ||
    !('edition' in data) ||
    data.edition !== checksum ||
    !('rows' in data) ||
    !Array.isArray(data.rows) ||
    !data.rows.length ||
    !data.rows.every(
      (row: unknown): row is CatalogRow =>
        Array.isArray(row) &&
        row.length === 4 &&
        row.every((field) => typeof field === 'string' && field.length > 0) &&
        KINDS.includes(row[2]),
    )
  ) {
    throw new Error('Unexpected offline catalog or edition');
  }
  return data.rows;
}

export function searchOfflineCatalog(rows: readonly CatalogRow[], query: string): CatalogHit[] {
  const wanted = normalizeTransientSurfaceText(query);
  if (wanted.length < 2) return [];
  const parts = wanted.split(' ');
  const code = /^[a-z]\d{2}(?:\.\d+)?$/u.test(wanted);
  const hits: { rank: number; hit: CatalogHit }[] = [];
  for (const [id, title, kind, keys] of rows) {
    if (
      !keys.includes(wanted) &&
      (parts.length === 1 || !parts.every((part) => keys.includes(part)))
    )
      continue;
    let rank = 6;
    let match = '';
    for (const name of keys.split('\n')) {
      const priority =
        name === wanted
          ? 0
          : name.startsWith(wanted)
            ? 1
            : name.includes(' ' + wanted)
              ? 2
              : name.includes(wanted)
                ? 3
                : parts.every((part) => name.includes(part))
                  ? 4
                  : 5;
      if (priority < rank) {
        rank = priority;
        match = name;
      }
      if (rank === 0) break;
    }
    hits.push({ rank, hit: { id, title, kind, match } });
  }
  return hits
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        (code ? Number(b.hit.kind === 'icd10') - Number(a.hit.kind === 'icd10') : 0) ||
        a.hit.match.length - b.hit.match.length ||
        KINDS.indexOf(a.hit.kind) - KINDS.indexOf(b.hit.kind) ||
        a.hit.title.length - b.hit.title.length,
    )
    .slice(0, 20)
    .map(({ hit }) => hit);
}
