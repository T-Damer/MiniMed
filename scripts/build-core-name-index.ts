// Build from the exact, already restored core; no edits to the released database.
import { Database } from 'bun:sqlite';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import type { SearchDocumentDescriptor } from '@localmed/contracts';
import {
  type CatalogKind,
  type CatalogRow,
  catalogRow,
  OFFLINE_CATALOG_FILE,
  readOfflineCatalog,
} from '@localmed/core/offline-catalog';
import {
  buildPreparedNameIndex,
  PREPARED_NAME_INDEX_FILE,
  readPreparedNameIndex,
} from '@localmed/core/prepared-name-index';

/** Build a standalone name catalog. Only exact canonical titles bind an alias to a document. */
function buildOfflineRows(db: Database): CatalogRow[] {
  const names = new Map<string, string[]>();
  for (const { canonical_term, alias, category } of db
    .query<{ canonical_term: string; alias: string; category: string | null }, []>(
      'SELECT canonical_term,alias,category FROM aliases ORDER BY alias,rowid',
    )
    .all()) {
    const key =
      (category === 'medication'
        ? 'medication'
        : category === 'clinical-recommendation'
          ? 'clinical'
          : 'reference') +
      '#' +
      canonical_term;
    const list = names.get(key) ?? [];
    list.push(alias);
    names.set(key, list);
  }
  const rows: CatalogRow[] = [];
  const documents = db
    .query<{ id: string; title: string; short_title: string | null; fields: string }, []>(
      `SELECT id,title,short_title,json_extract(metadata_json,'$.catalogFamily','$.mkbCode','$.icd10Codes',
    '$.keywords','$.declaredAliases','$.navigationAliases','$.standardizedInn','$.nameLat','$.tradeName') fields
    FROM documents ORDER BY id`,
    )
    .all();
  for (const doc of documents) {
    const fields: unknown[] = JSON.parse(doc.fields);
    const [family, code] = fields;
    const kind: CatalogKind =
      family === 'medication'
        ? 'medication'
        : family === 'clinical'
          ? 'clinical-recommendation'
          : code
            ? 'icd10'
            : 'reference';
    const labels = [doc.short_title, ...fields.slice(1).flat()].filter(
      (value): value is string => typeof value === 'string',
    );
    rows.push(
      catalogRow(doc.id, doc.title, kind, [
        ...labels,
        ...(names.get(String(family) + '#' + doc.title) ?? []),
      ]),
    );
  }
  const identities = db
    .query<
      { target_id: string; module_id: string; title: string; kind: string; names: string },
      []
    >(
      `SELECT t.target_id,t.module_id,t.title,t.kind,json_group_array(i.name) AS names
    FROM core_identity_targets t JOIN core_identities i USING(target_id,module_id)
    GROUP BY t.target_id,t.module_id ORDER BY t.target_id,t.module_id`,
    )
    .all();
  for (const entry of identities) {
    rows.push(
      catalogRow(
        entry.module_id + '#' + entry.target_id,
        entry.title,
        ['term', 'abbreviation', 'syndrome', 'symptom'].includes(entry.kind)
          ? 'definition'
          : 'reference',
        JSON.parse(entry.names),
      ),
    );
  }
  return rows;
}

const content = resolve(import.meta.dirname, '../apps/app/public/content');
const report: { outputChecksum: string } = JSON.parse(
  await readFile(resolve(content, 'core-report.json'), 'utf8'),
);
const corePath = resolve(content, 'core.db');
const hash = new Bun.CryptoHasher('sha256');
for await (const chunk of Bun.file(corePath).stream()) hash.update(chunk);
if (`sha256:${hash.digest('hex')}` !== report.outputChecksum)
  throw new Error('Core edition checksum mismatch');
const database = new Database(corePath, { readonly: true });
try {
  const rows = database
    .query<
      {
        id: string;
        title: string;
        short_title: string | null;
        source_type: string;
        declared_aliases: string | null;
        navigation_aliases: string | null;
        terminology: string | null;
      },
      []
    >(
      `SELECT id, title, short_title, source_type,
      json_extract(metadata_json, '$.declaredAliases') AS declared_aliases,
      json_extract(metadata_json, '$.navigationAliases') AS navigation_aliases,
      json_extract(metadata_json, '$.terminology') AS terminology FROM documents`,
    )
    .all();
  const documents: SearchDocumentDescriptor[] = rows.map((row) => ({
    id: row.id,
    title: row.title,
    shortTitle: row.short_title,
    sourceType: row.source_type,
    metadata: {
      declaredAliases: JSON.parse(row.declared_aliases ?? 'null'),
      navigationAliases: JSON.parse(row.navigation_aliases ?? 'null'),
      terminology: JSON.parse(row.terminology ?? 'null'),
    },
    ageGroups: [],
  }));
  const identityNames = database
    .query<{ name: string }, []>('SELECT DISTINCT name FROM core_identities ORDER BY name')
    .all()
    .map(({ name }) => name);
  const artifact = buildPreparedNameIndex(report.outputChecksum, documents, identityNames);
  if (!readPreparedNameIndex(artifact, report.outputChecksum))
    throw new Error('Invalid generated name index');
  const catalog = { edition: report.outputChecksum, rows: buildOfflineRows(database) };
  readOfflineCatalog(catalog, report.outputChecksum);
  const catalogFile = resolve(content, OFFLINE_CATALOG_FILE);
  const compressedCatalog = gzipSync(JSON.stringify(catalog));
  await writeFile(catalogFile + '.building', compressedCatalog);
  await rename(catalogFile + '.building', catalogFile);
  console.log(
    `Offline catalog: ${catalog.rows.length} entries, ${compressedCatalog.byteLength} compressed bytes`,
  );
  const output = resolve(content, PREPARED_NAME_INDEX_FILE);
  const temporary = output + '.building';
  try {
    const json = JSON.stringify(artifact);
    const compressed = gzipSync(json);
    await writeFile(temporary, compressed);
    await rename(temporary, output);
    console.log(
      `Prepared names: ${artifact.documents.length} documents, ${artifact.names.length} names, ${artifact.words.length} words, ${compressed.byteLength} compressed bytes`,
    );
  } finally {
    await rm(temporary, { force: true });
  }
} finally {
  database.close();
}
