import {
  type ContentPackSeed,
  type CoreIdentityHit,
  CoreIdentityHitSchema,
  type EmbeddingProfile,
  EmbeddingProfileSchema,
  normalizeCoreIdentityName,
  type SearchFilters,
} from '@localmed/contracts';
import {
  type AliasRecord,
  type ChunkRecord,
  type DocumentRecord,
  parseJsonObject,
  parseJsonStringArray,
  type SectionRecord,
} from '@localmed/domain';
import type {
  DocumentIdentity,
  LexicalHit,
  LexicalSearchRequest,
  MedicalStore,
  SearchDocumentDescriptor,
  StorageHealth,
  VectorHit,
  VectorScore,
  VectorSearchRequest,
} from '@localmed/storage';

import {
  LocalMedDatabase,
  type LocalMedDatabasePlugin,
  type NativeDatabaseHealth,
  type NativeSqlRow,
  type NativeSqlValue,
  type OpenPackOptions,
} from './plugin';

interface NativeDatabaseSession {
  readonly databaseName: string;
  readonly key: string;
  readonly health: NativeDatabaseHealth;
  references: number;
}

interface NativePluginState {
  readonly sessions: Map<string, NativeDatabaseSession>;
  tail: Promise<void>;
}

const nativePluginStates = new WeakMap<LocalMedDatabasePlugin, NativePluginState>();

function nativePluginState(plugin: LocalMedDatabasePlugin): NativePluginState {
  const existing = nativePluginStates.get(plugin);
  if (existing) return existing;
  const state: NativePluginState = { sessions: new Map(), tail: Promise.resolve() };
  nativePluginStates.set(plugin, state);
  return state;
}

async function withNativePluginLock<T>(
  plugin: LocalMedDatabasePlugin,
  task: (state: NativePluginState) => Promise<T>,
): Promise<T> {
  const state = nativePluginState(plugin);
  const previous = state.tail;
  let release!: () => void;
  state.tail = new Promise<void>((resolve) => {
    release = resolve;
  });
  await previous;
  try {
    return await task(state);
  } finally {
    release();
  }
}

function nativeDatabaseKey(options: OpenPackOptions): string {
  return JSON.stringify([options.assetPath, options.databaseName, options.expectedSha256]);
}

async function acquireNativeDatabase(
  plugin: LocalMedDatabasePlugin,
  options: OpenPackOptions,
  mode: 'pack' | 'module-file' = 'pack',
): Promise<NativeDatabaseSession> {
  const key = nativeDatabaseKey(options);
  return withNativePluginLock(plugin, async (state) => {
    const existing = state.sessions.get(options.databaseName);
    if (existing) {
      if (existing.key !== key) {
        throw new Error('A different packaged native SQLite database is already open.');
      }
      existing.references += 1;
      return existing;
    }

    const health =
      mode === 'module-file' && plugin.openModuleFile
        ? await plugin.openModuleFile({
            databaseName: options.databaseName,
            expectedSha256: options.expectedSha256,
          })
        : await plugin.openPack(options);
    const session: NativeDatabaseSession = {
      databaseName: options.databaseName,
      key,
      health,
      references: 1,
    };
    state.sessions.set(options.databaseName, session);
    return session;
  });
}

async function releaseNativeDatabase(
  plugin: LocalMedDatabasePlugin,
  session: NativeDatabaseSession,
): Promise<void> {
  await withNativePluginLock(plugin, async (state) => {
    if (state.sessions.get(session.databaseName) !== session) return;
    session.references -= 1;
    if (session.references > 0) return;
    state.sessions.delete(session.databaseName);
    await plugin.close(
      session.databaseName === 'core.db' ? undefined : { databaseName: session.databaseName },
    );
  });
}

function readString(row: NativeSqlRow, column: string): string {
  const value = row[column];
  if (typeof value !== 'string') throw new Error(`Expected string column: ${column}`);
  return value;
}

function readNumber(row: NativeSqlRow, column: string): number {
  const value = row[column];
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`Expected number column: ${column}`);
  }
  return value;
}

function readNullableString(row: NativeSqlRow, column: string): string | null {
  const value = row[column];
  if (value === null) return null;
  if (typeof value !== 'string') throw new Error(`Expected nullable string column: ${column}`);
  return value;
}

function readNullableNumber(row: NativeSqlRow, column: string): number | null {
  const value = row[column];
  if (value === null) return null;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`Expected nullable number column: ${column}`);
  }
  return value;
}

function toDocument(row: NativeSqlRow): DocumentRecord {
  return {
    id: readString(row, 'id'),
    contentPackId: readString(row, 'content_pack_id'),
    title: readString(row, 'title'),
    shortTitle: readNullableString(row, 'short_title'),
    sourceType: readString(row, 'source_type'),
    status: readString(row, 'status'),
    specialties: parseJsonStringArray(readString(row, 'specialty_json')),
    metadata: parseJsonObject(readString(row, 'metadata_json')),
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

function toSection(row: NativeSqlRow): SectionRecord {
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

function toEmbeddingProfile(row: NativeSqlRow): EmbeddingProfile {
  return EmbeddingProfileSchema.parse({
    id: readString(row, 'id'),
    dimensions: readNumber(row, 'dimensions'),
    vectorFormat: readString(row, 'vector_format'),
    normalization: readString(row, 'normalization'),
    generator: readString(row, 'generator'),
    generatorVersion: readString(row, 'generator_version'),
    fingerprint: readString(row, 'fingerprint'),
    metadata: parseJsonObject(readString(row, 'metadata_json')),
  });
}

function encodeSignedInt8(values: readonly number[]): string {
  const bytes = new Uint8Array(values.length);
  for (const [index, value] of values.entries()) {
    if (!Number.isInteger(value) || value < -127 || value > 127) {
      throw new RangeError(`Invalid signed int8 value at index ${index}: ${value}`);
    }
    bytes[index] = value < 0 ? value + 256 : value;
  }
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return globalThis.btoa(binary);
}

function toChunk(row: NativeSqlRow): ChunkRecord {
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

/** Rows per native reply for large document and alias listings. */
const NATIVE_LIST_PAGE_SIZE = 1024;

// Keep this projection comment-free for the native bridge. Target IDs collapse duplicate results.
const SEARCH_DOCUMENT_METADATA = `json_object(
    'terminology', json_extract(d.metadata_json, '$.terminology'),
    'declaredAliases', json_extract(d.metadata_json, '$.declaredAliases'),
    'navigationAliases', json_extract(d.metadata_json, '$.navigationAliases'),
    'catalogFamily', json_extract(d.metadata_json, '$.catalogFamily'),
    'ageGroups', json_extract(d.metadata_json, '$.ageGroups'),
    'entityType', json_extract(d.metadata_json, '$.entityType'),
    'conceptId', json_extract(d.metadata_json, '$.conceptId'),
    'contentMode', json_extract(d.metadata_json, '$.contentMode'),
    'sourceType', json_extract(d.metadata_json, '$.sourceType'),
    'documentKind', json_extract(d.metadata_json, '$.documentKind'),
    'interactiveAssessmentId', json_extract(d.metadata_json, '$.interactiveAssessmentId'),
    'interactiveCalculatorId', json_extract(d.metadata_json, '$.interactiveCalculatorId'),
    'interactiveRoute', json_extract(d.metadata_json, '$.interactiveRoute'),
    'calculationRequired', json(CASE WHEN json_type(d.metadata_json, '$.calculationRequired') = 'true'
      THEN 'true' ELSE 'false' END),
    'notLegalAdvice', json(CASE WHEN json_type(d.metadata_json, '$.notLegalAdvice') = 'true'
      THEN 'true' ELSE 'false' END),
    'targetDocumentId', json_extract(d.metadata_json, '$.targetDocumentId'),
    'icd10Codes', json_extract(d.metadata_json, '$.icd10Codes'),
    'mkbCode', json_extract(d.metadata_json, '$.mkbCode'),
    'nameLat', json_extract(d.metadata_json, '$.nameLat'),
    'publisher', json_extract(d.metadata_json, '$.publisher'),
    'sourceLabel', json_extract(d.metadata_json, '$.sourceLabel'),
    'issuer', json_extract(d.metadata_json, '$.issuer'),
    'linkedMnnDocumentId', json_extract(d.metadata_json, '$.linkedMnnDocumentId'),
    'inn', json_extract(d.metadata_json, '$.inn'),
    'standardizedInn', json_extract(d.metadata_json, '$.standardizedInn'),
    'tradeName', json_extract(d.metadata_json, '$.tradeName')
  )`;

const SEARCH_DOCUMENT_SELECT = `
  SELECT d.id, d.title, d.short_title, d.source_type, ${SEARCH_DOCUMENT_METADATA} AS metadata_json
  FROM documents d
`;

// `clinicalMedicationLinks`: a drug card lists the recommendations naming it from this listing (the
// full one is megabytes per drug substance). Instruction fields (`registrationNumber`…) are not
// here: instructions live in modules, never in the native core.
const NAVIGATION_DOCUMENT_SELECT = `
  SELECT d.id, d.content_pack_id, d.title, d.short_title, d.source_type, d.status,
    d.specialty_json, json_object(
      'terminology', json_extract(d.metadata_json, '$.terminology'),
      'primaryModuleId', json_extract(d.metadata_json, '$.primaryModuleId'),
      'moduleIds', json_extract(d.metadata_json, '$.moduleIds'),
      'definitionPreviewAnchor', json_extract(d.metadata_json, '$.definitionPreviewAnchor'),
      'terminologyMentionAnchors', json_extract(d.metadata_json, '$.terminologyMentionAnchors'),
      'ageCategories', json_extract(d.metadata_json, '$.ageCategories'),
      'clinicalMedicationLinks', json_extract(d.metadata_json, '$.clinicalMedicationLinks'),
      'declaredAliases', json_extract(d.metadata_json, '$.declaredAliases'),
      'navigationAliases', json_extract(d.metadata_json, '$.navigationAliases'),
      'catalogFamily', json_extract(d.metadata_json, '$.catalogFamily'),
      'ageGroups', json_extract(d.metadata_json, '$.ageGroups'),
      'entityType', json_extract(d.metadata_json, '$.entityType'),
      'conceptId', json_extract(d.metadata_json, '$.conceptId'),
      'sourceType', json_extract(d.metadata_json, '$.sourceType'),
      'mkbCode', json_extract(d.metadata_json, '$.mkbCode'),
      'icd10Codes', json_extract(d.metadata_json, '$.icd10Codes'),
      'nameLat', json_extract(d.metadata_json, '$.nameLat'),
      'publisher', json_extract(d.metadata_json, '$.publisher'),
      'sourceLabel', json_extract(d.metadata_json, '$.sourceLabel'),
      'issuer', json_extract(d.metadata_json, '$.issuer'),
      'linkedMnnDocumentId', json_extract(d.metadata_json, '$.linkedMnnDocumentId'),
      'contentMode', json_extract(d.metadata_json, '$.contentMode'),
      'targetDocumentId', json_extract(d.metadata_json, '$.targetDocumentId'),
      'canonicalDefinition', json_extract(d.metadata_json, '$.canonicalDefinition'),
      'classificationParentTitle', json_extract(d.metadata_json, '$.classificationPath[0].title'),
      'keywords', json_extract(d.metadata_json, '$.keywords'),
      'interactiveAssessmentId', json_extract(d.metadata_json, '$.interactiveAssessmentId'),
      'interactiveCalculatorId', json_extract(d.metadata_json, '$.interactiveCalculatorId'),
      'interactiveRoute', json_extract(d.metadata_json, '$.interactiveRoute'),
      'calculationRequired', json(CASE WHEN json_type(d.metadata_json, '$.calculationRequired') = 'true'
        THEN 'true' ELSE 'false' END),
      'notLegalAdvice', json(CASE WHEN json_type(d.metadata_json, '$.notLegalAdvice') = 'true'
        THEN 'true' ELSE 'false' END)
    ) AS metadata_json,
    dv.id AS version_id, dv.version_label, dv.effective_from, dv.effective_to,
    dv.source_checksum, dv.extracted_at
  FROM documents d JOIN document_versions dv ON dv.id = d.current_version_id
`;

const DOCUMENT_SELECT = `
  SELECT d.id, d.content_pack_id, d.title, d.short_title, d.source_type, d.status,
    d.specialty_json, d.metadata_json, dv.id AS version_id, dv.version_label,
    dv.effective_from, dv.effective_to, dv.source_checksum, dv.extracted_at
  FROM documents d
  JOIN document_versions dv ON dv.id = d.current_version_id
`;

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

function chunkHitSelect(metadata = 'd.metadata_json'): string {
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
  bind: NativeSqlValue[],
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

export interface CapacitorMedicalStoreOptions extends OpenPackOptions {
  readonly plugin?: LocalMedDatabasePlugin;
  /** `'pack'` opens a bundled asset pack (default); `'module-file'` opens an installed module DB. */
  readonly mode?: 'pack' | 'module-file';
}

/**
 * The lexical window is counted in chunks, so one long book or a family of near-identical cards
 * could fill it and push every other document out before grouping. Rank a wider bm25 window, keep
 * each document's best chunks for lookup, then cut to the requested limit. Clinical branches
 * retain the same bounded window without the document quota so context sections survive.
 */
const LEXICAL_OVERFETCH = 4;
const LEXICAL_CHUNKS_PER_DOCUMENT = 3;
const ROWID_BOUND_MAX_DOCUMENTS = 64;

export class CapacitorMedicalStore implements MedicalStore {
  private readonly plugin: LocalMedDatabasePlugin;
  private initialized = false;
  private documents: Promise<readonly DocumentRecord[]> | undefined;
  private searchDocuments: Promise<readonly SearchDocumentDescriptor[]> | undefined;
  private identities: Promise<readonly DocumentIdentity[]> | undefined;
  private nativeHealth: NativeDatabaseHealth | undefined;
  private nativeSession: NativeDatabaseSession | undefined;
  private opening: Promise<NativeDatabaseSession> | undefined;
  private closing: Promise<void> | undefined;
  private externalContentFts: Promise<boolean> | undefined;

  public constructor(private readonly options: CapacitorMedicalStoreOptions) {
    this.plugin = options.plugin ?? LocalMedDatabase;
  }

  public async initialize(seed?: ContentPackSeed): Promise<StorageHealth> {
    if (seed) {
      throw new Error('The native SQLite store accepts compiled content packs only.');
    }
    if (this.closing) await this.closing;
    if (!this.initialized) {
      this.opening ??= acquireNativeDatabase(
        this.plugin,
        {
          assetPath: this.options.assetPath,
          databaseName: this.options.databaseName,
          expectedSha256: this.options.expectedSha256,
        },
        this.options.mode ?? 'pack',
      );
      const opening = this.opening;
      try {
        this.nativeSession = await opening;
        this.nativeHealth = this.nativeSession.health;
        this.initialized = true;
      } finally {
        if (this.opening === opening) this.opening = undefined;
      }
    }
    return this.getHealth();
  }

  public async getHealth(): Promise<StorageHealth> {
    this.assertInitialized();
    const health = this.nativeHealth;
    if (!health) throw new Error('Native SQLite health is unavailable.');
    return {
      schemaVersion: health.schemaVersion,
      sqliteVersion: health.sqliteVersion,
      fts5Available: health.fts5Available,
      contentPackIds: health.contentPackIds,
      documentCount: health.documentCount,
      backend: 'sqlite-native',
      persistent: true,
      installation: health.copied ? 'copied' : 'reused',
      sizeBytes: health.sizeBytes,
    };
  }

  public async lookupCoreIdentities(query: string): Promise<readonly CoreIdentityHit[]> {
    this.assertInitialized();
    if (!(await this.query("SELECT 1 FROM sqlite_master WHERE name = 'core_identities'")).length)
      return [];
    return (
      await this.query(
        `
      SELECT n.name, t.title, t.kind, t.coverage, t.target_json
      FROM core_identities n JOIN core_identity_targets t
        ON t.target_id = n.target_id AND t.module_id = n.module_id
      WHERE n.normalized_name = ? ORDER BY t.title, t.module_id, t.target_id
    `,
        [normalizeCoreIdentityName(query)],
      )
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
    if (!(await this.query("SELECT 1 FROM sqlite_master WHERE name = 'core_identities'")).length)
      return [];
    return (await this.query('SELECT DISTINCT name FROM core_identities ORDER BY name')).map(
      (row) => readString(row, 'name'),
    );
  }

  public async listDocumentIdentities(): Promise<readonly DocumentIdentity[]> {
    this.assertInitialized();
    this.identities ??= this.query(
      'SELECT id, current_version_id FROM documents ORDER BY title COLLATE NOCASE, id',
    )
      .then((rows) =>
        rows.map((row) => ({
          id: readString(row, 'id'),
          versionId: readString(row, 'current_version_id'),
        })),
      )
      .catch((error: unknown) => {
        this.identities = undefined;
        throw error;
      });
    return this.identities;
  }

  public async listSearchDocuments(): Promise<readonly SearchDocumentDescriptor[]> {
    this.assertInitialized();
    this.searchDocuments ??= this.readDocumentPages(SEARCH_DOCUMENT_SELECT, (row) => ({
      id: readString(row, 'id'),
      title: readString(row, 'title'),
      shortTitle: readNullableString(row, 'short_title'),
      sourceType: readString(row, 'source_type'),
      metadata: parseJsonObject(readString(row, 'metadata_json')),
    })).catch((error: unknown) => {
      this.searchDocuments = undefined;
      throw error;
    });
    return this.searchDocuments;
  }

  public async listNavigationDocuments(): Promise<readonly DocumentRecord[]> {
    this.assertInitialized();
    return this.readDocumentPages(NAVIGATION_DOCUMENT_SELECT, toDocument);
  }

  public async listDocuments(): Promise<readonly DocumentRecord[]> {
    this.assertInitialized();
    this.documents ??= this.readDocumentPages(DOCUMENT_SELECT, toDocument);
    const pending = this.documents;
    try {
      return await pending;
    } finally {
      if (this.documents === pending) this.documents = undefined;
    }
  }

  private async readDocumentPages<T>(
    projection: string,
    readDocument: (row: NativeSqlRow) => T,
  ): Promise<readonly T[]> {
    const identities = await this.listDocumentIdentities();
    const documents: T[] = [];
    // One catalog reply can run the Android WebView out of memory. Let interactive native queries
    // run between small pages and keep the immutable identity list's title order.
    for (let offset = 0; offset < identities.length; offset += NATIVE_LIST_PAGE_SIZE) {
      const ids = identities
        .slice(offset, offset + NATIVE_LIST_PAGE_SIZE)
        .map((document) => document.id);
      const rows = await this.query(
        `${projection} WHERE d.id IN (SELECT value FROM json_each(?))
         ORDER BY d.title COLLATE NOCASE, d.id`,
        [JSON.stringify(ids)],
      );
      if (rows.length !== ids.length)
        throw new Error('Native document catalog changed while reading.');
      documents.push(...rows.map(readDocument));
    }
    return documents;
  }

  public async getDocument(id: string): Promise<DocumentRecord | null> {
    const row = (await this.query(`${DOCUMENT_SELECT} WHERE d.id = ? LIMIT 1`, [id]))[0];
    return row ? toDocument(row) : null;
  }

  public async getDocumentByVersionId(versionId: string): Promise<DocumentRecord | null> {
    const row = (await this.query(`${DOCUMENT_SELECT} WHERE dv.id = ? LIMIT 1`, [versionId]))[0];
    return row ? toDocument(row) : null;
  }

  public async getSectionsByDocument(documentId: string): Promise<readonly SectionRecord[]> {
    return (
      await this.query(
        `${SECTION_SELECT}
         JOIN document_versions dv ON dv.id = s.document_version_id
         WHERE dv.document_id = ?
         ORDER BY s.order_index`,
        [documentId],
      )
    ).map(toSection);
  }

  public async getSection(id: string): Promise<SectionRecord | null> {
    const row = (await this.query(`${SECTION_SELECT} WHERE s.id = ? LIMIT 1`, [id]))[0];
    return row ? toSection(row) : null;
  }

  public async getChunksByDocument(documentId: string): Promise<readonly ChunkRecord[]> {
    return (
      await this.query(
        `${CHUNK_SELECT}
         JOIN sections s ON s.id = c.section_id
         JOIN document_versions dv ON dv.id = s.document_version_id
         WHERE dv.document_id = ?
         ORDER BY s.order_index, c.order_index`,
        [documentId],
      )
    ).map(toChunk);
  }

  public async getChunksBySection(sectionId: string): Promise<readonly ChunkRecord[]> {
    return (
      await this.query(`${CHUNK_SELECT} WHERE c.section_id = ? ORDER BY c.order_index`, [sectionId])
    ).map(toChunk);
  }

  public async getChunk(id: string): Promise<ChunkRecord | null> {
    const row = (await this.query(`${CHUNK_SELECT} WHERE c.id = ? LIMIT 1`, [id]))[0];
    return row ? toChunk(row) : null;
  }

  public async getChunkWindow(chunkId: string, radius: number): Promise<readonly ChunkRecord[]> {
    const focus = await this.getChunk(chunkId);
    if (!focus) return [];
    return (
      await this.query(
        `${CHUNK_SELECT}
         WHERE c.document_version_id = ? AND c.order_index BETWEEN ? AND ?
         ORDER BY c.order_index`,
        [
          focus.documentVersionId,
          Math.max(0, focus.orderIndex - radius),
          focus.orderIndex + radius,
        ],
      )
    ).map(toChunk);
  }

  /** The cold lookup reads a few exact keys from the alias index. */
  public async lookupAliasTerms(spellings: readonly string[]): Promise<readonly string[]> {
    if (spellings.length === 0) return [];
    const rows = await this.query(
      `SELECT canonical_term FROM aliases WHERE alias IN (${spellings.map(() => '?').join(',')})
       ORDER BY alias, rowid LIMIT 32`,
      spellings,
    );
    return rows.map((row) => readString(row, 'canonical_term'));
  }

  public async listAliases(): Promise<readonly AliasRecord[]> {
    const aliases: AliasRecord[] = [];
    let after: { alias: string; rowId: number } | undefined;
    for (;;) {
      // Use the alias index and its rowid tie order. A page can end inside identical aliases.
      const rows = await this.query(
        `SELECT rowid AS row_key, id, canonical_term, alias, category, weight FROM aliases
         ${after ? 'WHERE alias >= ? AND (alias > ? OR rowid > ?)' : ''}
         ORDER BY alias, rowid LIMIT ?`,
        after
          ? [after.alias, after.alias, after.rowId, NATIVE_LIST_PAGE_SIZE]
          : [NATIVE_LIST_PAGE_SIZE],
      );
      for (const row of rows) {
        aliases.push({
          id: readString(row, 'id'),
          canonicalTerm: readString(row, 'canonical_term'),
          alias: readString(row, 'alias'),
          category: readNullableString(row, 'category'),
          weight: readNumber(row, 'weight'),
        });
      }
      const last = rows.at(-1);
      if (rows.length < NATIVE_LIST_PAGE_SIZE || !last) return aliases;
      after = { alias: readString(last, 'alias'), rowId: readNumber(last, 'row_key') };
    }
  }

  public async listEmbeddingProfiles(): Promise<readonly EmbeddingProfile[]> {
    this.assertInitialized();
    if (typeof this.plugin.searchVectors !== 'function') return [];
    return (
      await this.query(
        `SELECT id, dimensions, vector_format, normalization, generator,
          generator_version, fingerprint, metadata_json
         FROM embedding_profiles
         ORDER BY id`,
      )
    ).map(toEmbeddingProfile);
  }

  public async searchVector(request: VectorSearchRequest): Promise<readonly VectorHit[]> {
    // Native code applies document metadata filters while scanning vectors. Keep a wider window
    // so hydration can still return the requested number after defensive post-filtering.
    const scores = await this.scoreVectors({
      ...request,
      limit: Math.min(500, Math.max(request.limit * 10, 100)),
    });
    return (await this.hydrateVectorHits(scores, request.filters)).slice(0, request.limit);
  }

  public async scoreVectors(request: VectorSearchRequest): Promise<readonly VectorScore[]> {
    this.assertInitialized();
    if (typeof this.plugin.searchVectors !== 'function') return [];
    const nativeResult = await this.plugin.searchVectors({
      profileId: request.profileId,
      vectorBase64: encodeSignedInt8(request.vector),
      vectorNorm: request.norm,
      limit: request.limit,
      ...(request.filters.documentIds?.length ? { documentIds: request.filters.documentIds } : {}),
      ...(request.filters.specialties?.length ? { specialties: request.filters.specialties } : {}),
      ...(request.filters.ageGroups?.length ? { ageGroups: request.filters.ageGroups } : {}),
      ...(request.filters.sectionTypes?.length
        ? { sectionTypes: request.filters.sectionTypes }
        : {}),
    });
    return nativeResult.hits;
  }

  public async hydrateVectorHits(
    scores: readonly VectorScore[],
    filters: SearchFilters,
  ): Promise<readonly VectorHit[]> {
    this.assertInitialized();
    if (scores.length === 0) return [];
    const scoreByChunk = new Map(scores.map((hit) => [hit.chunkId, hit.score]));
    const chunkIds = [...scoreByChunk.keys()];
    const rows = await this.query(
      `${chunkHitSelect()} WHERE c.id IN (${placeholders(chunkIds.length)})`,
      chunkIds,
    );

    return rows
      .map((row): VectorHit | null => {
        const chunk = toChunk(row);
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

  public async search(request: LexicalSearchRequest): Promise<readonly LexicalHit[]> {
    // Keep the FTS phase narrow: bm25 only needs the matching virtual-table row. The expensive
    // chunk/section/document projection is hydrated after the candidate window is bounded.
    // All filters are already in SQL; hydrating five times the returned limit only wastes I/O.
    const candidateLimit = Math.min(500, request.limit);
    const clauses = ['chunks_fts MATCH ?'];
    const bind: NativeSqlValue[] = [request.ftsQuery];
    // Migration 010 packs index chunks through an external-content view, and the FTS rowid is the
    // chunk's rowid. Reading `chunks_fts.document_id` / `chunk_id` there makes FTS5 materialise the
    // whole source-view row for every match (see SqliteMedicalStore.search); those packs reach
    // every filter column through the base tables by rowid instead. CROSS JOIN keeps the FTS table
    // as the outer loop. Older packs store the identity columns (and their FTS rowids are not
    // chunk rowids), so they keep reading them directly.
    const external = await this.usesExternalContentFts();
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
      if (external) {
        const documentIdsJson = JSON.stringify(request.filters.documentIds);
        if (request.filters.documentIds.length <= ROWID_BOUND_MAX_DOCUMENTS) {
          // Seek to the candidate documents before ranking FTS matches. The exact document
          // filter still applies inside the span, which may also cover unrelated chunks.
          const [span] = await this.query(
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
        bind.push(documentIdsJson);
      } else {
        joinDocuments();
        clauses.push(`d.id IN (${placeholders(request.filters.documentIds.length)})`);
        bind.push(...request.filters.documentIds);
      }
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
    const candidateRows = await this.query(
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
    if (candidateRows.length === 0) return [];

    const rankByChunk = new Map<string, number>();
    const orderByChunk = new Map<string, number>();
    for (const [index, row] of candidateRows.entries()) {
      const chunkId = readString(row, 'chunk_id');
      const rawRank = readNumber(row, 'bm25_rank');
      rankByChunk.set(chunkId, rawRank < 0 ? -rawRank : 1 / (1 + rawRank));
      orderByChunk.set(chunkId, index);
    }

    const select = request.compactDocumentMetadata
      ? chunkHitSelect(`${SEARCH_DOCUMENT_METADATA} AS metadata_json`)
      : chunkHitSelect();
    const rows = await this.query(`${select} WHERE c.id IN (${placeholders(rankByChunk.size)})`, [
      ...rankByChunk.keys(),
    ]);

    return rows
      .map((row): LexicalHit | null => {
        const chunk = toChunk(row);
        const rank = rankByChunk.get(chunk.id);
        if (rank === undefined) return null;
        return {
          chunk,
          section: toSection(row),
          document: toDocument(row),
          rank,
        };
      })
      .filter((hit): hit is LexicalHit => hit !== null)
      .filter((hit) => matchesPostFilters(hit.document, request.filters))
      .toSorted(
        (left, right) =>
          (orderByChunk.get(left.chunk.id) ?? Number.MAX_SAFE_INTEGER) -
          (orderByChunk.get(right.chunk.id) ?? Number.MAX_SAFE_INTEGER),
      )
      .slice(0, request.limit);
  }

  public close(): Promise<void> {
    if (this.closing) return this.closing;
    // An uncancellable native open owns the bridge until it settles. Never leave a late native
    // session alive behind a JS timeout, and never release the same adapter lease twice.
    this.closing = this.closeAfterOpen().finally(() => {
      this.closing = undefined;
    });
    return this.closing;
  }

  private async closeAfterOpen(): Promise<void> {
    if (this.opening) {
      // A failed open has no acquired session. Its caller still receives the original rejection.
      await this.opening.catch(() => undefined);
    }
    // Finish reads against their original owner; the caller still receives a failed read.
    if (this.searchDocuments) await this.searchDocuments.catch(() => undefined);
    this.searchDocuments = undefined;
    if (this.documents) await this.documents.catch(() => undefined);
    this.documents = undefined;
    if (this.identities) await this.identities.catch(() => undefined);
    this.identities = undefined;
    const session = this.nativeSession;
    this.nativeSession = undefined;
    this.nativeHealth = undefined;
    this.initialized = false;
    if (session) await releaseNativeDatabase(this.plugin, session);
  }

  private usesExternalContentFts(): Promise<boolean> {
    this.externalContentFts ??= this.query(
      "SELECT sql FROM sqlite_master WHERE name = 'chunks_fts'",
    ).then((rows) => String(rows[0]?.['sql'] ?? '').includes('chunks_fts_source'));
    return this.externalContentFts;
  }

  private async query(sql: string, args: readonly NativeSqlValue[] = []): Promise<NativeSqlRow[]> {
    this.assertInitialized();
    const result = await this.plugin.query({
      sql,
      ...(args.length > 0 ? { argsJson: JSON.stringify(args) } : {}),
      ...(this.options.databaseName !== 'core.db'
        ? { databaseName: this.options.databaseName }
        : {}),
    });
    return [...result.rows];
  }

  private assertInitialized(): void {
    if (!this.initialized) throw new Error('Native SQLite medical store is not initialized.');
  }
}
