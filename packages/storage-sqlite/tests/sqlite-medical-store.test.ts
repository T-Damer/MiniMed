import { readFile } from 'node:fs/promises';

import { expandAliases } from '@localmed/search-lexical';
import { embedPortableText, PORTABLE_HASH_PROFILE } from '@localmed/search-semantic';
import { CORE_SLICE, CORE_SLICE_PACK } from '@localmed/test-fixtures';
import { afterEach, describe, expect, it, vi } from 'vitest';

const yieldToEventLoop = vi.hoisted(() => vi.fn<() => Promise<void>>());
vi.mock('../src/yield-to-event-loop', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/yield-to-event-loop')>();
  yieldToEventLoop.mockImplementation(original.yieldToEventLoop);
  return { yieldToEventLoop };
});

import { createSqliteDefinitionReference } from '../src/definition-reference-reader';
import { SQLITE_WASM_DESERIALIZE_MAX_BYTES, SqliteMedicalStore } from '../src/index';

const stores: SqliteMedicalStore[] = [];
const SLICE_CHUNK_COUNT = CORE_SLICE_PACK.documents
  .flatMap((document) => document.sections)
  .reduce((sum, section) => sum + section.chunks.length, 0);
/** A released precompiled module that predates the tool tables. */
const PRECOMPILED_MODULE =
  'apps/app/public/content/modules/minimed-regulatory-pediatrics-0.3.4-preview.1.db';

afterEach(async () => {
  await Promise.all(stores.splice(0).map((store) => store.close()));
});

describe('SqliteMedicalStore', () => {
  it('selects only relevant SQLite ids without changing exact, ambiguous, typo or suffix expansion', async () => {
    const store = await SqliteMedicalStore.create();
    stores.push(store);
    const aliases = [
      'Астма',
      'астма',
      'Бронхиальная астма',
      'Клапан эндопротеза',
      'Тест-лекарство',
      'ОАК',
      'на',
      'Термин',
      'Иное',
    ].map((alias, i) => ({
      id: 'row-' + i,
      alias,
      canonicalTerm: i === 7 ? 'Известное имя' : 'Название ' + i,
      category: i === 4 ? 'medication' : 'diagnosis',
      weight: 1,
    }));
    await store.initialize({ ...CORE_SLICE_PACK, aliases });
    expect(await store.aliasesById(['row-7', 'nonexistent'])).toEqual([aliases[7]]);
    await expect(store.selectAliases('Астма')).rejects.toThrow('not ready');
    expect(await store.spellingAliases(['термин'])).toEqual([aliases[7], aliases[4]]);
    const all = await store.listAliases();
    for (const query of [
      'Астма',
      'астмма',
      'бронхиальная астма',
      'эндопротеза',
      'тест лекарство',
      'ОАК',
      'на',
      'имя',
    ]) {
      const { aliases: subset } = await store.selectAliases(query);
      expect(subset.length).toBeLessThan(all.length);
      expect(expandAliases(query, subset)).toEqual(expandAliases(query, all));
    }
    expect((await store.selectAliases('Известное имя')).knownNonDrug).toBe(true);
    expect((await store.selectAliases('тест-лекарство')).knownNonDrug).toBe(false);
  });
  it('streams sorted alias rows and releases the cursor on early exit', async () => {
    const store = await SqliteMedicalStore.create();
    stores.push(store);
    const aliases = Array.from({ length: 1025 }, (_, index) => ({
      id: `alias-${index}`,
      alias: `name-${String(index).padStart(4, '0')}`,
      canonicalTerm: `term-${index}`,
      category: index % 2 === 0 ? 'medication' : null,
      weight: 1,
    }));
    await store.initialize({ ...CORE_SLICE_PACK, aliases: [...aliases].reverse() });
    const first = store.iterateAliases();
    expect(first.next().value).toEqual(aliases[0]);
    first.return(undefined);
    expect([...store.iterateAliases()]).toEqual(aliases);
    expect(await store.listAliases()).toEqual(aliases);
  });

  it('reads a bounded title page in ID order without carrying document metadata', async () => {
    const store = await SqliteMedicalStore.create();
    stores.push(store);
    await store.initialize(CORE_SLICE_PACK);
    const titles = CORE_SLICE_PACK.documents
      .map(({ id, title }) => ({ id, title }))
      .toSorted((left, right) => Number(left.id > right.id) - Number(left.id < right.id));
    expect(await store.listDocumentTitles({ offset: 0, limit: 2 })).toEqual(titles.slice(0, 2));
    expect(await store.listDocumentTitles({ offset: 2, limit: 2 })).toEqual(titles.slice(2, 4));
    expect(await store.listDocumentTitles({ offset: titles.length, limit: 2 })).toEqual([]);
    await expect(store.listDocumentTitles({ offset: 0, limit: 129 })).rejects.toThrow(
      'Invalid document page.',
    );
  });

  it('reads instruction summaries for exact registrations in the same installed index', async () => {
    const store = await SqliteMedicalStore.create();
    stores.push(store);
    const matches = [
      { registrationNumber: 'ЛП-1' },
      { requestedRegistrationNumbers: ['ЛП-1'] },
      { registrationNumbers: ['ЛП-1'] },
    ];
    const documents = CORE_SLICE_PACK.documents.map((document, index) => ({
      ...document,
      sourceType: index < matches.length ? 'official_drug_instruction' : document.sourceType,
      metadata: { ...matches[index], unrelated: 'not part of the reader listing' },
    }));
    await store.initialize({ ...CORE_SLICE_PACK, documents });
    const found = await store.listInstructionDocuments(['ЛП-1']);
    expect(found.map(({ id }) => id).sort()).toEqual(
      documents
        .slice(0, 3)
        .map(({ id }) => id)
        .sort(),
    );
    expect(found.every(({ metadata }) => !('unrelated' in metadata))).toBe(true);
    expect(await store.listInstructionDocuments(['ЛП'])).toEqual([]);
  });

  it('projects identities and ranking fields without unrelated metadata', async () => {
    const store = await SqliteMedicalStore.create();
    stores.push(store);
    const metadata = {
      terminology: {
        version: 1,
        edition: '2026',
        conceptId: 'mesh.M0000001',
        names: ['Синдром Мюнхгаузена'],
        relatedConceptIds: [],
        definitionLanguages: ['en'],
        discovery: true,
        targetDocumentId: 'medical.term.mesh.M0000001',
      },
      declaredAliases: ['название'],
      navigationAliases: ['синоним'],
      catalogFamily: 'clinical',
      ageGroups: ['children'],
      entityType: 'disease',
      conceptId: 'condition.test',
      contentMode: 'module-pointer',
      documentKind: 'приказ',
      interactiveAssessmentId: 'assessment',
      interactiveCalculatorId: 'calculator',
      interactiveRoute: '#/assessments/pediatrics/assessment',
      calculationRequired: true,
      notLegalAdvice: true,
    };
    const seed = {
      ...CORE_SLICE_PACK,
      documents: CORE_SLICE_PACK.documents.map((document) => ({
        ...document,
        metadata: {
          ...metadata,
          targetDocumentId: 'downloaded-target',
          primaryModuleId: 'minimed.terminology.F03',
          moduleIds: ['minimed.terminology.F03'],
          definitionPreviewAnchor: 'discovery#definition',
          terminologyMentionAnchors: { 'discovery#term': 'source#exact-anchor' },
          sourceType: 'rls_mkb_reference',
          mkbCode: 'R05',
          classificationPath: [{ title: 'Непосредственная группа' }, { title: 'Корневой раздел' }],
          publisher: 'Красота и медицина',
          linkedMnnDocumentId: 'esklp.mnn.test',
          canonicalDefinition: { text: 'Определение', sourceDocumentId: document.id },
          clinicalMedicationLinks: [{ mnnDocumentId: 'esklp.mnn.test', sourceAnchor: 'chapter#1' }],
          unrelated: 'x'.repeat(4096),
        },
      })),
    };
    await store.initialize(seed);
    const identities = await store.listDocumentIdentities();
    expect(identities).toHaveLength(seed.documents.length);
    expect(identities).toContainEqual({
      id: seed.documents[0]?.id,
      versionId: seed.documents[0]?.version.id,
    });
    const projected = await store.listSearchDocuments();
    expect(projected).toHaveLength(seed.documents.length);
    expect(projected.every((document) => Object.keys(document).length === 5)).toBe(true);
    for (const document of projected) {
      const original = seed.documents.find((entry) => entry.id === document.id);
      expect(original).toBeDefined();
      expect(document.title).toBe(original?.title);
      expect(document.shortTitle).toBe(original?.shortTitle);
    }
    for (const document of projected) {
      expect(document.metadata).toEqual({
        ...metadata,
        targetDocumentId: 'downloaded-target',
        sourceType: 'rls_mkb_reference',
        // Query-time identity bridges: МКБ codes and the Latin drug name (S3).
        mkbCode: 'R05',
        // Query-time source names and the substance a product record is linked to.
        publisher: 'Красота и медицина',
        linkedMnnDocumentId: 'esklp.mnn.test',
      });
    }
    const lookup = await store.listNavigationDocuments('lookup');
    const details = new Map(
      (await store.listNavigationDetails()).map((row) => [row.id, row.metadata]),
    );
    const navigation = await store.listNavigationDocuments();
    expect(navigation).toHaveLength(seed.documents.length);
    expect(
      lookup.map((row) => {
        const { definitionLink, linkedMedicationIds, ...metadata } = row.metadata;
        expect(definitionLink).toMatchObject({ sourceDocumentId: row.id });
        expect(linkedMedicationIds).toEqual(['esklp.mnn.test']);
        return { ...row, metadata: { ...metadata, ...details.get(row.id) } };
      }),
    ).toEqual(navigation);
    for (const row of lookup) {
      expect(row.metadata).not.toHaveProperty('canonicalDefinition');
      expect(row.metadata).not.toHaveProperty('clinicalMedicationLinks');
      expect(row.metadata['navigationAliases']).toEqual(metadata.navigationAliases);
      expect(row.metadata['classificationParentTitle']).toBe('Непосредственная группа');
    }
    for (const document of navigation) {
      const original = seed.documents.find((entry) => entry.id === document.id);
      expect(document.title).toBe(original?.title);
      expect(document.version.id).toBe(original?.version.id);
      expect(document.version.versionLabel).toBe(original?.version.label);
      expect(document.metadata['declaredAliases']).toEqual(metadata.declaredAliases);
      expect(document.metadata['targetDocumentId']).toBe('downloaded-target');
      expect(document.metadata['terminology']).toEqual(metadata.terminology);
      expect(document.metadata['primaryModuleId']).toBe('minimed.terminology.F03');
      expect(document.metadata['moduleIds']).toEqual(['minimed.terminology.F03']);
      expect(document.metadata['definitionPreviewAnchor']).toBe('discovery#definition');
      expect(document.metadata['terminologyMentionAnchors']).toEqual({
        'discovery#term': 'source#exact-anchor',
      });
      expect(document.metadata['sourceType']).toBe('rls_mkb_reference');
      expect(document.metadata['mkbCode']).toBe('R05');
      expect(document.metadata['classificationParentTitle']).toBe('Непосредственная группа');
      expect(document.metadata).not.toHaveProperty('classificationPath');
      expect(document.metadata['canonicalDefinition']).toEqual(
        original?.metadata.canonicalDefinition,
      );
      expect(document.metadata).not.toHaveProperty('unrelated');
    }
    const fullDocument = (await store.listDocuments())[0];
    expect(fullDocument?.metadata['unrelated']).toHaveLength(4096);
    expect(fullDocument?.metadata['classificationPath']).toHaveLength(2);

    const query = { ftsQuery: '"пневмония"*', terms: ['пневмония'], filters: {}, limit: 8 };
    const matches = await store.rankLexicalMatches(query);
    const condensed = await store.hydrateLexicalMatches(matches, true);
    const full = await store.search(query);
    expect(condensed.length).toBeGreaterThan(0);
    expect(condensed.map(({ chunk, rank }) => [chunk.id, rank])).toEqual(
      full.map(({ chunk, rank }) => [chunk.id, rank]),
    );
    expect(condensed[0]?.document.metadata).toHaveProperty('conceptId', 'condition.test');
    expect(condensed[0]?.document.metadata).not.toHaveProperty('unrelated');
    expect(full[0]?.document.metadata['unrelated']).toHaveLength(4096);
  });

  it('projects medication variants without changing the full document', async () => {
    const store = await SqliteMedicalStore.create();
    stores.push(store);
    const fixture = CORE_SLICE_PACK.documents[0];
    if (!fixture) throw new Error('Missing document fixture.');
    const metadata = {
      contentMode: 'esklp-mnn',
      standardizedInn: 'Ибупрофен',
      provenance: { edition: 'unchanged' },
      smnnNodes: [
        {
          smnnCode: 'smnn.suspension',
          atcConsensus: { code: 'M01AE01', sources: ['registry'] },
          tradeNames: [
            { tradeName: 'Нурофен', registrationNumber: 'РФ-1', registrationDate: '2026' },
          ],
          klpPositions: [
            { klpCode: 'klp.1', strength: '100 мг', unitCount: 20, price: { amount: 42 } },
            { klpCode: 'klp.2', strength: '200 мг', unitCount: '10', diagnostics: true },
          ],
        },
      ],
    };
    await store.initialize({
      ...CORE_SLICE_PACK,
      documents: CORE_SLICE_PACK.documents.map((document) =>
        document.id === fixture.id ? { ...document, metadata } : document,
      ),
    });

    const projected = await store.getDocument(fixture.id, 'medication-catalog');
    expect(projected?.metadata).toMatchObject({
      standardizedInn: 'Ибупрофен',
      smnnNodes: [
        {
          smnnCode: 'smnn.suspension',
          atcConsensus: metadata.smnnNodes[0]?.atcConsensus,
          tradeNames: metadata.smnnNodes[0]?.tradeNames,
          klpPositions: [
            { klpCode: 'klp.1', strength: '100 мг', unitCount: 20 },
            { klpCode: 'klp.2', strength: '200 мг', unitCount: '10' },
          ],
        },
      ],
    });
    expect(projected?.metadata).not.toHaveProperty('provenance');
    expect(projected?.metadata).not.toHaveProperty([
      'smnnNodes',
      '0',
      'klpPositions',
      '0',
      'price',
    ]);
    expect(await store.getDocument(fixture.id)).toMatchObject({ metadata });
  });

  describe('whole-pack listings', () => {
    interface TestDatabase {
      readonly exec: (sql: string) => void;
      readonly selectArrays: (sql: string) => unknown[][];
    }
    const databaseOf = (store: SqliteMedicalStore): TestDatabase =>
      (store as unknown as { readonly database: TestDatabase }).database;

    /** The slice plus `count` copies of its first document, each with one version row. */
    async function storeWithExtraDocuments(count: number): Promise<SqliteMedicalStore> {
      const store = await SqliteMedicalStore.create();
      stores.push(store);
      await store.initialize(CORE_SLICE_PACK);
      const database = databaseOf(store);
      database.exec('PRAGMA foreign_keys = OFF');
      const [first] = CORE_SLICE_PACK.documents;
      const source = `'${first?.id.replaceAll("'", "''")}'`;
      database.exec(`
        WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${String(count)})
        INSERT INTO document_versions(id, document_id, version_label, effective_from, effective_to,
          source_checksum, extracted_at)
        SELECT 'extra.v.' || i, 'extra.' || i, 'v', NULL, NULL, 'sha256:x', '2026-01-01T00:00:00Z'
        FROM n;
        WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${String(count)})
        INSERT INTO documents(id, content_pack_id, title, short_title, source_type, status,
          specialty_json, metadata_json, current_version_id)
        SELECT 'extra.' || i, content_pack_id, 'Extra ' || (${String(count)} - i), NULL, source_type,
          status, specialty_json, metadata_json, 'extra.v.' || i
        FROM n, documents WHERE documents.id = ${source};
      `);
      return store;
    }

    it('lists every document in title order, whatever the batch size', async () => {
      const store = await storeWithExtraDocuments(40);
      const listed = await store.listDocuments();
      expect(listed).toHaveLength(CORE_SLICE_PACK.documents.length + 40);
      const titles = listed.map((document) => document.title);
      expect(titles).toEqual(
        databaseOf(store)
          .selectArrays('SELECT title FROM documents ORDER BY title COLLATE NOCASE, id')
          .map(([title]) => String(title)),
      );
      expect((await store.listNavigationDocuments()).map((document) => document.id)).toEqual(
        listed.map((document) => document.id),
      );
      expect((await store.listSearchDocuments()).map((document) => document.id)).toEqual(
        listed.map((document) => document.id),
      );
    });

    it('lets queued messages run between slices of a long listing', async () => {
      const store = await storeWithExtraDocuments(40);
      let clock = 0;
      vi.spyOn(performance, 'now').mockImplementation(() => {
        clock += 25;
        return clock;
      });
      yieldToEventLoop.mockClear();
      expect(await store.listNavigationDocuments()).toHaveLength(
        CORE_SLICE_PACK.documents.length + 40,
      );
      expect(yieldToEventLoop.mock.calls.length).toBeGreaterThan(5);
    });

    it('yields for a four millisecond budget even on small batches', async () => {
      const store = await storeWithExtraDocuments(12);
      let clock = 0;
      vi.spyOn(performance, 'now').mockImplementation(() => {
        clock += 4;
        return clock;
      });
      yieldToEventLoop.mockClear();
      const documents = await store.listDocuments();
      expect(documents).toHaveLength(CORE_SLICE_PACK.documents.length + 12);
      expect(yieldToEventLoop.mock.calls.length).toBeGreaterThanOrEqual(documents.length);
    });

    it('identifies a document by its current version, not by another version row', async () => {
      const store = await storeWithExtraDocuments(3);
      const database = databaseOf(store);
      const [first] = CORE_SLICE_PACK.documents;
      // A second, older version of the first document: only `current_version_id` tells them apart.
      database.exec(`
        INSERT INTO document_versions(id, document_id, version_label, effective_from, effective_to,
          source_checksum, extracted_at)
        VALUES ('a.older.version', '${first?.id}', 'old', NULL, NULL, 'sha256:y', '2020-01-01T00:00:00Z')
      `);
      const identities = await store.listDocumentIdentities();
      const expected = database
        .selectArrays('SELECT id, current_version_id FROM documents ORDER BY id')
        .map(([id, versionId]) => ({ id: String(id), versionId: String(versionId) }));
      expect(identities).toEqual(expected);
      expect(identities.find((identity) => identity.id === first?.id)?.versionId).toBe(
        first?.version.id,
      );
    });
  });

  it('rejects an empty database that has no schema_version metadata', async () => {
    const store = await SqliteMedicalStore.create();
    stores.push(store);
    await expect(store.initialize()).rejects.toThrow('schema_version is invalid');
  });

  it('loads the compiled content seed and verifies FTS5 integrity', async () => {
    const store = await SqliteMedicalStore.create();
    stores.push(store);
    const health = await store.initialize(CORE_SLICE_PACK);
    const integrity = await store.inspectIntegrity();
    expect(health.documentCount).toBe(CORE_SLICE_PACK.documents.length);
    expect(health.fts5Available).toBe(true);
    expect(health).toMatchObject({
      backend: 'sqlite-wasm',
      persistent: false,
      installation: 'memory',
      sizeBytes: null,
    });
    expect(integrity).toMatchObject({
      integrity: 'ok',
      foreignKeyViolations: 0,
      chunkCount: SLICE_CHUNK_COUNT,
      ftsRowCount: SLICE_CHUNK_COUNT,
    });
  });

  it('answers the same counts from the sampled scan as from the full one, without walking pages', async () => {
    const store = await SqliteMedicalStore.create();
    stores.push(store);
    await store.initialize(CORE_SLICE_PACK);
    const full = await store.inspectIntegrity('full');
    const sampled = await store.inspectIntegrity('sampled');
    expect(full.scan).toBe('full');
    expect(sampled).toMatchObject({
      scan: 'sampled',
      integrity: 'ok',
      foreignKeyViolations: 0,
      chunkCount: full.chunkCount,
      ftsRowCount: full.ftsRowCount,
    });
    expect(Object.keys(full.timingsMs ?? {})).toContain('integrity_check');
    expect(Object.keys(sampled.timingsMs ?? {})).not.toContain('integrity_check');
    expect(Object.keys(sampled.timingsMs ?? {})).not.toContain('foreign_key_check');
  });

  it('counts the sampled FTS rows from the index, so a half-built index still fails', async () => {
    const store = await SqliteMedicalStore.create();
    stores.push(store);
    await store.initialize(CORE_SLICE_PACK);
    const database = (
      store as unknown as { readonly database: { readonly exec: (sql: string) => void } }
    ).database;
    database.exec(
      'DELETE FROM chunks_fts_docsize WHERE id IN (SELECT id FROM chunks_fts_docsize LIMIT 1)',
    );
    const sampled = await store.inspectIntegrity('sampled');
    expect(sampled.chunkCount).toBe(SLICE_CHUNK_COUNT);
    expect(sampled.ftsRowCount).toBe(SLICE_CHUNK_COUNT - 1);
  });

  it('reports an unreadable table from the sampled probes', async () => {
    const store = await SqliteMedicalStore.create();
    stores.push(store);
    await store.initialize(CORE_SLICE_PACK);
    const database = (
      store as unknown as { readonly database: { readonly exec: (sql: string) => void } }
    ).database;
    database.exec('PRAGMA foreign_keys = OFF');
    database.exec('DROP TABLE document_versions');
    const sampled = await store.inspectIntegrity('sampled');
    expect(sampled.integrity).not.toBe('ok');
  });

  it('builds the migration-010 external-content index from chunks for a JSON seed', async () => {
    const store = await SqliteMedicalStore.create();
    stores.push(store);
    await store.initialize(CORE_SLICE_PACK);
    const database = (
      store as unknown as {
        readonly database: {
          readonly exec: (sql: string) => void;
          readonly selectValue: (sql: string) => unknown;
        };
      }
    ).database;
    expect(
      String(database.selectValue("SELECT sql FROM sqlite_master WHERE name = 'chunks_fts'")),
    ).toContain("content = 'chunks_fts_source'");
    // Rank 1 compares the index with its source rows; it throws if rowids drifted.
    database.exec("INSERT INTO chunks_fts(chunks_fts, rank) VALUES ('integrity-check', 1)");
    expect(Number(database.selectValue('SELECT count(*) FROM chunks_fts_docsize'))).toBe(
      SLICE_CHUNK_COUNT,
    );
    const hits = await store.search({
      ftsQuery: 'кашель*',
      terms: ['кашель'],
      filters: {},
      limit: 5,
    });
    expect(hits.length).toBeGreaterThan(0);
    // chunk_id comes from the source view, so every hit must hydrate as a real chunk.
    for (const hit of hits) expect((await store.getChunk(hit.chunk.id))?.id).toBe(hit.chunk.id);
  });

  it('keeps reviewed definition-reference links readable and hides rejected ones', async () => {
    const store = await SqliteMedicalStore.create();
    stores.push(store);
    await store.initialize(CORE_SLICE_PACK);
    type Row = Readonly<Record<string, unknown>>;
    const database = (
      store as unknown as {
        readonly database: {
          readonly exec: (options: {
            readonly sql: string;
            readonly bind?: readonly (string | number)[];
            readonly rowMode?: 'object';
            readonly returnValue?: 'resultRows';
          }) => Row[];
        };
      }
    ).database;
    const read = async (sql: string, bind: readonly (string | number)[] = []) =>
      database.exec({ sql, bind, rowMode: 'object', returnValue: 'resultRows' });
    const [packRow] = await read('SELECT id FROM content_packs');
    const editionId = String(packRow?.['id']);
    const chunks = await read(
      `SELECT c.id, c.section_id, c.document_version_id, v.document_id FROM chunks c
       JOIN document_versions v ON v.id = c.document_version_id ORDER BY c.id LIMIT 2`,
    );
    await read("INSERT INTO app_metadata(key, value) VALUES ('definition_reference', ?)", [
      JSON.stringify({
        contract: 1,
        editionId,
        reviewStatus: 'requires-review',
        publicationState: 'local-dev',
        identityStatus: 'source-local-proposed',
      }),
    ]);
    for (const [index, status] of ['reviewed', 'rejected'].entries()) {
      const chunk = chunks[index];
      const entity = `fixture.${status}`;
      await read('INSERT INTO knowledge_entities VALUES (?, ?, ?, ?, ?, ?)', [
        entity,
        'term',
        status,
        status,
        '{}',
        JSON.stringify({
          definitionReference: 1,
          editionId,
          coverage: 'definition',
          textKind: 'source-excerpt',
          blockCount: 1,
        }),
      ]);
      await read('INSERT INTO knowledge_document_links VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [
        `${entity}.reference.000000`,
        entity,
        String(chunk?.['document_id']),
        String(chunk?.['document_version_id']),
        String(chunk?.['section_id']),
        String(chunk?.['id']),
        'reference:definition',
        1,
        status,
        JSON.stringify({ ordinal: 0, role: 'definition' }),
      ]);
    }
    const reader = await createSqliteDefinitionReference({ read });

    const reviewed = await reader.listBlocks('fixture.reviewed');
    expect(reviewed.blocks.map((block) => block.chunkId)).toEqual([String(chunks[0]?.['id'])]);
    expect(
      (await reader.readBlock('fixture.reviewed', String(chunks[0]?.['id'])))?.text.length,
    ).toBeGreaterThan(0);
    expect((await reader.listBlocks('fixture.rejected')).blocks).toEqual([]);
    expect(await reader.readBlock('fixture.rejected', String(chunks[1]?.['id']))).toBeNull();
  });

  it('opens a precompiled SQLite content pack without replaying the JSON seed', async () => {
    const databaseBytes = await readFile(PRECOMPILED_MODULE);
    const store = await SqliteMedicalStore.createFromBytes(new Uint8Array(databaseBytes));
    stores.push(store);
    const health = await store.initialize();
    const documents = await store.listDocuments();
    expect(health.documentCount).toBe(3);
    expect(health.schemaVersion).toBe(2);
    expect(documents).toHaveLength(3);
    expect(documents.every((document) => document.title.length > 0)).toBe(true);
  });

  it('does not mutate a precompiled pack that predates tool tables', async () => {
    const databaseBytes = await readFile(PRECOMPILED_MODULE);
    const store = await SqliteMedicalStore.createFromBytes(new Uint8Array(databaseBytes));
    stores.push(store);
    const database = (
      store as unknown as { readonly database: { readonly exec: (sql: string) => void } }
    ).database;
    const exec = vi.spyOn(database, 'exec');

    await store.initialize();

    expect(exec.mock.calls.some(([sql]) => sql.includes('CREATE TABLE'))).toBe(false);
    expect(await store.listToolDefinitions()).toEqual([]);
  });

  it('finds a respiratory case through a generated FTS query', async () => {
    const store = await SqliteMedicalStore.create();
    stores.push(store);
    await store.initialize(CORE_SLICE_PACK);
    const results = await store.search({
      ftsQuery: '"пневмония"* OR "лихорадка"*',
      terms: ['пневмония', 'лихорадка'],
      filters: {},
      limit: 10,
    });
    expect(results[0]?.document.id).toBe(CORE_SLICE.pneumonia);
  });

  it('limits lexical FTS candidates before hydrating full search rows', async () => {
    const store = await SqliteMedicalStore.create();
    stores.push(store);
    await store.initialize(CORE_SLICE_PACK);
    const database = (
      store as unknown as { readonly database: { readonly exec: (sql: string) => void } }
    ).database;
    const exec = vi.spyOn(database, 'exec');

    await expect(
      store.search({
        ftsQuery: '"пневмония"*',
        terms: ['пневмония'],
        filters: {},
        limit: 1,
      }),
    ).resolves.toHaveLength(1);

    const sqlCalls = exec.mock.calls.map(([sql]) => sql);
    const candidateIndex = sqlCalls.findIndex((sql) =>
      sql.includes('AS chunk_id, ranked.bm25_rank AS bm25_rank'),
    );
    const hydrationIndex = sqlCalls.findIndex(
      (sql) => sql.includes('c.original_text') && sql.includes('WHERE c.id IN'),
    );
    expect(candidateIndex).toBeGreaterThanOrEqual(0);
    expect(hydrationIndex).toBe(candidateIndex + 1);
    expect(sqlCalls[candidateIndex]).not.toContain('c.original_text');
    // An external-content index (the generated schema) reads the window's chunk columns from the
    // chunks table by rowid, not through the FTS source view (one view row per window row).
    expect(sqlCalls[candidateIndex]).toContain(
      'CROSS JOIN chunks window_source ON window_source.rowid = ranked.fts_rowid',
    );
    expect(sqlCalls[hydrationIndex]).toContain('c.original_text');
  });

  it('keeps at most three chunks per document in the lexical window', async () => {
    const store = await SqliteMedicalStore.create();
    stores.push(store);
    await store.initialize(CORE_SLICE_PACK);
    // A frequent stem matches many chunks of the same long documents; before the cap they could
    // fill the whole window and push every other document out before grouping.
    const hits = await store.search({
      ftsQuery: '"лечен"*',
      terms: ['лечен'],
      filters: {},
      limit: 50,
    });
    const perDocument = new Map<string, number>();
    for (const hit of hits) {
      perDocument.set(hit.document.id, (perDocument.get(hit.document.id) ?? 0) + 1);
    }
    expect(perDocument.size).toBeGreaterThan(1);
    expect(Math.max(...perDocument.values())).toBeLessThanOrEqual(3);

    const clinicalHits = await store.search({
      ftsQuery: '"лечен"*',
      terms: ['лечен'],
      filters: {},
      limit: 50,
      diversifyDocuments: false,
    });
    const clinicalPerDocument = new Map<string, number>();
    for (const hit of clinicalHits) {
      clinicalPerDocument.set(hit.document.id, (clinicalPerDocument.get(hit.document.id) ?? 0) + 1);
    }
    expect(Math.max(...clinicalPerDocument.values())).toBeGreaterThan(3);
    expect(clinicalHits.length).toBeLessThanOrEqual(50);
  });

  it('filters by a large documentIds list without exhausting bound parameters', async () => {
    const store = await SqliteMedicalStore.create();
    stores.push(store);
    await store.initialize(CORE_SLICE_PACK);
    const paddedDocumentIds = [
      ...Array.from({ length: 500 }, (_, index) => `nonexistent-document-${index}`),
      CORE_SLICE.pneumonia,
    ];
    const results = await store.search({
      ftsQuery: '"пневмония"*',
      terms: ['пневмония'],
      filters: { documentIds: paddedDocumentIds },
      limit: 10,
    });
    expect(results.length).toBeGreaterThan(0);
    expect(results.every((hit) => hit.document.id === CORE_SLICE.pneumonia)).toBe(true);

    const excluded = await store.search({
      ftsQuery: '"пневмония"*',
      terms: ['пневмония'],
      filters: { documentIds: [CORE_SLICE.icdAppendicitis] },
      limit: 10,
    });
    expect(excluded).toHaveLength(0);
  });

  it('ranks a document-filtered search exactly like the unfiltered ranking restricted to it', async () => {
    const store = await SqliteMedicalStore.create();
    stores.push(store);
    await store.initialize(CORE_SLICE_PACK);
    const base = {
      ftsQuery: '"пневмония"* OR "лечен"* OR "диагностик"*',
      terms: ['пневмония', 'лечен', 'диагностик'],
      limit: 200,
      diversifyDocuments: false,
    };
    const everything = await store.search({ ...base, filters: {} });
    const wanted = new Set([CORE_SLICE.pneumonia, CORE_SLICE.appendicitis]);
    const expected = everything.filter((hit) => wanted.has(hit.document.id));
    expect(expected.length).toBeGreaterThan(0);

    const filtered = await store.search({ ...base, filters: { documentIds: [...wanted] } });
    expect(filtered.map((hit) => [hit.chunk.id, hit.rank])).toEqual(
      expected.map((hit) => [hit.chunk.id, hit.rank]),
    );

    // The narrower filters ride on the same joins; they only ever remove hits.
    const section = expected[0]?.section.sectionType;
    expect(section).toBeTruthy();
    const sectionFiltered = await store.search({
      ...base,
      filters: { documentIds: [...wanted], sectionTypes: [section ?? 'overview'] },
    });
    expect(sectionFiltered.map((hit) => hit.chunk.id)).toEqual(
      expected.filter((hit) => hit.section.sectionType === section).map((hit) => hit.chunk.id),
    );
  });

  it('answers a document filter that names no document of the pack without a match', async () => {
    const store = await SqliteMedicalStore.create();
    stores.push(store);
    await store.initialize(CORE_SLICE_PACK);
    const hits = await store.search({
      ftsQuery: '"пневмония"*',
      terms: ['пневмония'],
      filters: { documentIds: ['nonexistent-document-1', 'nonexistent-document-2'] },
      limit: 10,
    });
    expect(hits).toEqual([]);
  });

  it('applies specialty metadata filters before lexical and vector limits', async () => {
    const store = await SqliteMedicalStore.create();
    stores.push(store);
    await store.initialize(CORE_SLICE_PACK);

    const lexical = await store.search({
      ftsQuery: '"аппендицит"*',
      terms: ['аппендицит'],
      filters: { specialties: ['surgery'] },
      limit: 1,
    });
    expect(lexical).toHaveLength(1);
    expect(lexical[0]?.document.specialties).toContain('surgery');

    const excludedLexical = await store.search({
      ftsQuery: '"аппендицит"*',
      terms: ['аппендицит'],
      filters: { specialties: ['obstetrics'] },
      limit: 1,
    });
    expect(excludedLexical).toHaveLength(0);

    const query = embedPortableText('боль справа внизу живота и рвота');
    const vector = await store.searchVector({
      profileId: query.profileId,
      vector: query.values,
      norm: query.norm,
      filters: { specialties: ['surgery'] },
      limit: 1,
    });
    expect(vector).toHaveLength(1);
    expect(vector[0]?.document.specialties).toContain('surgery');

    const excludedVector = await store.searchVector({
      profileId: query.profileId,
      vector: query.values,
      norm: query.norm,
      filters: { specialties: ['obstetrics'] },
      limit: 1,
    });
    expect(excludedVector).toHaveLength(0);
  });

  it('rejects deserializing a content pack larger than the wasm heap budget', async () => {
    await expect(
      SqliteMedicalStore.createFromBytes({
        byteLength: SQLITE_WASM_DESERIALIZE_MAX_BYTES + 1,
      } as Uint8Array),
    ).rejects.toThrow(
      `Cannot deserialize SQLite content pack into WASM (${SQLITE_WASM_DESERIALIZE_MAX_BYTES + 1} bytes).`,
    );
  });

  it('loads embedding profiles and performs an exact local vector scan', async () => {
    const store = await SqliteMedicalStore.create();
    stores.push(store);
    await store.initialize(CORE_SLICE_PACK);
    const profiles = await store.listEmbeddingProfiles();
    expect(profiles).toHaveLength(1);
    expect(profiles[0]?.id).toBe(PORTABLE_HASH_PROFILE.id);

    const query = embedPortableText('боль справа внизу живота и рвота');
    const results = await store.searchVector({
      profileId: query.profileId,
      vector: query.values,
      norm: query.norm,
      filters: {},
      limit: 5,
    });
    expect(results[0]?.document.id).toBe(CORE_SLICE.appendicitis);
    expect(results[0]?.score).toBeGreaterThan(0);
  });

  it('scores vectors in memory exactly like the SQL metadata-filter scan', async () => {
    const store = await SqliteMedicalStore.create();
    stores.push(store);
    await store.initialize(CORE_SLICE_PACK);
    const query = embedPortableText('боль справа внизу живота и рвота');
    const request = {
      profileId: query.profileId,
      vector: query.values,
      norm: query.norm,
      filters: {},
      limit: 20,
    };
    // Specialty filters take the SQL scan; the same documents as an id filter stay in memory.
    const documents = (await store.listDocuments()).filter(
      (document) => document.specialties.length > 0,
    );
    const specialties = [...new Set(documents.flatMap((document) => document.specialties))];
    const inMemory = await store.scoreVectors({
      ...request,
      filters: { documentIds: documents.map((document) => document.id) },
    });
    const throughSql = await store.scoreVectors({ ...request, filters: { specialties } });
    expect(inMemory.length).toBe(20);
    expect(throughSql.map((item) => item.chunkId)).toEqual(inMemory.map((item) => item.chunkId));
    const hydrated = await store.hydrateVectorHits(inMemory.slice(0, 5), {});
    expect(hydrated.map((hit) => hit.chunk.id)).toEqual(
      inMemory.slice(0, 5).map((item) => item.chunkId),
    );
  });

  it('applies document and section filters inside the vector candidate scan', async () => {
    const store = await SqliteMedicalStore.create();
    stores.push(store);
    await store.initialize(CORE_SLICE_PACK);
    const query = embedPortableText('боль справа внизу живота и рвота');
    const request = {
      profileId: query.profileId,
      vector: query.values,
      norm: query.norm,
      filters: {},
      limit: 5,
    };

    const scoped = await store.searchVector({
      ...request,
      filters: { documentIds: [CORE_SLICE.appendicitis] },
    });
    expect(scoped.length).toBeGreaterThan(0);
    expect(scoped.every((hit) => hit.document.id === CORE_SLICE.appendicitis)).toBe(true);

    const otherDocument = await store.searchVector({
      ...request,
      filters: { documentIds: [CORE_SLICE.pneumonia] },
    });
    expect(otherDocument.length).toBeGreaterThan(0);
    expect(otherDocument.every((hit) => hit.document.id === CORE_SLICE.pneumonia)).toBe(true);

    const sectionScoped = await store.searchVector({
      ...request,
      filters: { documentIds: [CORE_SLICE.appendicitis], sectionTypes: ['diagnostics'] },
    });
    for (const hit of sectionScoped) {
      expect(hit.section.sectionType).toBe('diagnostics');
    }
  });
});
