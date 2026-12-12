import {
  CapacitorMedicalStore,
  type LocalMedDatabasePlugin,
  type NativeQueryOptions,
  type NativeQueryResult,
  type NativeSqlRow,
  type NativeVectorSearchOptions,
} from '@localmed/storage-capacitor';
import { CORE_SLICE, CORE_SLICE_PACK } from '@localmed/test-fixtures';
import { describe, expect, it, vi } from 'vitest';

function json(value: unknown): string {
  const result = JSON.stringify(value);
  if (result === undefined) throw new Error('Unable to serialize fixture value.');
  return result;
}

function fixtureRow() {
  const document = CORE_SLICE_PACK.documents.find((item) => item.id === CORE_SLICE.pneumonia);
  const section = document?.sections.find((item) => item.sectionType === 'clinical-picture');
  const chunk = section?.chunks[0];
  if (!document || !section || !chunk) throw new Error('Expected pneumonia fixture content.');
  return {
    id: document.id,
    content_pack_id: CORE_SLICE_PACK.manifest.id,
    title: document.title,
    short_title: document.shortTitle,
    source_type: document.sourceType,
    status: document.status,
    specialty_json: json(document.specialties),
    metadata_json: json(document.metadata),
    version_id: document.version.id,
    version_label: document.version.label,
    effective_from: document.version.effectiveFrom,
    effective_to: document.version.effectiveTo,
    source_checksum: document.version.sourceChecksum,
    extracted_at: document.version.extractedAt,
    section_id: section.id,
    document_version_id: document.version.id,
    parent_section_id: section.parentSectionId,
    section_title: section.title,
    normalized_title: section.normalizedTitle,
    section_type: section.sectionType,
    depth: section.depth,
    section_order_index: section.orderIndex,
    section_page_start: section.pageStart,
    section_page_end: section.pageEnd,
    section_anchor: section.anchor,
    path_json: json(section.sectionPath),
    chunk_id: chunk.id,
    chunk_order_index: chunk.orderIndex,
    original_text: chunk.originalText,
    normalized_text: chunk.normalizedText,
    chunk_page_start: chunk.pageStart,
    chunk_page_end: chunk.pageEnd,
    char_start: chunk.charStart,
    char_end: chunk.charEnd,
    previous_chunk_id: null,
    next_chunk_id: null,
    chunk_anchor: chunk.anchor,
    chunk_metadata_json: json(chunk.metadata),
    bm25_rank: -2.5,
  } satisfies NativeSqlRow;
}

function fixtureChunkId(): string {
  return (fixtureRow() as NativeSqlRow & { readonly chunk_id: string }).chunk_id;
}

class FakeNativePlugin implements LocalMedDatabasePlugin {
  readonly calls: NativeQueryOptions[] = [];
  readonly vectorCalls: NativeVectorSearchOptions[] = [];
  openCount = 0;
  closeCount = 0;
  closed = false;
  /** What `sqlite_master` reports for `chunks_fts`: a stored-column table unless a test says otherwise. */
  ftsDefinition = 'CREATE VIRTUAL TABLE chunks_fts USING fts5(chunk_id UNINDEXED)';
  documentSpan: NativeSqlRow = { lowest: 11, highest: 27 };

  async openPack() {
    this.openCount += 1;
    this.closed = false;
    return {
      schemaVersion: 2,
      sqliteVersion: '3.50.0-native-test',
      fts5Available: true,
      contentPackIds: [CORE_SLICE_PACK.manifest.id],
      documentCount: CORE_SLICE_PACK.documents.length,
      databasePath: '/test/core.db',
      copied: true,
      sizeBytes: 64_000,
    } as const;
  }

  async query(options: NativeQueryOptions): Promise<NativeQueryResult> {
    if (this.closed) throw new Error('native database is closed');
    this.calls.push(options);

    if (options.sql.includes("name = 'chunks_fts'")) return { rows: [{ sql: this.ftsDefinition }] };
    if (options.sql.includes('min(c.rowid)')) return { rows: [this.documentSpan] };
    if (options.sql.includes('current_version_id FROM documents')) {
      const row = fixtureRow();
      return { rows: [{ id: row.id, current_version_id: row.version_id }] };
    }
    if (options.sql.includes('FROM embedding_profiles')) {
      const profile = CORE_SLICE_PACK.embeddingProfiles[0];
      if (!profile) throw new Error('Expected a slice embedding profile.');
      return {
        rows: [
          {
            id: profile.id,
            dimensions: profile.dimensions,
            vector_format: profile.vectorFormat,
            normalization: profile.normalization,
            generator: profile.generator,
            generator_version: profile.generatorVersion,
            fingerprint: profile.fingerprint,
            metadata_json: json(profile.metadata),
          },
        ],
      };
    }

    return { rows: [fixtureRow()] };
  }

  async searchVectors(options: NativeVectorSearchOptions) {
    this.vectorCalls.push(options);
    return {
      hits: [
        {
          chunkId: fixtureChunkId(),
          score: 0.75,
        },
      ],
    };
  }

  async close(): Promise<void> {
    this.closeCount += 1;
    this.closed = true;
  }
}

function createStore(plugin: FakeNativePlugin): CapacitorMedicalStore {
  return new CapacitorMedicalStore({
    plugin,
    assetPath: 'public/content/core.db',
    databaseName: 'core.db',
    expectedSha256: `sha256:${'a'.repeat(64)}`,
  });
}

describe('CapacitorMedicalStore', () => {
  it('caches ranking fields separately from the full document catalog until close', async () => {
    const plugin = new FakeNativePlugin();
    const store = createStore(plugin);
    await store.initialize();
    const documents = await store.listSearchDocuments();
    expect(documents[0]).toEqual({
      id: fixtureRow().id,
      title: fixtureRow().title,
      shortTitle: fixtureRow().short_title,
      sourceType: fixtureRow().source_type,
      metadata: JSON.parse(String(fixtureRow().metadata_json)),
    });
    expect(await store.listSearchDocuments()).toBe(documents);
    expect(plugin.calls).toHaveLength(2);
    expect(plugin.calls[1]?.sql).toContain(
      "json_type(d.metadata_json, '$.notLegalAdvice') = 'true'",
    );
    expect(plugin.calls[1]?.sql).toContain("json_extract(d.metadata_json, '$.conceptId')");
    expect(plugin.calls[1]?.sql).toContain("json_extract(d.metadata_json, '$.interactiveRoute')");
    expect(plugin.calls[1]?.sql).not.toContain('source_checksum');
    expect(plugin.calls[1]?.sql.trim()).toMatch(/^SELECT\b/u);
    expect(plugin.calls[1]?.sql).not.toMatch(/;|--|\/\*/u);
    await store.close();
    await store.initialize();
    await store.listSearchDocuments();
    expect(plugin.calls).toHaveLength(4);
    await store.close();
  });

  it('retains source kind and ICD code for navigation filters', async () => {
    const plugin = new FakeNativePlugin();
    const store = createStore(plugin);
    await store.initialize();
    await store.listNavigationDocuments();
    const navigation = plugin.calls.find((call) => call.sql.includes("'$.sourceType'"));
    expect(navigation?.sql).toContain("json_extract(d.metadata_json, '$.mkbCode')");
    expect(navigation?.sql).toContain("json_extract(d.metadata_json, '$.conceptId')");
    expect(navigation?.sql).toContain("json_extract(d.metadata_json, '$.interactiveRoute')");
    await store.close();
  });

  it.each(['listNavigationDocuments', 'listSearchDocuments'] as const)(
    'reads %s in bounded pages',
    async (method) => {
      const plugin = new FakeNativePlugin();
      const identities = Array.from({ length: 2500 }, (_, index) => ({
        id: `document-${String(index).padStart(4, '0')}`,
        current_version_id: `version-${index}`,
      }));
      const pages: number[] = [];
      vi.spyOn(plugin, 'query').mockImplementation(async ({ sql, argsJson }) => {
        if (sql.startsWith('SELECT id, current_version_id')) return { rows: identities };
        const [idsJson] = JSON.parse(argsJson ?? '[]') as [string];
        const ids = JSON.parse(idsJson) as string[];
        pages.push(ids.length);
        return { rows: ids.map((id) => ({ ...fixtureRow(), id })) };
      });
      const store = createStore(plugin);
      await store.initialize();
      const documents = await store[method]();
      expect(pages).toEqual([1024, 1024, 452]);
      expect(documents.map((document) => document.id)).toEqual(identities.map((row) => row.id));
      await store.close();
    },
  );

  it('reads document identities without metadata for composition validation', async () => {
    const plugin = new FakeNativePlugin();
    const query = vi
      .spyOn(plugin, 'query')
      .mockResolvedValue({ rows: [{ id: 'document', current_version_id: 'version' }] });
    const store = createStore(plugin);
    await store.initialize();
    expect(await store.listDocumentIdentities()).toEqual([
      { id: 'document', versionId: 'version' },
    ]);
    expect(query).toHaveBeenCalledWith({
      sql: 'SELECT id, current_version_id FROM documents ORDER BY title COLLATE NOCASE, id',
    });
  });

  it('reads native aliases in pages without dropping identical names at a boundary', async () => {
    const plugin = new FakeNativePlugin();
    const rows = Array.from({ length: 2050 }, (_, index) => ({
      row_key: index + 1,
      id: `alias-${index}`,
      alias: 'сокращение',
      canonical_term: `термин ${index}`,
      category: null,
      weight: 1,
    }));
    const cursors: number[] = [];
    vi.spyOn(plugin, 'query').mockImplementation(async ({ sql, argsJson }) => {
      expect(sql).toContain('ORDER BY alias, rowid LIMIT ?');
      const args = JSON.parse(argsJson ?? '[]') as [number] | [string, string, number, number];
      const cursor = args.length === 1 ? 0 : args[2];
      const limit = args.length === 1 ? args[0] : args[3];
      expect(limit).toBe(1024);
      if (args.length !== 1) {
        expect(sql).toContain('alias >= ? AND (alias > ? OR rowid > ?)');
        expect(args.slice(0, 2)).toEqual(['сокращение', 'сокращение']);
      }
      cursors.push(cursor);
      return { rows: rows.slice(cursor, cursor + limit) };
    });
    const store = createStore(plugin);
    await store.initialize();
    expect((await store.listAliases()).map((entry) => entry.id)).toEqual(rows.map((row) => row.id));
    expect(cursors).toEqual([0, 1024, 2048]);
    await store.close();
  });

  it('pages the entire immutable catalog and shares it until the store closes', async () => {
    const plugin = new FakeNativePlugin();
    const rows = Array.from({ length: 2050 }, (_, index) => ({
      ...fixtureRow(),
      id: `document-${String(index).padStart(4, '0')}`,
      metadata_json: json({ retained: 'x'.repeat(2048) }),
    }));
    const query = vi.spyOn(plugin, 'query').mockImplementation(async (options) => {
      if (!options.argsJson)
        return { rows: rows.map((row) => ({ id: row.id, current_version_id: row.version_id })) };
      const [encodedIds] = JSON.parse(options.argsJson) as [string];
      const ids = JSON.parse(encodedIds) as string[];
      expect(ids.length).toBeGreaterThan(0);
      expect(ids.length).toBeLessThanOrEqual(1024);
      expect(options.sql).not.toContain('OFFSET');
      return { rows: rows.filter((row) => ids.includes(row.id)) };
    });
    const store = createStore(plugin);
    await store.initialize();
    const [first, second] = await Promise.all([store.listDocuments(), store.listDocuments()]);
    expect(first).toHaveLength(2050);
    expect(new Set(first.map((row) => row.id)).size).toBe(2050);
    expect(first.at(-1)?.metadata['retained']).toBe('x'.repeat(2048));
    expect(second).toBe(first);
    expect(query).toHaveBeenCalledTimes(4);
    await store.close();
    await store.initialize();
    expect(await store.listDocuments()).toHaveLength(2050);
    expect(query).toHaveBeenCalledTimes(8);
  });

  it('reports a persistent native SQLite backend', async () => {
    const plugin = new FakeNativePlugin();
    const store = createStore(plugin);
    await expect(store.initialize()).resolves.toMatchObject({
      backend: 'sqlite-native',
      persistent: true,
      installation: 'copied',
      sizeBytes: 64_000,
      documentCount: CORE_SLICE_PACK.documents.length,
      fts5Available: true,
    });
    await store.close();
    expect(plugin.closed).toBe(true);
  });

  it('keeps a shared native database open until the last store closes', async () => {
    const plugin = new FakeNativePlugin();
    const first = createStore(plugin);
    const second = createStore(plugin);

    await first.initialize();
    await second.initialize();
    expect(plugin.openCount).toBe(1);

    await first.close();
    expect(plugin.closeCount).toBe(0);
    await expect(second.listDocuments()).resolves.toHaveLength(1);

    await second.close();
    expect(plugin.closeCount).toBe(1);
  });

  it('maps native rows into the portable document contract', async () => {
    const plugin = new FakeNativePlugin();
    const store = createStore(plugin);
    await store.initialize();
    const documents = await store.listDocuments();
    expect(documents[0]).toMatchObject({
      id: CORE_SLICE.pneumonia,
      contentPackId: CORE_SLICE_PACK.manifest.id,
    });
  });

  it('executes the same FTS5 query shape as the WASM store', async () => {
    const plugin = new FakeNativePlugin();
    const store = createStore(plugin);
    await store.initialize();
    const hits = await store.search({
      ftsQuery: '"тахипноэ"* OR "лихорадка"*',
      terms: ['тахипноэ', 'лихорадка'],
      filters: {},
      limit: 5,
    });
    expect(hits[0]).toMatchObject({
      document: { id: CORE_SLICE.pneumonia },
      rank: 2.5,
    });
    // One probe for the FTS layout (cached for the store's life), then the two search statements.
    expect(plugin.calls).toHaveLength(3);
    expect(plugin.calls[0]?.sql).toContain("name = 'chunks_fts'");
    const candidateCall = plugin.calls.at(-2);
    const hydrationCall = plugin.calls.at(-1);
    expect(candidateCall?.sql).toContain('AS chunk_id, ranked.bm25_rank AS bm25_rank');
    expect(candidateCall?.sql).toContain('PARTITION BY window_source.document_version_id');
    expect(candidateCall?.sql).toContain('bm25(chunks_fts');
    expect(candidateCall?.sql).not.toContain('c.original_text');
    expect(JSON.parse(candidateCall?.argsJson ?? '[]')).toEqual([
      '"тахипноэ"* OR "лихорадка"*',
      20,
      3,
      5,
    ]);
    expect(hydrationCall?.sql).toContain('c.original_text');
    expect(hydrationCall?.sql).not.toContain('bm25(chunks_fts');
    expect(JSON.parse(hydrationCall?.argsJson ?? '[]')).toEqual([fixtureChunkId()]);

    await store.search({
      ftsQuery: '"тахипноэ"* OR "лихорадка"*',
      terms: ['тахипноэ', 'лихорадка'],
      filters: {},
      limit: 5,
      diversifyDocuments: false,
    });
    expect(JSON.parse(plugin.calls.at(-2)?.argsJson ?? '[]')).toEqual([
      '"тахипноэ"* OR "лихорадка"*',
      20,
      5,
      5,
    ]);
  });

  it('reaches the filter columns of an external-content index through the base tables by rowid', async () => {
    const plugin = new FakeNativePlugin();
    plugin.ftsDefinition =
      'CREATE VIRTUAL TABLE chunks_fts USING fts5(content = chunks_fts_source)';
    const store = createStore(plugin);
    await store.initialize();
    await store.search({
      ftsQuery: '"тахипноэ"*',
      terms: ['тахипноэ'],
      filters: { documentIds: ['a', 'b'], sectionTypes: ['diagnostics'] },
      limit: 3,
    });
    const sql = plugin.calls.at(-2)?.sql ?? '';
    expect(sql).toContain('CROSS JOIN chunks c ON c.rowid = chunks_fts.rowid');
    expect(sql).toContain('chunks_fts.rowid BETWEEN ? AND ?');
    expect(sql).toContain('dv.document_id IN (SELECT value FROM json_each(?))');
    expect(JSON.parse(plugin.calls[1]?.argsJson ?? '[]')).toEqual(['["a","b"]']);
    expect(JSON.parse(plugin.calls.at(-2)?.argsJson ?? '[]')).toEqual([
      '"тахипноэ"*',
      11,
      27,
      '["a","b"]',
      'diagnostics',
      12,
      3,
      3,
    ]);
    expect(sql).not.toContain('chunks_fts.document_id');
    expect(sql).not.toContain('chunks_fts.chunk_id AS');
    // Stored-column packs keep the direct column reads (their FTS rowids are not chunk rowids).
    const legacyPlugin = new FakeNativePlugin();
    const legacy = createStore(legacyPlugin);
    await legacy.initialize();
    await legacy.search({
      ftsQuery: '"тахипноэ"*',
      terms: ['тахипноэ'],
      filters: { documentIds: ['a'] },
      limit: 3,
    });
    expect(legacyPlugin.calls.at(-2)?.sql).toContain('d.id = chunks_fts.document_id');
  });

  it('skips FTS ranking in a pack that has none of the requested documents', async () => {
    const plugin = new FakeNativePlugin();
    plugin.ftsDefinition =
      'CREATE VIRTUAL TABLE chunks_fts USING fts5(content = chunks_fts_source)';
    plugin.documentSpan = { lowest: null, highest: null };
    const store = createStore(plugin);
    await store.initialize();
    expect(
      await store.search({
        ftsQuery: '"тахипноэ"*',
        terms: ['тахипноэ'],
        filters: { documentIds: ['missing'] },
        limit: 3,
      }),
    ).toEqual([]);
    expect(plugin.calls).toHaveLength(2);
    expect(plugin.calls[1]?.sql).toContain('min(c.rowid)');
  });

  it('pushes specialty and age-group filters into native SQL and vector search', async () => {
    const plugin = new FakeNativePlugin();
    const store = createStore(plugin);
    await store.initialize();

    await store.search({
      ftsQuery: '"тахипноэ"*',
      terms: ['тахипноэ'],
      filters: { specialties: ['pediatrics'], ageGroups: ['children'] },
      limit: 1,
    });
    const candidateCall = plugin.calls.at(-2);
    expect(candidateCall?.sql).toContain('json_each(d.specialty_json)');
    expect(candidateCall?.sql).toContain("json_extract(d.metadata_json, '$.ageGroups')");
    expect(JSON.parse(candidateCall?.argsJson ?? '[]')).toEqual([
      '"тахипноэ"*',
      'pediatrics',
      'children',
      4,
      3,
      1,
    ]);

    const profile = CORE_SLICE_PACK.embeddingProfiles[0];
    const embedding = CORE_SLICE_PACK.embeddings.find(
      (item) => item.profileId === profile?.id && item.chunkId === fixtureChunkId(),
    );
    if (!profile || !embedding) throw new Error('Expected a pneumonia embedding fixture.');
    await store.searchVector({
      profileId: profile.id,
      vector: embedding.values,
      norm: embedding.norm,
      filters: { specialties: ['pediatrics'], ageGroups: ['children'] },
      limit: 1,
    });
    expect(plugin.vectorCalls.at(-1)).toMatchObject({
      specialties: ['pediatrics'],
      ageGroups: ['children'],
    });
  });

  it('loads the native embedding profile and hydrates exact vector hits', async () => {
    const plugin = new FakeNativePlugin();
    const store = createStore(plugin);
    await store.initialize();

    const profile = CORE_SLICE_PACK.embeddingProfiles[0];
    const embedding = CORE_SLICE_PACK.embeddings.find(
      (item) => item.profileId === profile?.id && item.chunkId === fixtureChunkId(),
    );
    if (!profile || !embedding) throw new Error('Expected a pneumonia embedding fixture.');

    await expect(store.listEmbeddingProfiles()).resolves.toEqual([profile]);
    await expect(
      store.searchVector({
        profileId: profile.id,
        vector: embedding.values,
        norm: embedding.norm,
        filters: {},
        limit: 5,
      }),
    ).resolves.toMatchObject([
      {
        document: { id: CORE_SLICE.pneumonia },
        score: 0.75,
      },
    ]);

    const vectorCall = plugin.vectorCalls[0];
    expect(vectorCall).toMatchObject({
      profileId: profile.id,
      vectorNorm: embedding.norm,
      limit: 100,
    });
    expect(Buffer.from(vectorCall?.vectorBase64 ?? '', 'base64')).toHaveLength(profile.dimensions);
  });
});

describe('native open lifetime', () => {
  it('shares one acquisition for concurrent initialize calls on the same adapter', async () => {
    const plugin = new FakeNativePlugin();
    const adapter = createStore(plugin);
    await Promise.all([adapter.initialize(), adapter.initialize(), adapter.initialize()]);
    expect(plugin.openCount).toBe(1);
    await adapter.close();
    expect(plugin.closeCount).toBe(1);
  });

  it('waits for a delayed native open before closing and allows a clean re-open', async () => {
    const plugin = new FakeNativePlugin();
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const originalOpen = plugin.openPack.bind(plugin);
    const open = vi.spyOn(plugin, 'openPack').mockImplementationOnce(async () => {
      await gate;
      return originalOpen();
    });
    const adapter = createStore(plugin);
    const opening = adapter.initialize();
    await vi.waitFor(() => expect(open).toHaveBeenCalledOnce());
    const closing = adapter.close();
    expect(plugin.closeCount).toBe(0);
    release?.();
    await opening;
    await closing;
    expect(plugin.openCount).toBe(1);
    expect(plugin.closeCount).toBe(1);
    await adapter.initialize();
    expect(plugin.openCount).toBe(2);
    await adapter.close();
    expect(plugin.closeCount).toBe(2);
  });

  it('does not retain a failed opening promise when retrying', async () => {
    const plugin = new FakeNativePlugin();
    vi.spyOn(plugin, 'openPack').mockRejectedValueOnce(new Error('FTS5 unavailable'));
    const adapter = createStore(plugin);
    await expect(adapter.initialize()).rejects.toThrow('FTS5 unavailable');
    await adapter.close();
    await expect(adapter.initialize()).resolves.toMatchObject({ fts5Available: true });
    await adapter.close();
  });

  it('keeps multiple named native SQLite databases open concurrently and routes queries by databaseName', async () => {
    const plugin = new FakeNativePlugin();
    const core = new CapacitorMedicalStore({
      assetPath: 'public/content/core.db',
      databaseName: 'core.db',
      expectedSha256: 'a'.repeat(64),
      plugin,
    });
    const mod = new CapacitorMedicalStore({
      assetPath: 'public/content/icd11.db',
      databaseName: 'icd11.db',
      expectedSha256: 'b'.repeat(64),
      plugin,
    });
    await core.initialize();
    await mod.initialize();
    await core.listDocumentIdentities();
    await mod.listDocumentIdentities();

    const coreCall = plugin.calls.find((call) => call.databaseName === undefined);
    const modCall = plugin.calls.find((call) => call.databaseName === 'icd11.db');
    expect(coreCall).toBeDefined();
    expect(modCall).toBeDefined();

    await mod.close();
    await core.close();
    expect(plugin.closeCount).toBe(2);
  });
});
