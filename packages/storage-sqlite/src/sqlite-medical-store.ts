import {
  type ContentPackSeed,
  ContentPackSeedSchema,
  type CoreIdentityHit,
  CoreIdentityHitSchema,
  type DefinitionReferenceReply,
  type DefinitionReferenceRequest,
  type EmbeddingProfile,
  normalizeCoreIdentityName,
  type SearchFilters,
  type ToolDefinitionRecord,
  ToolDefinitionRecordSchema,
} from '@localmed/contracts';
import {
  type AliasRecord,
  type ChunkRecord,
  type DocumentRecord,
  parseJsonObject,
  parseJsonStringArray,
  type SectionRecord,
} from '@localmed/domain';
import {
  AliasRowIndex,
  medicationSpellingParts,
  normalizeTransientSurfaceText,
} from '@localmed/search-lexical';
import type {
  DocumentIdentity,
  DocumentTitlePageRequest,
  DocumentTitleRow,
  LexicalHit,
  LexicalMatch,
  LexicalSearchRequest,
  LookupAliasSelection,
  MedicalStore,
  SearchDocumentDescriptor,
  StorageHealth,
  VectorHit,
  VectorScore,
  VectorSearchRequest,
} from '@localmed/storage';
import sqlite3InitModule, {
  type BindableValue,
  type BindingSpec,
  type Database,
  type PreparedStatement,
  type Sqlite3Static,
  type SqlValue,
} from '@sqlite.org/sqlite-wasm';

import {
  CompactTextReader,
  type StoredDocumentBriefing,
  type StoredMediaAsset,
} from './compact-text';
import { createDefinitionReferenceDispatch } from './definition-reference-dispatch';
import { SCHEMA_SQL } from './generated/schema';
import { findInstalledPackFile, resolveOpfsCacheFile } from './opfs-cache-identity';
import {
  createStreamChunkImporter,
  parseContentSchemaVersion,
  sahPoolContextName,
} from './opfs-pack';
import {
  readBlob,
  readNullableNumber,
  readNullableString,
  readNumber,
  readString,
  type SqlRow,
} from './row-readers';
import { yieldToEventLoop } from './yield-to-event-loop';

type SahPool = Awaited<ReturnType<Sqlite3Static['installOpfsSAHPoolVfs']>>;

export const SQLITE_WASM_DESERIALIZE_MAX_BYTES = 32 * 1024 * 1024;
/**
 * Start each SQLite-WASM instance at 16 MiB instead of 64 MiB: Emscripten grows linear memory on
 * demand (`ALLOW_MEMORY_GROWTH=1`) when an in-memory pack needs more, while every OPFS worker
 * (`core.db`, shelf shards, large modules) stays ~48 MiB lighter — critical under iOS WebKit's
 * strict per-process Jetsam ceiling.
 */
const SQLITE_WASM_INITIAL_MEMORY_BYTES = 16 * 1024 * 1024;
const SQLITE_OPFS_CACHE_SIZE_KIB = -2000;
/** Free file slots a pool keeps beyond its files: an import needs one, and a journal takes one. */
const OPFS_POOL_SPARE_SLOTS = 2;
const OPFS_POOL_GROWTH_STEP = 8;

let sqliteModulePromise: Promise<Sqlite3Static> | undefined;
const sahPoolPromises = new Map<string, Promise<SahPool>>();

async function getSqliteModule(): Promise<Sqlite3Static> {
  sqliteModulePromise ??= (
    sqlite3InitModule as (config?: { readonly INITIAL_MEMORY?: number }) => Promise<Sqlite3Static>
  )({
    INITIAL_MEMORY: SQLITE_WASM_INITIAL_MEMORY_BYTES,
  });
  return sqliteModulePromise;
}

function applyOpfsRuntimePragmas(database: Database, cacheSizeKiB: number): void {
  database.exec(`PRAGMA cache_size = ${cacheSizeKiB}`);
}

/**
 * An import writes into a free file slot of the pool. A pool made for one database has its six; a
 * pool that holds a whole library of module files grows by a step whenever fewer than the spare
 * slots are free, so installing the 800th file costs the same as the first.
 */
async function ensureFreePoolSlots(pool: SahPool, growthStep: number): Promise<void> {
  const free = pool.getCapacity() - pool.getFileCount();
  if (free >= OPFS_POOL_SPARE_SLOTS) return;
  await pool.addCapacity(Math.max(growthStep, OPFS_POOL_SPARE_SLOTS - free));
}

async function getSahPool(sqlite: Sqlite3Static, poolName: string): Promise<SahPool> {
  const existing = sahPoolPromises.get(poolName);
  if (existing) return existing;
  const created = sqlite.installOpfsSAHPoolVfs({
    name: poolName,
    directory: `.${poolName}`,
    initialCapacity: 6,
  });
  sahPoolPromises.set(poolName, created);
  try {
    return await created;
  } catch (cause) {
    sahPoolPromises.delete(poolName);
    throw cause;
  }
}

/** Size of this thread's sqlite wasm heap, which only ever grows: the memory SQLite has needed. */
export async function sqliteWasmHeapBytes(): Promise<number> {
  return (await getSqliteModule()).wasm.heap8u().byteLength;
}

/** Files of an OPFS pool, as the names the pool knows them by (`/<database>`). */
export async function listOpfsPoolFiles(poolName: string): Promise<readonly string[]> {
  const pool = await getSahPool(await getSqliteModule(), poolName);
  return pool.getFileNames();
}

/** Deletes files of an OPFS pool that no open connection uses; returns how many were removed. */
export async function unlinkOpfsPoolFiles(
  poolName: string,
  names: readonly string[],
): Promise<number> {
  const pool = await getSahPool(await getSqliteModule(), poolName);
  let removed = 0;
  for (const name of names) if (pool.unlink(name)) removed += 1;
  return removed;
}

/** The bytes of one pool file (a copy), for a reader that needs the whole database in memory. */
export async function readOpfsPoolFile(poolName: string, name: string): Promise<Uint8Array | null> {
  const pool = await getSahPool(await getSqliteModule(), poolName);
  return pool.getFileNames().includes(name) ? await pool.exportFile(name) : null;
}

interface StoreHealthHints {
  readonly persistent: boolean;
  readonly installation: StorageHealth['installation'];
  readonly sizeBytes: number | null;
}

const MEMORY_HEALTH: StoreHealthHints = {
  persistent: false,
  installation: 'memory',
  sizeBytes: null,
};

async function fetchPack(url: string, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) {
      throw new Error(`Unable to load compiled content pack (${response.status}).`);
    }
    return response;
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === 'AbortError') {
      throw new Error(`Unable to load ${url}: request timed out.`);
    }
    throw cause;
  } finally {
    clearTimeout(timer);
  }
}

function readPackSchemaVersion(database: Database): number {
  try {
    return parseContentSchemaVersion(
      database.selectValue("SELECT value FROM app_metadata WHERE key = 'schema_version'"),
    );
  } catch {
    return parseContentSchemaVersion(
      database.selectValue('SELECT schema_version FROM content_packs ORDER BY id LIMIT 1'),
    );
  }
}

function hasTable(database: Database, tableName: string): boolean {
  return (
    Number(
      database.selectValue(
        "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?)",
        tableName,
      ),
    ) === 1
  );
}

/**
 * Total for import progress, in the same units as the streamed bytes. A server that compresses
 * in transit (Content-Encoding) reports the compressed length, while the browser streams the
 * inflated file, so that length is not a total of the streamed bytes: report it as unknown (0).
 */
export function opfsImportProgressTotal(
  headByteLength: number | null,
  contentEncoding: string | null,
  loaded: number,
): number {
  if (headByteLength === null) return 0;
  if (contentEncoding && contentEncoding.trim().toLowerCase() !== 'identity') return 0;
  // A hidden transfer encoding shows up as more bytes than the declared length.
  return loaded > headByteLength ? 0 : headByteLength;
}

/** Where the bytes of an OPFS-hosted pack come from when its pool does not hold them yet. */
export type OpfsPackSource =
  /** Fetch the file; the pool name carries its identity, a HEAD request its size. */
  | { readonly kind: 'url'; readonly url: string }
  /** Already installed by an earlier import: open it, never write it. */
  | { readonly kind: 'installed'; readonly byteLength: number }
  /**
   * A producer of the pack's exact bytes (for example a decoder that verifies a checksum when it
   * reaches the end). `open` runs only when the pool needs an import; a producer that throws leaves
   * no file behind, because the pool associates an imported file only after its last chunk.
   */
  | {
      readonly kind: 'stream';
      readonly byteLength: number;
      readonly open: () => () => Promise<Uint8Array | undefined>;
    };

/** An `installed` source whose file is absent from the pool: nothing may be imported silently. */
export class OpfsPackMissingError extends Error {
  public constructor(databaseName: string) {
    super(`Installed pack ${databaseName} is missing from OPFS.`);
    this.name = 'OpfsPackMissingError';
  }
}

async function importOpfsPack(
  pool: SahPool,
  url: string,
  databaseName: string,
  vfsName: string,
  fetchTimeoutMs: number,
  headByteLength: number | null,
  onProgress?: (loaded: number, total: number) => void,
): Promise<void> {
  const response = await fetchPack(url, fetchTimeoutMs);
  if (!response.body) throw new Error(`Unable to stream ${databaseName}.`);
  const contentEncoding = response.headers.get('content-encoding');
  const read = createStreamChunkImporter(response.body);
  let loaded = 0;
  await pool.importDb(vfsName, async () => {
    const bytes = await read();
    if (bytes) {
      loaded += bytes.byteLength;
      onProgress?.(loaded, opfsImportProgressTotal(headByteLength, contentEncoding, loaded));
    }
    return bytes;
  });
}

async function importOpfsStream(
  pool: SahPool,
  vfsName: string,
  byteLength: number,
  read: () => Promise<Uint8Array | undefined>,
  onProgress?: (loaded: number, total: number) => void,
): Promise<void> {
  let loaded = 0;
  await pool.importDb(vfsName, async () => {
    const bytes = await read();
    if (bytes) {
      loaded += bytes.byteLength;
      onProgress?.(loaded, byteLength);
    }
    return bytes;
  });
  if (loaded !== byteLength) {
    pool.unlink(vfsName);
    throw new Error(`Imported pack has ${loaded} bytes instead of ${byteLength}.`);
  }
}

async function fetchPackByteLength(url: string, timeoutMs: number): Promise<number | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { method: 'HEAD', signal: controller.signal });
    if (!response.ok) return null;
    const raw = response.headers.get('content-length');
    const byteLength = raw ? Number(raw) : Number.NaN;
    return Number.isFinite(byteLength) ? byteLength : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function queryRows(database: Database, sql: string, bind?: BindingSpec): SqlRow[] {
  const resultRows: Record<string, SqlValue>[] = [];
  if (bind === undefined) {
    database.exec(sql, { rowMode: 'object', resultRows });
  } else {
    database.exec(sql, { bind, rowMode: 'object', resultRows });
  }
  return resultRows;
}

function executeStatement(statement: PreparedStatement, values: readonly BindableValue[]): void {
  statement.bind(values).stepReset();
}

/** Work a whole-pack listing does before it lets queued messages (a document being opened) run. */
const LISTING_SLICE_MS = 4;
/** Time one listing query aims for, so a message waits for at most about one of them. */
const LISTING_QUERY_MS = 4;
const LISTING_FIRST_BATCH = 1;
const LISTING_MAX_BATCH = 512;

/** SQLite's NOCASE: ASCII letters fold, everything else compares as it is. */
function foldNoCase(text: string): string {
  return text.replace(/[A-Z]+/gu, (letters) => letters.toLowerCase());
}

/**
 * Reads a whole-pack listing in short queries over `documents` in rowid order, then orders the
 * result like `ORDER BY title COLLATE NOCASE, id`. A pack's documents carry metadata of up to a
 * few hundred KB each (a drug group: 130 KB on average) and a pack lists thousands of them, so one
 * query, or a title sort inside SQLite, blocks the pack worker for seconds and a document opened
 * meanwhile waits behind it. Between slices the event loop runs, so a point read is answered after
 * about one short query. `select` is a document query over `documents d` that returns
 * `d.rowid AS doc_rowid`, `d.id` and `d.title`, and has no WHERE or ORDER BY clause.
 */
async function listDocumentRows<T>(
  database: Database,
  select: string,
  toItem: (row: SqlRow) => T,
): Promise<T[]> {
  const listed: { readonly key: string; readonly id: string; readonly item: T }[] = [];
  let after = 0;
  let limit = LISTING_FIRST_BATCH;
  let sliceStartedAt = performance.now();
  for (;;) {
    let workStartedAt = performance.now();
    let batchWorkMs = 0;
    const rows = queryRows(database, `${select} WHERE d.rowid > ? ORDER BY d.rowid LIMIT ?`, [
      after,
      limit,
    ]);
    for (const row of rows) {
      listed.push({
        key: foldNoCase(readString(row, 'title')),
        id: readString(row, 'id'),
        item: toItem(row),
      });
      const now = performance.now();
      if (now - sliceStartedAt >= LISTING_SLICE_MS) {
        batchWorkMs += now - workStartedAt;
        await yieldToEventLoop();
        workStartedAt = sliceStartedAt = performance.now();
      }
    }
    const last = rows.at(-1);
    if (!last || rows.length < limit) break;
    after = readNumber(last, 'doc_rowid');
    const now = performance.now();
    const perRowMs = Math.max(batchWorkMs + now - workStartedAt, 0.05) / rows.length;
    limit = Math.min(
      LISTING_MAX_BATCH,
      limit * 2,
      Math.max(1, Math.floor(LISTING_QUERY_MS / perRowMs)),
    );
    if (now - sliceStartedAt >= LISTING_SLICE_MS) {
      await yieldToEventLoop();
      sliceStartedAt = performance.now();
    }
  }
  return listed
    .toSorted((left, right) =>
      left.key === right.key
        ? Number(left.id > right.id) - Number(left.id < right.id)
        : Number(left.key > right.key) - Number(left.key < right.key),
    )
    .map(({ item }) => item);
}

const SEARCH_METADATA_FIELDS = [
  'terminology',
  'declaredAliases',
  'navigationAliases',
  'catalogFamily',
  'ageGroups',
  'entityType',
  'conceptId',
  'contentMode',
  'sourceType',
  'documentKind',
  'interactiveAssessmentId',
  'interactiveCalculatorId',
  'interactiveRoute',
  'calculationRequired',
  'notLegalAdvice',
  // A core-catalog pointer and the full record it names (e.g. an ICD pointer and its mkb.db node)
  // must collapse into one search-result group before the ranker cuts to a fixed result count
  // (packages/core/src/query-group-ranking.ts::collapseGroupsByTargetDocument); that pass needs
  // this field on the same lean search projection every ranked document goes through.
  'targetDocumentId',
  // Query-time identity bridges (S3): МКБ codes of a card or recommendation (diagnosis → code →
  // recommendations) and the Latin name of a drug («nurofen» → «Нурофен»).
  'icd10Codes',
  'mkbCode',
  'nameLat',
  // Query-time source names («Красота и медицина», «Аллмед», «Минздрав»): the publisher of a
  // catalogue record, the label of a snapshot, the issuer of an act; and the ЕСКЛП substance a
  // product record is linked to (a drug card's overview line).
  'publisher',
  'sourceLabel',
  'issuer',
  'linkedMnnDocumentId',
  'inn',
  'standardizedInn',
  'tradeName',
] as const;
const LOOKUP_METADATA_FIELDS = [
  ...SEARCH_METADATA_FIELDS,
  'classificationParentTitle',
  'keywords',
  'primaryModuleId',
  'moduleIds',
  // Whom a recommendation is written for («Взрослые», «Дети»): two recommendations of one name
  // differ by it, and a result card has to say which is which.
  'ageCategories',
  // A drug card resolves its instructions and the recommendations naming it from this listing:
  // the full one carries every substance's whole product tree (megabytes per substance).
  'registrationNumber',
  'requestedRegistrationNumbers',
  'registrationNumbers',
  'sourceClass',
  'fetchedAt',
  // A scan is a worse «instruction of the substance» than a text of its own.
  'ocr',
] as const;
const READER_METADATA_FIELDS = [
  'canonicalDefinition',
  'definitionPreviewAnchor',
  'terminologyMentionAnchors',
  'clinicalMedicationLinks',
] as const;
const NAVIGATION_METADATA_FIELDS = [...LOOKUP_METADATA_FIELDS, ...READER_METADATA_FIELDS] as const;

// The navigation list uses the immediate parent title for ICD labels. Ancestors belong to the reader.
function metadataPaths(fields: readonly string[]): string {
  return fields
    .map((key) =>
      key === 'classificationParentTitle' ? "'$.classificationPath[0].title'" : `'$.${key}'`,
    )
    .join(', ');
}
const NAVIGATION_METADATA_PATHS = metadataPaths(NAVIGATION_METADATA_FIELDS);

function toAlias(row: SqlRow): AliasRecord {
  return {
    id: readString(row, 'id'),
    canonicalTerm: readString(row, 'canonical_term'),
    alias: readString(row, 'alias'),
    category: readNullableString(row, 'category'),
    weight: readNumber(row, 'weight'),
  };
}

// A reader needs the exact destination before the first tap. Leave prose and evidence in SQLite.
const LOOKUP_LINKS = `
  CASE WHEN json_type(d.metadata_json, '$.canonicalDefinition.text') = 'text'
    AND length(trim(json_extract(d.metadata_json, '$.canonicalDefinition.text'))) > 0
    THEN json_extract(d.metadata_json, '$.canonicalDefinition.sourceDocumentId',
      '$.canonicalDefinition.sourceAnchor', '$.canonicalDefinition.sourceSectionTitle')
    END AS definition_link,
  CASE WHEN json_array_length(d.metadata_json, '$.clinicalMedicationLinks') > 0
    THEN (SELECT json_group_array(DISTINCT json_extract(link.value,'$.mnnDocumentId'))
      FROM json_each(d.metadata_json,'$.clinicalMedicationLinks') link
      WHERE link.type = 'object' AND json_type(link.value,'$.mnnDocumentId') = 'text')
    END AS linked_medications,`;

function projectedMetadata(row: SqlRow, keys: readonly string[]): Record<string, unknown> {
  const values: unknown = JSON.parse(readString(row, 'metadata_fields'));
  if (!Array.isArray(values) || values.length !== keys.length)
    throw new Error('Invalid document metadata projection.');
  const fields: readonly unknown[] = values;
  const metadata: Record<string, unknown> = {};
  for (const [index, key] of keys.entries()) {
    const value = fields[index];
    if (value === null || value === undefined) continue;
    metadata[key] =
      key === 'calculationRequired' || key === 'notLegalAdvice' ? value === true : value;
  }
  if (typeof row['definition_link'] === 'string') {
    const source: unknown = JSON.parse(row['definition_link']);
    if (!Array.isArray(source) || source.length !== 3) throw new Error('Invalid definition link.');
    metadata['definitionLink'] = {
      sourceDocumentId: source[0],
      sourceAnchor: source[1],
      sourceSectionTitle: source[2],
    };
  }
  if (typeof row['linked_medications'] === 'string') {
    metadata['linkedMedicationIds'] = parseJsonStringArray(row['linked_medications']);
  }
  return metadata;
}

function toDocument(
  row: SqlRow,
  metadataFields: readonly string[] = NAVIGATION_METADATA_FIELDS,
): DocumentRecord {
  return {
    id: readString(row, 'id'),
    contentPackId: readString(row, 'content_pack_id'),
    title: readString(row, 'title'),
    shortTitle: readNullableString(row, 'short_title'),
    sourceType: readString(row, 'source_type'),
    status: readString(row, 'status'),
    specialties: parseJsonStringArray(readString(row, 'specialty_json')),
    metadata:
      'metadata_fields' in row
        ? projectedMetadata(row, metadataFields)
        : parseJsonObject(readString(row, 'metadata_json')),
    version: {
      id: readString(row, 'version_id'),
      documentId: readString(row, 'id'),
      versionLabel: readString(row, 'version_label'),
      effectiveFrom: readNullableString(row, 'effective_from'),
      effectiveTo: readNullableString(row, 'effective_to'),
      sourceChecksum: readString(row, 'source_checksum'),
      extractedAt: readString(row, 'extracted_at'),
    },
  };
}

function toSection(row: SqlRow): SectionRecord {
  return {
    id: readString(row, 'section_id'),
    documentVersionId: readString(row, 'document_version_id'),
    parentSectionId: readNullableString(row, 'parent_section_id'),
    title: readString(row, 'section_title'),
    normalizedTitle: readString(row, 'normalized_title'),
    sectionType: readNullableString(row, 'section_type'),
    depth: readNumber(row, 'depth'),
    orderIndex: readNumber(row, 'section_order_index'),
    pageStart: readNullableNumber(row, 'section_page_start'),
    pageEnd: readNullableNumber(row, 'section_page_end'),
    anchor: readString(row, 'section_anchor'),
    sectionPath: parseJsonStringArray(readString(row, 'path_json')),
  };
}

function toChunk(row: SqlRow): ChunkRecord {
  return {
    id: readString(row, 'chunk_id'),
    documentVersionId: readString(row, 'document_version_id'),
    sectionId: readString(row, 'section_id'),
    orderIndex: readNumber(row, 'chunk_order_index'),
    originalText: readString(row, 'original_text'),
    normalizedText: readString(row, 'normalized_text'),
    pageStart: readNullableNumber(row, 'chunk_page_start'),
    pageEnd: readNullableNumber(row, 'chunk_page_end'),
    charStart: readNullableNumber(row, 'char_start'),
    charEnd: readNullableNumber(row, 'char_end'),
    previousChunkId: readNullableString(row, 'previous_chunk_id'),
    nextChunkId: readNullableString(row, 'next_chunk_id'),
    anchor: readString(row, 'chunk_anchor'),
    metadata: parseJsonObject(readString(row, 'chunk_metadata_json')),
  };
}

/**
 * The document whose current version holds the chunk, reached through its primary key. Joining on
 * `d.current_version_id = c.document_version_id` instead has no index to use: SQLite scanned the
 * whole documents table for every chunk row — 4.2 s to hydrate 50 vector hits of the Allmed module
 * over OPFS, minutes to build a large module's vector index. Needs `dv` joined to the chunk version.
 */
const CURRENT_DOCUMENT_JOIN =
  'JOIN documents d ON d.id = dv.document_id AND d.current_version_id = dv.id';

const DOCUMENT_SELECT = `
  SELECT d.rowid AS doc_rowid, d.id, d.content_pack_id, d.title, d.short_title, d.source_type, d.status,
    d.specialty_json, d.metadata_json, dv.id AS version_id, dv.version_label,
    dv.effective_from, dv.effective_to, dv.source_checksum, dv.extracted_at
  FROM documents d
  JOIN document_versions dv ON dv.id = d.current_version_id
`;

const MEDICATION_CATALOG_FIELDS = [
  'contentMode',
  'standardizedInn',
  'inn',
  'registrationStatus',
  'atcCodes',
] as const;
const MEDICATION_NODE_FIELDS = [
  'smnnCode',
  'dosageForm',
  'strength',
  'pharmacotherapeuticGroup',
  'atcCode',
  'atcConsensus',
] as const;
const MEDICATION_TRADE_FIELDS = [
  'tradeName',
  'registrationNumber',
  'dosageForm',
  'strength',
  'prescriptionStatus',
  'registrationDate',
  'instructionDocumentId',
] as const;
const MEDICATION_PACKAGE_FIELDS = [
  'tradeName',
  'registrationNumber',
  'dosageForm',
  'strength',
  'primaryPackage',
  'secondaryPackage',
  'packageContents',
  'unitCount',
  'unit',
  'klpCode',
  'holder',
  'manufacturer',
  'prescriptionStatus',
] as const;

type MetadataRecord = Readonly<Record<string, unknown>>;

function metadataRecord(value: unknown): value is MetadataRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function selectMetadata(record: MetadataRecord, keys: readonly string[]): MetadataRecord {
  const selected: Record<string, unknown> = {};
  for (const key of keys) {
    if (Object.hasOwn(record, key)) selected[key] = record[key];
  }
  return selected;
}

function selectRegistryRows(value: unknown, keys: readonly string[]): unknown {
  if (!Array.isArray(value)) return value;
  return value.map((entry: unknown) =>
    metadataRecord(entry) ? selectMetadata(entry, keys) : entry,
  );
}

/** Strip unused registry fields before sending catalog records across the storage worker boundary. */
function medicationCatalogMetadata(metadata: MetadataRecord): MetadataRecord {
  if (metadata['contentMode'] !== 'esklp-mnn' || !Array.isArray(metadata['smnnNodes']))
    return metadata;
  return {
    ...selectMetadata(metadata, MEDICATION_CATALOG_FIELDS),
    smnnNodes: metadata['smnnNodes'].map((node: unknown) => {
      if (!metadataRecord(node)) return node;
      return {
        ...selectMetadata(node, MEDICATION_NODE_FIELDS),
        tradeNames: selectRegistryRows(node['tradeNames'], MEDICATION_TRADE_FIELDS),
        klpPositions: selectRegistryRows(node['klpPositions'], MEDICATION_PACKAGE_FIELDS),
      };
    }),
  };
}

const SECTION_SELECT = `
  SELECT s.id AS section_id, s.document_version_id, s.parent_section_id,
    s.title AS section_title, s.normalized_title, s.section_type, s.depth,
    s.order_index AS section_order_index, s.page_start AS section_page_start,
    s.page_end AS section_page_end, s.anchor AS section_anchor, s.path_json
  FROM sections s
`;

const CHUNK_SELECT = `
  SELECT c.id AS chunk_id, c.document_version_id, c.section_id,
    c.order_index AS chunk_order_index, c.original_text, c.normalized_text,
    c.page_start AS chunk_page_start, c.page_end AS chunk_page_end,
    c.char_start, c.char_end, c.previous_chunk_id, c.next_chunk_id,
    c.anchor AS chunk_anchor, c.metadata_json AS chunk_metadata_json
  FROM chunks c
`;

const LEXICAL_METADATA_PATHS = SEARCH_METADATA_FIELDS.map((key) => `'$.${key}'`).join(', ');

function lexicalHitSelect(compactDocumentMetadata: boolean): string {
  const metadata = compactDocumentMetadata
    ? `json_extract(d.metadata_json, ${LEXICAL_METADATA_PATHS}) AS metadata_fields`
    : 'd.metadata_json';
  return `
  SELECT
    c.id AS chunk_id, c.document_version_id, c.section_id,
    c.order_index AS chunk_order_index, c.original_text, c.normalized_text,
    c.page_start AS chunk_page_start, c.page_end AS chunk_page_end,
    c.char_start, c.char_end, c.previous_chunk_id, c.next_chunk_id,
    c.anchor AS chunk_anchor, c.metadata_json AS chunk_metadata_json,
    s.parent_section_id, s.title AS section_title, s.normalized_title,
    s.section_type, s.depth, s.order_index AS section_order_index,
    s.page_start AS section_page_start, s.page_end AS section_page_end,
    s.anchor AS section_anchor, s.path_json,
    d.id, d.content_pack_id, d.title, d.short_title, d.source_type, d.status,
    d.specialty_json, ${metadata},
    dv.id AS version_id, dv.version_label, dv.effective_from, dv.effective_to,
    dv.source_checksum, dv.extracted_at
  FROM chunks c
  JOIN sections s ON s.id = c.section_id
  JOIN document_versions dv ON dv.id = c.document_version_id
  JOIN documents d ON d.id = dv.document_id
`;
}

function metadataStrings(
  metadata: Readonly<Record<string, unknown>>,
  key: string,
): readonly string[] {
  const value = metadata[key];
  return Array.isArray(value) && value.every((item) => typeof item === 'string') ? value : [];
}

function intersects(left: readonly string[], right: readonly string[] | undefined): boolean {
  if (!right || right.length === 0) return true;
  const expected = new Set(right);
  return left.some((value) => expected.has(value));
}

function matchesPostFilters(document: DocumentRecord, filters: SearchFilters): boolean {
  return (
    intersects(document.specialties, filters.specialties) &&
    intersects(metadataStrings(document.metadata, 'ageGroups'), filters.ageGroups)
  );
}

function placeholders(count: number): string {
  return Array.from({ length: count }, () => '?').join(', ');
}

function appendMetadataFilterClauses(
  clauses: string[],
  bind: BindableValue[],
  filters: SearchFilters,
): void {
  if (filters.specialties?.length) {
    clauses.push(
      `EXISTS (SELECT 1 FROM json_each(d.specialty_json) AS specialty_filter WHERE specialty_filter.value IN (${placeholders(filters.specialties.length)}))`,
    );
    bind.push(...filters.specialties);
  }
  if (filters.ageGroups?.length) {
    clauses.push(
      `EXISTS (SELECT 1 FROM json_each(COALESCE(json_extract(d.metadata_json, '$.ageGroups'), '[]')) AS age_filter WHERE age_filter.value IN (${placeholders(filters.ageGroups.length)}))`,
    );
    bind.push(...filters.ageGroups);
  }
}

function toInt8Blob(values: readonly number[]): Uint8Array {
  return Uint8Array.from(values, (value) => (value < 0 ? value + 256 : value));
}

/** Zero-copy signed-int8 view over the stored vector blob. */
function asInt8Vector(value: Uint8Array): Int8Array {
  return new Int8Array(value.buffer, value.byteOffset, value.byteLength);
}

function cosine(
  left: ArrayLike<number>,
  right: ArrayLike<number>,
  leftNorm: number,
  rightNorm: number,
): number {
  if (left.length !== right.length || leftNorm === 0 || rightNorm === 0) return 0;
  let dot = 0;
  for (let index = 0; index < left.length; index += 1) {
    dot += (left[index] ?? 0) * (right[index] ?? 0);
  }
  return Math.max(-1, Math.min(1, dot / (leftNorm * rightNorm)));
}

interface VectorIndex {
  readonly dimensions: number;
  readonly chunkIds: readonly string[];
  readonly documentIds: readonly string[];
  readonly sectionTypes: readonly string[];
  readonly values: Int8Array;
  readonly norms: Float64Array;
}

/** Bounded best-first list: ties keep the smaller chunk id, as the SQL path did. */
class TopScores {
  private readonly items: VectorScore[] = [];

  public constructor(private readonly limit: number) {}

  public offer(chunkId: string, score: number): void {
    const items = this.items;
    const last = items[items.length - 1];
    if (last && items.length >= this.limit && compareScores({ chunkId, score }, last) >= 0) return;
    let index = items.length;
    while (index > 0) {
      const previous = items[index - 1];
      if (!previous || compareScores(previous, { chunkId, score }) <= 0) break;
      index -= 1;
    }
    items.splice(index, 0, { chunkId, score });
    if (items.length > this.limit) items.pop();
  }

  public values(): readonly VectorScore[] {
    return this.items;
  }
}

function compareScores(left: VectorScore, right: VectorScore): number {
  return right.score - left.score || left.chunkId.localeCompare(right.chunkId);
}

export type IntegrityScan = 'full' | 'sampled';

export interface SqliteIntegrityReport {
  readonly scan?: IntegrityScan;
  readonly integrity: string;
  readonly foreignKeyViolations: number;
  readonly chunkCount: number;
  readonly ftsRowCount: number;
  readonly embeddingProfileCount: number;
  readonly embeddingCount: number;
  /** Wall time of each check, for install timings. */
  readonly timingsMs?: Readonly<Record<string, number>>;
}

/**
 * The lexical window is counted in chunks, so one long book or a family of near-identical cards
 * could fill it and push every other document out before grouping. Rank a wider bm25 window, keep
 * each document's best chunks for lookup, then cut to the requested limit. Clinical branches
 * retain the same bounded window without the document quota so context sections survive.
 */
const LEXICAL_OVERFETCH = 4;
const LEXICAL_CHUNKS_PER_DOCUMENT = 3;
/** A document filter up to this size is also narrowed to the documents' chunk rowid span. */
const ROWID_BOUND_MAX_DOCUMENTS = 64;

export interface OpfsOpenOptions {
  readonly fetchTimeoutMs?: number;
  readonly poolName?: string;
  /**
   * SQLite page cache of this connection, in KiB (a negative `PRAGMA cache_size`). A pool that
   * serves hundreds of connections gives each a small one, so the memory of the whole library
   * stays bounded by the number of files, not by how much of each was read.
   */
  readonly cacheSizeKiB?: number;
  /** Slots added at once when the pool has no free one left (default 8). */
  readonly poolGrowthStep?: number;
  /**
   * Gives up SQLite's per-connection lookaside buffer (about 75 KB of heap each). With hundreds
   * of connections in one heap that is tens of megabytes for no measurable difference in speed.
   */
  readonly disableLookaside?: boolean;
  readonly beforeImport?: () => Promise<void>;
  readonly onImportProgress?: (loaded: number, total: number) => void;
  /** Called once the file is written, before the new database is opened and checked. */
  readonly onImportInstalling?: () => void;
}

export class SqliteMedicalStore implements MedicalStore {
  private initialized = false;
  private externalContentFts: boolean | undefined;
  private referenceDispatch: ReturnType<typeof createDefinitionReferenceDispatch> | undefined;
  private embeddingProfiles: readonly EmbeddingProfile[] | undefined;
  private readonly vectorIndexes = new Map<string, VectorIndex>();
  private readonly compactText: CompactTextReader;
  private aliasIndex: { readonly rows: AliasRowIndex; readonly nonDrugs: Set<string> } | undefined;

  public async reference(request: DefinitionReferenceRequest): Promise<DefinitionReferenceReply> {
    if (!this.initialized || !this.database.pointer)
      throw new Error('Reference database is not open.');
    this.referenceDispatch ??= createDefinitionReferenceDispatch({
      read: async (sql, parameters) => queryRows(this.database, sql, [...parameters]),
    });
    return this.referenceDispatch(request);
  }

  private constructor(
    private readonly database: Database,
    private readonly sqliteVersion: string,
    private readonly healthHints: StoreHealthHints = MEMORY_HEALTH,
  ) {
    this.compactText = new CompactTextReader(database);
  }

  public static async create(): Promise<SqliteMedicalStore> {
    const sqlite = await getSqliteModule();
    return new SqliteMedicalStore(new sqlite.oo1.DB(':memory:', 'c'), sqlite.version.libVersion);
  }

  public static async createFromBytes(bytes: Uint8Array): Promise<SqliteMedicalStore> {
    if (bytes.byteLength === 0) throw new Error('Cannot open an empty SQLite content pack.');
    if (bytes.byteLength > SQLITE_WASM_DESERIALIZE_MAX_BYTES) {
      throw new Error(
        `Cannot deserialize SQLite content pack into WASM (${bytes.byteLength} bytes).`,
      );
    }
    const sqlite = await getSqliteModule();
    const database = new sqlite.oo1.DB(':memory:', 'c');
    const databasePointer = database.pointer;
    if (!databasePointer) {
      database.close();
      throw new Error('SQLite did not expose a database pointer.');
    }
    const dataPointer = sqlite.wasm.allocFromTypedArray(bytes);
    const flags =
      sqlite.capi.SQLITE_DESERIALIZE_FREEONCLOSE | sqlite.capi.SQLITE_DESERIALIZE_RESIZEABLE;
    const resultCode = sqlite.capi.sqlite3_deserialize(
      databasePointer,
      'main',
      dataPointer,
      bytes.byteLength,
      bytes.byteLength,
      flags,
    );
    if (resultCode !== sqlite.capi.SQLITE_OK) {
      sqlite.wasm.dealloc(dataPointer);
      database.close();
      throw new Error(`Unable to deserialize SQLite content pack (code ${resultCode}).`);
    }
    return new SqliteMedicalStore(database, sqlite.version.libVersion);
  }

  public static async createFromOpfsUrl(
    url: string,
    databaseName: string,
    options: OpfsOpenOptions = {},
  ): Promise<SqliteMedicalStore> {
    return SqliteMedicalStore.createFromOpfsSource({ kind: 'url', url }, databaseName, options);
  }

  public static async createFromOpfsSource(
    source: OpfsPackSource,
    databaseName: string,
    options: OpfsOpenOptions = {},
  ): Promise<SqliteMedicalStore> {
    const sqlite = await getSqliteModule();
    const poolName = options.poolName ?? sahPoolContextName();
    const pool = await getSahPool(sqlite, poolName);
    const fetchTimeoutMs = options.fetchTimeoutMs ?? 180_000;
    const byteLength =
      source.kind === 'url'
        ? await fetchPackByteLength(source.url, fetchTimeoutMs)
        : source.byteLength;
    // A fetched pack is identified by its download size. A module index is identified by its own
    // name; where a size is only known to the caller the file keeps the unsuffixed name that
    // blob: URL imports have always had (HEAD cannot size them), and either form is found.
    const vfsName =
      source.kind === 'url'
        ? resolveOpfsCacheFile(databaseName, byteLength, pool.getFileNames())
        : (findInstalledPackFile(databaseName, source.byteLength, pool.getFileNames()) ??
          `/${databaseName}`);
    const legacyVfsName =
      byteLength === null || source.kind !== 'url'
        ? databaseName
        : `${databaseName}.${String(byteLength)}`;
    const alreadyImported = pool.getFileNames().includes(vfsName);
    const open = (installation: StoreHealthHints['installation']): SqliteMedicalStore => {
      const database = new pool.OpfsSAHPoolDb(vfsName);
      try {
        if (options.disableLookaside && database.pointer) {
          sqlite.capi.sqlite3_db_config(
            database.pointer,
            sqlite.capi.SQLITE_DBCONFIG_LOOKASIDE,
            0,
            0,
            0,
          );
        }
        applyOpfsRuntimePragmas(database, options.cacheSizeKiB ?? SQLITE_OPFS_CACHE_SIZE_KIB);
        readPackSchemaVersion(database);
      } catch (cause) {
        database.close();
        throw cause;
      }
      return new SqliteMedicalStore(database, sqlite.version.libVersion, {
        persistent: true,
        installation,
        sizeBytes: byteLength,
      });
    };

    if (alreadyImported) {
      try {
        return open('reused');
      } catch (cause) {
        // An installed file is the only copy: a failed open must not destroy it.
        if (source.kind === 'installed') throw cause;
        pool.unlink(vfsName);
      }
    }
    if (source.kind === 'installed') throw new OpfsPackMissingError(databaseName);
    await options.beforeImport?.();
    await ensureFreePoolSlots(pool, options.poolGrowthStep ?? OPFS_POOL_GROWTH_STEP);
    if (source.kind === 'url') {
      await importOpfsPack(
        pool,
        source.url,
        databaseName,
        vfsName,
        fetchTimeoutMs,
        byteLength,
        options.onImportProgress,
      );
    } else {
      await importOpfsStream(
        pool,
        vfsName,
        source.byteLength,
        source.open(),
        options.onImportProgress,
      );
    }
    options.onImportInstalling?.();
    if (legacyVfsName !== vfsName) pool.unlink(legacyVfsName);
    return open('copied');
  }

  public async initialize(untrustedSeed?: ContentPackSeed): Promise<StorageHealth> {
    if (!this.initialized) {
      // Compiled packs are immutable inputs. Replaying any schema DDL on them can exhaust the
      // sqlite-wasm heap (SQLITE_NOMEM); only a new empty store needs the full schema.
      if (!hasTable(this.database, 'content_packs')) this.database.exec(SCHEMA_SQL);
      const fts5Available = Number(
        this.database.selectValue(
          "SELECT EXISTS(SELECT 1 FROM pragma_module_list WHERE name = 'fts5')",
        ),
      );
      if (fts5Available !== 1) throw new Error('SQLite was built without FTS5 support.');
      this.initialized = true;
    }

    if (untrustedSeed) this.installSeed(ContentPackSeedSchema.parse(untrustedSeed));
    return this.getHealth();
  }

  private installSeed(seed: ContentPackSeed): void {
    this.aliasIndex = undefined;
    this.embeddingProfiles = undefined;
    this.vectorIndexes.clear();
    const existingChecksum = this.database.selectValue(
      'SELECT checksum FROM content_packs WHERE id = ?',
      seed.manifest.id,
    );
    if (existingChecksum === seed.manifest.checksum) return;

    // Migration 010 indexes chunks through an external-content view; older databases still
    // store their own FTS rows and must be written row by row.
    const externalFts = String(
      this.database.selectValue("SELECT sql FROM sqlite_master WHERE name = 'chunks_fts'") ?? '',
    ).includes('chunks_fts_source');
    this.database.exec('BEGIN IMMEDIATE');
    try {
      this.database.exec(
        `${externalFts ? "INSERT INTO chunks_fts(chunks_fts) VALUES ('delete-all');" : 'DELETE FROM chunks_fts;'} DELETE FROM aliases; DELETE FROM content_packs; DELETE FROM embedding_profiles;`,
      );
      const profileStatement = this.database.prepare(`INSERT INTO embedding_profiles(
        id, dimensions, vector_format, normalization, generator, generator_version,
        fingerprint, metadata_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
      try {
        for (const profile of seed.embeddingProfiles) {
          executeStatement(profileStatement, [
            profile.id,
            profile.dimensions,
            profile.vectorFormat,
            profile.normalization,
            profile.generator,
            profile.generatorVersion,
            profile.fingerprint,
            JSON.stringify(profile.metadata),
          ]);
        }
      } finally {
        profileStatement.finalize();
      }

      this.database.exec({
        sql: `INSERT INTO content_packs(
          id, version, schema_version, title, checksum, installed_at, enabled
        ) VALUES (?, ?, ?, ?, ?, ?, 1)`,
        bind: [
          seed.manifest.id,
          seed.manifest.version,
          seed.manifest.schemaVersion,
          seed.manifest.title,
          seed.manifest.checksum,
          seed.manifest.builtAt,
        ],
      });
      this.database.exec({
        sql: 'INSERT OR REPLACE INTO schema_migrations(version, applied_at) VALUES (?, ?)',
        bind: [seed.manifest.schemaVersion, seed.manifest.builtAt],
      });
      this.database.exec({
        sql: "INSERT OR REPLACE INTO app_metadata(key, value) VALUES ('schema_version', ?)",
        bind: [String(seed.manifest.schemaVersion)],
      });

      const documentStatement = this.database.prepare(`INSERT INTO documents(
        id, content_pack_id, title, short_title, source_type, status, specialty_json,
        metadata_json, current_version_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      const versionStatement = this.database.prepare(`INSERT INTO document_versions(
        id, document_id, version_label, effective_from, effective_to, source_checksum, extracted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`);
      const sectionStatement = this.database.prepare(`INSERT INTO sections(
        id, document_version_id, parent_section_id, title, normalized_title, section_type,
        depth, order_index, page_start, page_end, anchor, path_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      const chunkStatement = this.database.prepare(`INSERT INTO chunks(
        id, document_version_id, section_id, order_index, original_text, normalized_text,
        page_start, page_end, char_start, char_end, previous_chunk_id, next_chunk_id,
        anchor, metadata_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      const ftsStatement = externalFts
        ? undefined
        : this.database.prepare(`INSERT INTO chunks_fts(
        chunk_id, document_id, document_version_id, section_id, anchor,
        title, section_path, normalized_text
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
      const aliasStatement = this.database.prepare(`INSERT INTO aliases(
        id, canonical_term, alias, category, weight
      ) VALUES (?, ?, ?, ?, ?)`);
      const embeddingStatement = this.database.prepare(`INSERT INTO chunk_embeddings(
        profile_id, chunk_id, vector, vector_norm
      ) VALUES (?, ?, ?, ?)`);

      try {
        for (const document of seed.documents) {
          executeStatement(documentStatement, [
            document.id,
            seed.manifest.id,
            document.title,
            document.shortTitle,
            document.sourceType,
            document.status,
            JSON.stringify(document.specialties),
            JSON.stringify(document.metadata),
            document.version.id,
          ]);
          executeStatement(versionStatement, [
            document.version.id,
            document.id,
            document.version.label,
            document.version.effectiveFrom,
            document.version.effectiveTo,
            document.version.sourceChecksum,
            document.version.extractedAt,
          ]);

          const orderedChunks = document.sections
            .flatMap((section) => section.chunks)
            .toSorted((left, right) => left.orderIndex - right.orderIndex);
          const neighbors = new Map(
            orderedChunks.map((chunk, index) => [
              chunk.id,
              {
                previous: orderedChunks[index - 1]?.id ?? null,
                next: orderedChunks[index + 1]?.id ?? null,
              },
            ]),
          );

          for (const section of document.sections.toSorted(
            (left, right) => left.orderIndex - right.orderIndex,
          )) {
            executeStatement(sectionStatement, [
              section.id,
              document.version.id,
              section.parentSectionId,
              section.title,
              section.normalizedTitle,
              section.sectionType,
              section.depth,
              section.orderIndex,
              section.pageStart,
              section.pageEnd,
              section.anchor,
              JSON.stringify(section.sectionPath),
            ]);
            for (const chunk of section.chunks) {
              const neighbor = neighbors.get(chunk.id);
              executeStatement(chunkStatement, [
                chunk.id,
                document.version.id,
                section.id,
                chunk.orderIndex,
                chunk.originalText,
                chunk.normalizedText,
                chunk.pageStart,
                chunk.pageEnd,
                chunk.charStart,
                chunk.charEnd,
                neighbor?.previous ?? null,
                neighbor?.next ?? null,
                chunk.anchor,
                JSON.stringify(chunk.metadata),
              ]);
              if (ftsStatement)
                executeStatement(ftsStatement, [
                  chunk.id,
                  document.id,
                  document.version.id,
                  section.id,
                  chunk.anchor,
                  document.title,
                  section.sectionPath.join(' '),
                  chunk.normalizedText,
                ]);
            }
          }
        }

        for (const alias of seed.aliases) {
          executeStatement(aliasStatement, [
            alias.id,
            alias.canonicalTerm,
            alias.alias,
            alias.category,
            alias.weight,
          ]);
        }
        for (const embedding of seed.embeddings) {
          executeStatement(embeddingStatement, [
            embedding.profileId,
            embedding.chunkId,
            toInt8Blob(embedding.values),
            embedding.norm,
          ]);
        }
        if (externalFts)
          this.database.exec("INSERT INTO chunks_fts(chunks_fts) VALUES ('rebuild')");
      } finally {
        documentStatement.finalize();
        versionStatement.finalize();
        sectionStatement.finalize();
        chunkStatement.finalize();
        ftsStatement?.finalize();
        aliasStatement.finalize();
        embeddingStatement.finalize();
      }
      this.database.exec('COMMIT');
    } catch (error) {
      this.database.exec('ROLLBACK');
      throw error;
    }
  }

  public async getHealth(): Promise<StorageHealth> {
    this.assertInitialized();
    return {
      schemaVersion: readPackSchemaVersion(this.database),
      sqliteVersion: this.sqliteVersion,
      fts5Available:
        Number(
          this.database.selectValue(
            "SELECT EXISTS(SELECT 1 FROM pragma_module_list WHERE name = 'fts5')",
          ),
        ) === 1,
      contentPackIds: queryRows(this.database, 'SELECT id FROM content_packs ORDER BY id').map(
        (row) => readString(row, 'id'),
      ),
      documentCount: Number(this.database.selectValue('SELECT count(*) FROM documents')),
      backend: 'sqlite-wasm',
      persistent: this.healthHints.persistent,
      installation: this.healthHints.installation,
      sizeBytes: this.healthHints.sizeBytes,
    };
  }

  public async lookupCoreIdentities(query: string): Promise<readonly CoreIdentityHit[]> {
    this.assertInitialized();
    if (!this.database.selectValue("SELECT 1 FROM sqlite_master WHERE name = 'core_identities'"))
      return [];
    return queryRows(
      this.database,
      `
      SELECT n.name, t.title, t.kind, t.coverage, t.target_json
      FROM core_identities n JOIN core_identity_targets t
        ON t.target_id = n.target_id AND t.module_id = n.module_id
      WHERE n.normalized_name = ? ORDER BY t.title, t.module_id, t.target_id
    `,
      [normalizeCoreIdentityName(query)],
    ).map((row) =>
      CoreIdentityHitSchema.parse({
        name: readString(row, 'name'),
        title: readString(row, 'title'),
        kind: readString(row, 'kind'),
        coverage: readString(row, 'coverage'),
        target: JSON.parse(readString(row, 'target_json')),
      }),
    );
  }

  public async listCoreIdentityNames(): Promise<readonly string[]> {
    this.assertInitialized();
    if (!this.database.selectValue("SELECT 1 FROM sqlite_master WHERE name = 'core_identities'"))
      return [];
    return queryRows(this.database, 'SELECT DISTINCT name FROM core_identities ORDER BY name').map(
      (row) => readString(row, 'name'),
    );
  }

  public async listDocumentIdentities(): Promise<readonly DocumentIdentity[]> {
    this.assertInitialized();
    // `current_version_id` is the last column of `documents`, behind the metadata blob: reading it
    // walks every document's overflow pages (1.3 s for a 345-document drug group). A document with
    // one version is identified by that version from the small `document_versions` rows; only a
    // document with several versions consults the column, through its own row.
    return queryRows(
      this.database,
      `
      SELECT d.id AS id,
        CASE WHEN v.versions = 1 THEN v.version_id
          ELSE (SELECT current_version_id FROM documents WHERE id = d.id) END AS current_version_id
      FROM documents d
      LEFT JOIN (
        SELECT document_id, min(id) AS version_id, count(*) AS versions
        FROM document_versions GROUP BY document_id
      ) v ON v.document_id = d.id
      ORDER BY d.id
    `,
    ).map((row) => ({
      id: readString(row, 'id'),
      versionId: readString(row, 'current_version_id'),
    }));
  }

  public async listSearchDocuments(): Promise<readonly SearchDocumentDescriptor[]> {
    this.assertInitialized();
    // Extract all paths in one call instead of repeatedly parsing each document's large metadata.
    return listDocumentRows(
      this.database,
      `
      SELECT d.rowid AS doc_rowid, d.id, d.title, d.short_title, d.source_type,
        json_extract(d.metadata_json, ${SEARCH_METADATA_FIELDS.map((key) => `'$.${key}'`).join(', ')}) AS metadata_fields
      FROM documents d
    `,
      (row) => ({
        id: readString(row, 'id'),
        title: readString(row, 'title'),
        shortTitle: readNullableString(row, 'short_title'),
        sourceType: readString(row, 'source_type'),
        metadata: projectedMetadata(row, SEARCH_METADATA_FIELDS),
      }),
    );
  }

  public async listDocumentTitles({
    offset,
    limit,
    titlePrefix,
  }: DocumentTitlePageRequest): Promise<readonly DocumentTitleRow[]> {
    this.assertInitialized();
    if (
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      !Number.isSafeInteger(limit) ||
      limit < 1 ||
      limit > 128
    )
      throw new RangeError('Invalid document page.');
    // The inner read skips through the covering primary-key index. Titles and metadata are on
    // table pages; retrieve the title only for the selected IDs.
    const rows =
      titlePrefix === undefined
        ? queryRows(
            this.database,
            `
          SELECT page.id, (SELECT d.title FROM documents d WHERE d.id = page.id) AS title
          FROM (SELECT id FROM documents ORDER BY id LIMIT ? OFFSET ?) AS page
            ORDER BY page.id
        `,
            [limit, offset],
          )
        : queryRows(
            this.database,
            `
          SELECT id, title FROM documents
          WHERE substr(title, 1, length(?)) = ?
          ORDER BY title, id LIMIT ? OFFSET ?
        `,
            [titlePrefix, titlePrefix, limit, offset],
          );
    return rows.map((row) => ({ id: readString(row, 'id'), title: readString(row, 'title') }));
  }

  /** Complete an existing lookup list without reading its titles, versions or search metadata again. */
  public async listNavigationDetails(): Promise<
    readonly Pick<DocumentRecord, 'id' | 'metadata'>[]
  > {
    this.assertInitialized();
    const rows = await listDocumentRows(
      this.database,
      `
      SELECT d.rowid AS doc_rowid, d.id, d.title,
        json_extract(d.metadata_json, ${metadataPaths(READER_METADATA_FIELDS)}) AS metadata_fields
      FROM documents d
    `,
      (row) => ({
        id: readString(row, 'id'),
        metadata: projectedMetadata(row, READER_METADATA_FIELDS),
      }),
    );
    return rows.filter((row) => Object.keys(row.metadata).length);
  }

  public async listNavigationDocuments(projection?: 'lookup'): Promise<readonly DocumentRecord[]> {
    this.assertInitialized();
    const fields = projection === 'lookup' ? LOOKUP_METADATA_FIELDS : NAVIGATION_METADATA_FIELDS;
    return listDocumentRows(
      this.database,
      `
      SELECT d.rowid AS doc_rowid, d.id, d.content_pack_id, d.title, d.short_title, d.source_type,
        d.status, d.specialty_json,
        ${projection === 'lookup' ? LOOKUP_LINKS : ''}
        json_extract(d.metadata_json, ${metadataPaths(fields)}) AS metadata_fields,
        dv.id AS version_id, dv.version_label, dv.effective_from, dv.effective_to,
        dv.source_checksum, dv.extracted_at
      FROM documents d JOIN document_versions dv ON dv.id = d.current_version_id
    `,
      (row) => toDocument(row, fields),
    );
  }

  public async listDocuments(): Promise<readonly DocumentRecord[]> {
    this.assertInitialized();
    return listDocumentRows(this.database, DOCUMENT_SELECT, toDocument);
  }

  public async listInstructionDocuments(
    registrations: readonly string[],
  ): Promise<readonly DocumentRecord[]> {
    this.assertInitialized();
    if (registrations.length === 0) return [];
    return queryRows(
      this.database,
      `
      WITH registrations AS MATERIALIZED (SELECT value FROM json_each(?))
      SELECT d.id, d.content_pack_id, d.title, d.short_title, d.source_type, d.status, d.specialty_json,
        json_extract(d.metadata_json, ${NAVIGATION_METADATA_PATHS}) AS metadata_fields,
        dv.id AS version_id, dv.version_label, dv.effective_from, dv.effective_to,
        dv.source_checksum, dv.extracted_at
      FROM documents d JOIN document_versions dv ON dv.id = d.current_version_id
      WHERE d.source_type = 'official_drug_instruction' AND (
        json_extract(d.metadata_json, '$.registrationNumber') IN (SELECT value FROM registrations)
        OR EXISTS (SELECT 1 FROM json_each(d.metadata_json, '$.requestedRegistrationNumbers') requested JOIN registrations r ON r.value = requested.value)
        OR EXISTS (SELECT 1 FROM json_each(d.metadata_json, '$.registrationNumbers') related JOIN registrations r ON r.value = related.value)
      )`,
      [JSON.stringify(registrations)],
    ).map((row) => toDocument(row));
  }

  public async getDocument(
    id: string,
    projection?: 'medication-catalog',
  ): Promise<DocumentRecord | null> {
    this.assertInitialized();
    const row = queryRows(this.database, `${DOCUMENT_SELECT} WHERE d.id = ? LIMIT 1`, id)[0];
    if (!row) return null;
    const document = toDocument(row);
    if (projection !== 'medication-catalog') return document;
    return { ...document, metadata: medicationCatalogMetadata(document.metadata) };
  }

  public async getDocumentByVersionId(versionId: string): Promise<DocumentRecord | null> {
    this.assertInitialized();
    const row = queryRows(
      this.database,
      `${DOCUMENT_SELECT} WHERE dv.id = ? LIMIT 1`,
      versionId,
    )[0];
    return row ? toDocument(row) : null;
  }

  public async getSectionsByDocument(documentId: string): Promise<readonly SectionRecord[]> {
    this.assertInitialized();
    return queryRows(
      this.database,
      `${SECTION_SELECT}
       JOIN document_versions dv ON dv.id = s.document_version_id
       WHERE dv.document_id = ?
       ORDER BY s.order_index`,
      documentId,
    ).map(toSection);
  }

  public async getSection(id: string): Promise<SectionRecord | null> {
    this.assertInitialized();
    const row = queryRows(this.database, `${SECTION_SELECT} WHERE s.id = ? LIMIT 1`, id)[0];
    return row ? toSection(row) : null;
  }

  public async getChunksByDocument(documentId: string): Promise<readonly ChunkRecord[]> {
    this.assertInitialized();
    return this.compactText.hydrateChunks(
      queryRows(
        this.database,
        `${CHUNK_SELECT}
         JOIN sections s ON s.id = c.section_id
         JOIN document_versions dv ON dv.id = s.document_version_id
         WHERE dv.document_id = ?
         ORDER BY s.order_index, c.order_index`,
        documentId,
      ).map(toChunk),
    );
  }

  public async getChunksBySection(sectionId: string): Promise<readonly ChunkRecord[]> {
    this.assertInitialized();
    return this.compactText.hydrateChunks(
      queryRows(
        this.database,
        `${CHUNK_SELECT} WHERE c.section_id = ? ORDER BY c.order_index`,
        sectionId,
      ).map(toChunk),
    );
  }

  public async getChunk(id: string): Promise<ChunkRecord | null> {
    this.assertInitialized();
    const row = queryRows(this.database, `${CHUNK_SELECT} WHERE c.id = ? LIMIT 1`, id)[0];
    return row ? this.compactText.hydrateChunk(toChunk(row)) : null;
  }

  public async getChunkWindow(chunkId: string, radius: number): Promise<readonly ChunkRecord[]> {
    this.assertInitialized();
    const focus = await this.getChunk(chunkId);
    if (!focus) return [];
    return this.compactText.hydrateChunks(
      queryRows(
        this.database,
        `${CHUNK_SELECT}
         WHERE c.document_version_id = ? AND c.order_index BETWEEN ? AND ?
         ORDER BY c.order_index`,
        [
          focus.documentVersionId,
          Math.max(0, focus.orderIndex - radius),
          focus.orderIndex + radius,
        ],
      ).map(toChunk),
    );
  }

  public async getMediaAsset(sha256: string): Promise<StoredMediaAsset | null> {
    this.assertInitialized();
    return this.compactText.getMediaAsset(sha256);
  }

  public async getDocumentBriefing(documentId: string): Promise<StoredDocumentBriefing | null> {
    this.assertInitialized();
    return this.compactText.getDocumentBriefing(documentId);
  }

  /** The cold lookup reads a few exact keys from the alias index. */
  public async lookupAliasTerms(spellings: readonly string[]): Promise<readonly string[]> {
    if (spellings.length === 0) return [];
    this.assertInitialized();
    const rows = queryRows(
      this.database,
      `SELECT canonical_term FROM aliases WHERE alias IN (${spellings.map(() => '?').join(',')})
       ORDER BY alias, rowid LIMIT 32`,
      spellings,
    );
    return rows.map((row) => readString(row, 'canonical_term'));
  }

  public async aliasesById(ids: readonly string[]): Promise<readonly AliasRecord[]> {
    this.assertInitialized();
    return this.readAliases('id', ids);
  }

  private readAliases(column: 'rowid' | 'id', keys: readonly (string | number)[]): AliasRecord[] {
    if (!keys.length) return [];
    return queryRows(
      this.database,
      `SELECT id,canonical_term,alias,category,weight FROM aliases
       WHERE ${column} IN (SELECT value FROM json_each(?)) ORDER BY alias,rowid`,
      [JSON.stringify(keys)],
    ).map(toAlias);
  }

  /** One sequential pass. Only drug names and possible collisions with built-in names leave
   * the worker. The lookup index holds integer rowids, not a second copy of every alias record. */
  public async spellingAliases(reserved: readonly string[]): Promise<readonly AliasRecord[]> {
    this.assertInitialized();
    const rows = new AliasRowIndex();
    const nonDrugs = new Set<string>();
    const protectedNames = new Set(reserved.map(normalizeTransientSurfaceText));
    const result: AliasRecord[] = [];
    const statement = this.database.prepare(
      'SELECT rowid, id, canonical_term, alias, category, weight FROM aliases NOT INDEXED ORDER BY alias,rowid',
    );
    let remaining = 1024;
    try {
      const row: SqlRow = {};
      while (statement.step()) {
        statement.get(row);
        if (--remaining === 0) {
          await yieldToEventLoop();
          remaining = 1024;
        }
        const normalized = normalizeTransientSurfaceText(readString(row, 'alias'));
        if (normalized.length < 2) continue;
        rows.add(readNumber(row, 'rowid'), normalized);
        if (row['category'] !== 'medication') {
          nonDrugs.add(normalized);
          nonDrugs.add(normalizeTransientSurfaceText(readString(row, 'canonical_term')));
          if (!protectedNames.has(normalized)) continue;
        }
        result.push(toAlias(row));
      }
    } finally {
      statement.finalize();
    }
    this.aliasIndex = { rows, nonDrugs };
    return result;
  }

  public async selectAliases(query: string): Promise<LookupAliasSelection> {
    this.assertInitialized();
    if (!this.aliasIndex) throw new Error('Alias vocabulary is not ready.');
    const { rows, nonDrugs } = this.aliasIndex;
    const normalized = normalizeTransientSurfaceText(query);
    return {
      aliases: this.readAliases('rowid', rows.candidates(query)),
      knownNonDrug:
        nonDrugs.has(normalized) || nonDrugs.has(medicationSpellingParts(normalized).subject),
    };
  }

  public async listAliases(): Promise<readonly AliasRecord[]> {
    return Array.from(this.iterateAliases());
  }

  /** The OPFS worker transfers one page at a time without retaining an entire second dictionary. */
  public *iterateAliases(): Generator<AliasRecord> {
    this.assertInitialized();
    // An alias-index walk randomly rereads rows beyond the OPFS cache; scan once, then sort.
    const statement = this.database.prepare(
      'SELECT id, canonical_term, alias, category, weight FROM aliases NOT INDEXED ORDER BY alias',
    );
    try {
      const row: SqlRow = {};
      while (statement.step()) {
        statement.get(row);
        yield toAlias(row);
      }
    } finally {
      statement.finalize();
    }
  }

  public async listEmbeddingProfiles(): Promise<readonly EmbeddingProfile[]> {
    this.assertInitialized();
    // Profiles are immutable while a pack is open; every search asks for them.
    this.embeddingProfiles ??= queryRows(
      this.database,
      `SELECT id, dimensions, vector_format, normalization, generator, generator_version,
        fingerprint, metadata_json
       FROM embedding_profiles
       ORDER BY id`,
    ).map((row) => ({
      id: readString(row, 'id'),
      dimensions: readNumber(row, 'dimensions'),
      vectorFormat: 'int8',
      normalization: 'l2',
      generator: readString(row, 'generator'),
      generatorVersion: readString(row, 'generator_version'),
      fingerprint: readString(row, 'fingerprint'),
      metadata: parseJsonObject(readString(row, 'metadata_json')),
    }));
    return this.embeddingProfiles;
  }

  public async searchVector(request: VectorSearchRequest): Promise<readonly VectorHit[]> {
    const candidateLimit = Math.min(500, Math.max(request.limit * 10, 100));
    const scores = await this.scoreVectors({ ...request, limit: candidateLimit });
    return (await this.hydrateVectorHits(scores, request.filters)).slice(0, request.limit);
  }

  /**
   * Phase one: cosine over the profile's vectors, top `request.limit` after filters. Vectors are
   * read once per open pack and scanned in memory; metadata filters use the SQL join instead.
   */
  public async scoreVectors(request: VectorSearchRequest): Promise<readonly VectorScore[]> {
    this.assertInitialized();
    const profile = (await this.listEmbeddingProfiles()).find(
      (candidate) => candidate.id === request.profileId,
    );
    if (!profile || profile.dimensions !== request.vector.length) return [];
    const top = new TopScores(request.limit);
    if (request.filters.specialties?.length || request.filters.ageGroups?.length) {
      this.scoreFilteredRows(request, top);
      return top.values();
    }
    const index = this.vectorIndex(profile.id, profile.dimensions);
    const documentIds = request.filters.documentIds?.length
      ? new Set(request.filters.documentIds)
      : null;
    const sectionTypes = request.filters.sectionTypes?.length
      ? new Set(request.filters.sectionTypes)
      : null;
    const query = Int8Array.from(request.vector);
    for (let row = 0; row < index.chunkIds.length; row += 1) {
      if (documentIds && !documentIds.has(index.documentIds[row] ?? '')) continue;
      if (sectionTypes && !sectionTypes.has(index.sectionTypes[row] ?? '')) continue;
      const norm = index.norms[row] ?? 0;
      if (norm === 0 || request.norm === 0) continue;
      let dot = 0;
      const offset = row * index.dimensions;
      for (let dimension = 0; dimension < index.dimensions; dimension += 1) {
        dot += (query[dimension] ?? 0) * (index.values[offset + dimension] ?? 0);
      }
      top.offer(index.chunkIds[row] ?? '', Math.max(-1, Math.min(1, dot / (request.norm * norm))));
    }
    return top.values();
  }

  /** Phase two: chunk/section/document rows for the chosen scores, post-filtered and sorted. */
  public async hydrateVectorHits(
    scores: readonly VectorScore[],
    filters: SearchFilters,
  ): Promise<readonly VectorHit[]> {
    this.assertInitialized();
    if (scores.length === 0) return [];
    const scoreByChunk = new Map(scores.map((candidate) => [candidate.chunkId, candidate.score]));
    const rows = queryRows(
      this.database,
      `SELECT
        c.id AS chunk_id, c.document_version_id, c.section_id,
        c.order_index AS chunk_order_index, c.original_text, c.normalized_text,
        c.page_start AS chunk_page_start, c.page_end AS chunk_page_end,
        c.char_start, c.char_end, c.previous_chunk_id, c.next_chunk_id,
        c.anchor AS chunk_anchor, c.metadata_json AS chunk_metadata_json,
        s.parent_section_id, s.title AS section_title, s.normalized_title,
        s.section_type, s.depth, s.order_index AS section_order_index,
        s.page_start AS section_page_start, s.page_end AS section_page_end,
        s.anchor AS section_anchor, s.path_json,
        d.id, d.content_pack_id, d.title, d.short_title, d.source_type, d.status,
        d.specialty_json, d.metadata_json,
        dv.id AS version_id, dv.version_label, dv.effective_from, dv.effective_to,
        dv.source_checksum, dv.extracted_at
      FROM chunks c
      JOIN sections s ON s.id = c.section_id
      JOIN document_versions dv ON dv.id = c.document_version_id
      ${CURRENT_DOCUMENT_JOIN}
      WHERE c.id IN (SELECT value FROM json_each(?))`,
      [JSON.stringify([...scoreByChunk.keys()])],
    );

    const hydratedChunks = this.compactText.hydrateChunks(rows.map(toChunk));
    return rows
      .map((row, index): VectorHit | null => {
        const chunk = hydratedChunks[index];
        if (!chunk) return null;
        const score = scoreByChunk.get(chunk.id);
        if (score === undefined) return null;
        return {
          chunk,
          section: toSection(row),
          document: toDocument(row),
          score,
        };
      })
      .filter((hit): hit is VectorHit => hit !== null)
      .filter((hit) => matchesPostFilters(hit.document, filters))
      .toSorted(
        (left, right) => right.score - left.score || left.chunk.id.localeCompare(right.chunk.id),
      );
  }

  private vectorIndex(profileId: string, dimensions: number): VectorIndex {
    const cached = this.vectorIndexes.get(profileId);
    if (cached) return cached;
    const rows = queryRows(
      this.database,
      `SELECT ce.chunk_id AS chunk_id, ce.vector AS vector, ce.vector_norm AS vector_norm,
         d.id AS document_id, s.section_type AS section_type
       FROM chunk_embeddings ce
       JOIN chunks c ON c.id = ce.chunk_id
       JOIN sections s ON s.id = c.section_id
       JOIN document_versions dv ON dv.id = c.document_version_id
       ${CURRENT_DOCUMENT_JOIN}
       WHERE ce.profile_id = ?
       ORDER BY ce.chunk_id`,
      [profileId],
    );
    const values = new Int8Array(rows.length * dimensions);
    rows.forEach((row, index) => {
      values.set(asInt8Vector(readBlob(row, 'vector')).subarray(0, dimensions), index * dimensions);
    });
    const index: VectorIndex = {
      dimensions,
      chunkIds: rows.map((row) => readString(row, 'chunk_id')),
      documentIds: rows.map((row) => readString(row, 'document_id')),
      sectionTypes: rows.map((row) => readNullableString(row, 'section_type') ?? ''),
      values,
      norms: Float64Array.from(rows, (row) => readNumber(row, 'vector_norm')),
    };
    this.vectorIndexes.set(profileId, index);
    return index;
  }

  private scoreFilteredRows(request: VectorSearchRequest, top: TopScores): void {
    const clauses = ['ce.profile_id = ?'];
    const bind: BindableValue[] = [request.profileId];
    if (request.filters.documentIds?.length) {
      // One JSON array keeps the bound-parameter count constant for large document sets.
      clauses.push('d.id IN (SELECT value FROM json_each(?))');
      bind.push(JSON.stringify(request.filters.documentIds));
    }
    if (request.filters.sectionTypes?.length) {
      clauses.push(`s.section_type IN (${placeholders(request.filters.sectionTypes.length)})`);
      bind.push(...request.filters.sectionTypes);
    }
    appendMetadataFilterClauses(clauses, bind, request.filters);
    const rows = queryRows(
      this.database,
      `SELECT ce.chunk_id AS chunk_id, ce.vector AS vector, ce.vector_norm AS vector_norm
       FROM chunk_embeddings ce
       JOIN chunks c ON c.id = ce.chunk_id
       JOIN sections s ON s.id = c.section_id
       JOIN document_versions dv ON dv.id = c.document_version_id
       ${CURRENT_DOCUMENT_JOIN}
       WHERE ${clauses.join(' AND ')}`,
      bind,
    );
    for (const row of rows) {
      top.offer(
        readString(row, 'chunk_id'),
        cosine(
          request.vector,
          asInt8Vector(readBlob(row, 'vector')),
          request.norm,
          readNumber(row, 'vector_norm'),
        ),
      );
    }
  }

  public async search(request: LexicalSearchRequest): Promise<readonly LexicalHit[]> {
    const matches = await this.rankLexicalMatches(request);
    return (
      await this.hydrateLexicalMatches(matches, request.compactDocumentMetadata === true)
    ).filter((hit) => matchesPostFilters(hit.document, request.filters));
  }

  public async rankLexicalMatches(request: LexicalSearchRequest): Promise<readonly LexicalMatch[]> {
    this.assertInitialized();
    // Keep the FTS phase narrow: bm25 only needs the matching virtual-table row. The expensive
    // chunk/section/document projection is hydrated after the candidate window is bounded.
    // All filters are already in SQL; hydrating five times the returned limit only wastes I/O.
    const candidateLimit = Math.min(500, request.limit);
    const clauses = ['chunks_fts MATCH ?'];
    const bind: BindableValue[] = [request.ftsQuery];
    // Migration 010 packs index chunks through an external-content view, and the FTS rowid is the
    // chunk's rowid. Reading `chunks_fts.document_id` / `chunk_id` there makes FTS5 materialise the
    // whole source-view row (four joins, the chunk text, string and JSON functions) for every
    // match: ~1 s of CPU natively for a lookup whose phrases match 100 000 chunks, and 20-45 s in
    // wasm over OPFS. For those packs every filter column is reached through the base tables by
    // rowid instead; CROSS JOIN keeps the FTS table as the outer loop (one primary-key probe per
    // match). Older packs store the identity columns in the FTS table itself (and their FTS rowids
    // are not chunk rowids), so they keep reading them directly.
    const external = this.usesExternalContentFts();
    const joins: string[] = [];
    let chunksJoined = false;
    let versionsJoined = false;
    let documentsJoined = false;
    let sectionsJoined = false;

    const joinChunks = (): void => {
      if (chunksJoined) return;
      joins.push(
        external
          ? 'CROSS JOIN chunks c ON c.rowid = chunks_fts.rowid'
          : 'JOIN chunks c ON c.id = chunks_fts.chunk_id',
      );
      chunksJoined = true;
    };
    const joinVersions = (): void => {
      if (versionsJoined) return;
      joinChunks();
      joins.push('CROSS JOIN document_versions dv ON dv.id = c.document_version_id');
      versionsJoined = true;
    };
    const joinDocuments = (): void => {
      if (documentsJoined) return;
      if (external) {
        joinVersions();
        joins.push('CROSS JOIN documents d ON d.id = dv.document_id');
      } else {
        joins.push('JOIN documents d ON d.id = chunks_fts.document_id');
      }
      documentsJoined = true;
    };
    const joinSections = (): void => {
      if (sectionsJoined) return;
      joinChunks();
      joins.push(`${external ? 'CROSS ' : ''}JOIN sections s ON s.id = c.section_id`);
      sectionsJoined = true;
    };

    if (request.filters.documentIds?.length) {
      // A plain `d.id IN (?, ?, ...)` list blows up the bound-parameter count for large
      // document sets (hundreds of IDs), which can exhaust the WASM SQLite heap with
      // SQLITE_NOMEM. Binding the IDs as one JSON array and scanning it via json_each keeps
      // the parameter count constant regardless of how many documents are selected.
      const documentIdsJson = JSON.stringify(request.filters.documentIds);
      if (external) {
        if (request.filters.documentIds.length <= ROWID_BOUND_MAX_DOCUMENTS) {
          // The few documents of an exact-identity lookup (core pointers, one card) own a short
          // span of chunk rowids. A rowid range is one FTS5 seek, so only the matches inside it
          // are ranked, not every match of the expression (~0.2 s native, ~1 s wasm for «ОРВИ»);
          // the exact filter below still decides membership. A pack that holds none of the
          // documents (most mounted modules) answers without running the FTS query at all.
          const [span] = queryRows(
            this.database,
            `SELECT min(c.rowid) AS lowest, max(c.rowid) AS highest
             FROM document_versions dv
             CROSS JOIN chunks c ON c.document_version_id = dv.id
             WHERE dv.document_id IN (SELECT value FROM json_each(?))`,
            [documentIdsJson],
          );
          const lowest = span ? readNullableNumber(span, 'lowest') : null;
          const highest = span ? readNullableNumber(span, 'highest') : null;
          if (lowest === null || highest === null) return [];
          clauses.push('chunks_fts.rowid BETWEEN ? AND ?');
          bind.push(lowest, highest);
        }
        joinVersions();
        clauses.push('dv.document_id IN (SELECT value FROM json_each(?))');
      } else {
        joinDocuments();
        clauses.push('d.id IN (SELECT value FROM json_each(?))');
      }
      bind.push(documentIdsJson);
    }
    if (request.filters.sectionTypes?.length) {
      joinSections();
      clauses.push(`s.section_type IN (${placeholders(request.filters.sectionTypes.length)})`);
      bind.push(...request.filters.sectionTypes);
    }
    if (request.filters.specialties?.length || request.filters.ageGroups?.length) {
      joinDocuments();
      appendMetadataFilterClauses(clauses, bind, request.filters);
    }

    // Rank rowids first and read chunk_id only for the bounded window. An external-content index
    // (migration 010) would resolve its UNINDEXED columns through the source view, one view-row
    // materialisation per window row (790 ms for a 400-row window of an ЕСКЛП module, natively);
    // there the FTS rowid is the chunk rowid, so the window reads the chunks base table instead
    // (9 ms, same rows). Older packs store the columns in the FTS table and keep reading them.
    const windowSource = external
      ? 'CROSS JOIN chunks window_source ON window_source.rowid = ranked.fts_rowid'
      : 'JOIN chunks_fts window_source ON window_source.rowid = ranked.fts_rowid';
    const windowChunkId = external ? 'window_source.id' : 'window_source.chunk_id';
    const candidateRows = queryRows(
      this.database,
      `SELECT chunk_id, bm25_rank
       FROM (
         SELECT ${windowChunkId} AS chunk_id, ranked.bm25_rank AS bm25_rank,
           row_number() OVER (
             PARTITION BY window_source.document_version_id ORDER BY ranked.bm25_rank
           ) AS document_order
         FROM (
           SELECT chunks_fts.rowid AS fts_rowid,
             bm25(chunks_fts, 0, 0, 0, 0, 0, 8.0, 4.0, 1.0) AS bm25_rank
           FROM chunks_fts
           ${joins.join('\n           ')}
           WHERE ${clauses.join(' AND ')}
           ORDER BY bm25_rank
           LIMIT ?
         ) ranked
         ${windowSource}
       )
       WHERE document_order <= ?
       ORDER BY bm25_rank
       LIMIT ?`,
      [
        ...bind,
        candidateLimit * LEXICAL_OVERFETCH,
        request.diversifyDocuments === false ? candidateLimit : LEXICAL_CHUNKS_PER_DOCUMENT,
        candidateLimit,
      ],
    );
    return candidateRows.map((row) => {
      const rawRank = readNumber(row, 'bm25_rank');
      return {
        chunkId: readString(row, 'chunk_id'),
        rank: rawRank < 0 ? -rawRank : 1 / (1 + rawRank),
      };
    });
  }

  public async hydrateLexicalMatches(
    matches: readonly LexicalMatch[],
    compactMetadata: boolean,
  ): Promise<readonly LexicalHit[]> {
    this.assertInitialized();
    if (matches.length === 0) return [];
    const rows = queryRows(
      this.database,
      `${lexicalHitSelect(compactMetadata)} WHERE c.id IN (${placeholders(matches.length)})`,
      matches.map((match) => match.chunkId),
    );
    const rowByChunk = new Map(rows.map((row) => [readString(row, 'chunk_id'), row]));
    const documents = new Map<string, DocumentRecord>();
    const rawHits = matches.flatMap(({ chunkId, rank }) => {
      const row = rowByChunk.get(chunkId);
      if (!row) return [];
      const documentId = readString(row, 'id');
      let document = documents.get(documentId);
      if (!document) {
        document = toDocument(row, SEARCH_METADATA_FIELDS);
        documents.set(documentId, document);
      }
      return [{ chunk: toChunk(row), section: toSection(row), document, rank }];
    });
    const hydratedChunks = this.compactText.hydrateChunks(rawHits.map((hit) => hit.chunk));
    return rawHits.map((hit, index) => ({
      ...hit,
      chunk: hydratedChunks[index] ?? hit.chunk,
    }));
  }

  /**
   * `full` walks every page (`integrity_check`, `foreign_key_check`) and counts the FTS rows by
   * reading the indexed content. `sampled` is for packs whose bytes were already verified against
   * a published SHA-256: reading the whole file through an OPFS handle took 80-200 s for a 630 MB
   * module (native SQLite: 4 s), so it probes the b-tree edges and counts the FTS rows from the
   * index's own row-size table instead.
   */
  public async inspectIntegrity(scan: IntegrityScan = 'full'): Promise<SqliteIntegrityReport> {
    this.assertInitialized();
    const timingsMs: Record<string, number> = {};
    const timed = <T>(name: string, run: () => T): T => {
      const startedAt = performance.now();
      try {
        return run();
      } finally {
        timingsMs[name] = performance.now() - startedAt;
      }
    };
    const count = (table: string): number =>
      Number(this.database.selectValue(`SELECT count(*) FROM ${table}`));
    const integrity =
      scan === 'full'
        ? timed('integrity_check', () =>
            String(this.database.selectValue('PRAGMA integrity_check')),
          )
        : timed('probe_edges', () => this.probeTableEdges());
    return {
      scan,
      integrity,
      foreignKeyViolations:
        scan === 'full'
          ? timed(
              'foreign_key_check',
              () => queryRows(this.database, 'PRAGMA foreign_key_check').length,
            )
          : 0,
      chunkCount: timed('count_chunks', () => count('chunks')),
      ftsRowCount: timed('count_fts', () =>
        scan === 'sampled' && hasTable(this.database, 'chunks_fts_docsize')
          ? count('chunks_fts_docsize')
          : count('chunks_fts'),
      ),
      embeddingProfileCount: count('embedding_profiles'),
      embeddingCount: timed('count_embeddings', () => count('chunk_embeddings')),
      timingsMs,
    };
  }

  /** Reads the first and last row of the content tables: damage there fails at once. */
  private probeTableEdges(): string {
    try {
      for (const table of ['documents', 'document_versions', 'sections', 'chunks']) {
        this.database.selectValue(`SELECT * FROM ${table} ORDER BY rowid LIMIT 1`);
        this.database.selectValue(`SELECT * FROM ${table} ORDER BY rowid DESC LIMIT 1`);
      }
      return 'ok';
    } catch (cause) {
      return cause instanceof Error ? cause.message : 'unreadable';
    }
  }

  public async listToolDefinitions(): Promise<readonly ToolDefinitionRecord[]> {
    this.assertInitialized();
    if (!hasTable(this.database, 'tool_definitions')) return [];
    const sourcesByTool = new Map<string, ToolDefinitionRecord['sources'][number][]>();
    for (const row of queryRows(
      this.database,
      `SELECT id, tool_id, source_kind, relation, title, module_id, document_id, url, reviewed_at
       FROM tool_sources ORDER BY tool_id, id`,
    )) {
      const toolId = readString(row, 'tool_id');
      const sources = sourcesByTool.get(toolId) ?? [];
      sources.push({
        id: readString(row, 'id'),
        kind: readString(row, 'source_kind') as ToolDefinitionRecord['sources'][number]['kind'],
        relation: readString(
          row,
          'relation',
        ) as ToolDefinitionRecord['sources'][number]['relation'],
        title: readString(row, 'title'),
        moduleId: readNullableString(row, 'module_id'),
        documentId: readNullableString(row, 'document_id'),
        url: readNullableString(row, 'url'),
        reviewedAt: readString(row, 'reviewed_at'),
      });
      sourcesByTool.set(toolId, sources);
    }
    return queryRows(
      this.database,
      `SELECT id, kind, version, slug, title, short_title, aliases_json, bank_id, bank_label,
              category, description, estimated_minutes, audience, definition_json
       FROM tool_definitions ORDER BY title, id`,
    ).map((row) =>
      ToolDefinitionRecordSchema.parse({
        id: readString(row, 'id'),
        kind: readString(row, 'kind'),
        version: readString(row, 'version'),
        slug: readString(row, 'slug'),
        title: readString(row, 'title'),
        shortTitle: readString(row, 'short_title'),
        aliases: parseJsonStringArray(readString(row, 'aliases_json')),
        bankId: readString(row, 'bank_id'),
        bankLabel: readString(row, 'bank_label'),
        category: readString(row, 'category'),
        description: readString(row, 'description'),
        estimatedMinutes: readNullableNumber(row, 'estimated_minutes'),
        audience: readString(row, 'audience'),
        definition: JSON.parse(readString(row, 'definition_json')) as Record<string, unknown>,
        sources: sourcesByTool.get(readString(row, 'id')) ?? [],
      }),
    );
  }

  public async close(): Promise<void> {
    this.aliasIndex = undefined;
    this.compactText.reset();
    if (this.database.isOpen()) this.database.close();
    this.initialized = false;
  }

  /** Migration 010 layout: `chunks_fts` reads its columns from `chunks_fts_source` by chunk rowid. */
  private usesExternalContentFts(): boolean {
    this.externalContentFts ??= String(
      this.database.selectValue("SELECT sql FROM sqlite_master WHERE name = 'chunks_fts'") ?? '',
    ).includes('chunks_fts_source');
    return this.externalContentFts;
  }

  private assertInitialized(): void {
    if (!this.initialized) throw new Error('SQLite medical store is not initialized.');
  }
}
