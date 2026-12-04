// Build from the exact, already restored core; no edits to the released database.
import { Database } from 'bun:sqlite';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import type { SearchDocumentDescriptor } from '@localmed/contracts';
import {
  buildPreparedNameIndex,
  PREPARED_NAME_INDEX_FILE,
  readPreparedNameIndex,
} from '@localmed/core/prepared-name-index';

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
