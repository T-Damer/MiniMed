import type { ContentPackSeed } from '@localmed/contracts';
import { describe, expect, it, vi } from 'vitest';

import {
  InMemoryMedicalStore,
  type LexicalMatch,
  type MedicalStore,
  MultiMedicalStore,
  type VectorScore,
} from '../src';

function seed(options: {
  readonly packId: string;
  readonly documentId: string;
  readonly term: string;
  readonly fingerprint?: string;
  readonly schemaVersion?: number;
}): ContentPackSeed {
  const versionId = `${options.documentId}@1`;
  const sectionId = `${versionId}/section`;
  const chunkId = `${sectionId}#chunk-1`;
  return {
    manifest: {
      id: options.packId,
      version: '1.0.0',
      schemaVersion: options.schemaVersion ?? 2,
      title: options.packId,
      checksum: `sha256:${options.packId}`,
      builtAt: '2026-07-21T00:00:00Z',
    },
    documents: [
      {
        id: options.documentId,
        title: `Документ ${options.documentId}`,
        shortTitle: null,
        sourceType: 'test',
        status: 'active',
        specialties: ['pediatrics'],
        metadata: { ageGroups: ['children'] },
        version: {
          id: versionId,
          label: '1',
          effectiveFrom: null,
          effectiveTo: null,
          sourceChecksum: `sha256:${options.documentId}`,
          extractedAt: '2026-07-21T00:00:00Z',
        },
        sections: [
          {
            id: sectionId,
            parentSectionId: null,
            title: 'Раздел',
            normalizedTitle: 'раздел',
            sectionType: 'clinical-picture',
            depth: 1,
            orderIndex: 0,
            pageStart: 1,
            pageEnd: 1,
            anchor: sectionId,
            sectionPath: ['Раздел'],
            chunks: [
              {
                id: chunkId,
                orderIndex: 0,
                originalText: `${options.term} полный текст`,
                normalizedText: `${options.term} полный текст`,
                pageStart: 1,
                pageEnd: 1,
                charStart: 0,
                charEnd: 20,
                anchor: chunkId,
                metadata: {},
              },
            ],
          },
        ],
      },
    ],
    aliases: [
      {
        id: `alias.${options.documentId}`,
        canonicalTerm: options.term,
        alias: options.term,
        category: 'test',
        weight: 1,
      },
    ],
    embeddingProfiles: [
      {
        id: 'test-profile',
        dimensions: 2,
        vectorFormat: 'int8',
        normalization: 'l2',
        generator: 'test',
        generatorVersion: '1',
        fingerprint: options.fingerprint ?? 'shared',
        metadata: {},
      },
    ],
    embeddings: [
      {
        profileId: 'test-profile',
        chunkId,
        values: [127, 0],
        norm: 127,
      },
    ],
  };
}

async function store(value: ContentPackSeed): Promise<InMemoryMedicalStore> {
  const result = new InMemoryMedicalStore();
  await result.initialize(value);
  return result;
}

describe('MultiMedicalStore', () => {
  it('checks overlapping ids without reading the full base and preserves mount order and clinical fallback', async () => {
    const base = await store(seed({ packId: 'base', documentId: 'a', term: 'астма' }));
    const other = await store(seed({ packId: 'other', documentId: 'b', term: 'астма' }));
    const rows = await base.listAliases();
    const check = vi.fn(async (ids: readonly string[]) =>
      rows.filter((row) => ids.includes(row.id)),
    );
    Object.assign(base, {
      aliasesById: check,
      lookupAliases: {
        spellingAliases: async () => rows,
        selectAliases: async () => ({ aliases: rows, knownNonDrug: false }),
      },
    });
    const full = vi.spyOn(base, 'listAliases');
    const combined = new MultiMedicalStore([
      { moduleId: 'core', store: base, required: true },
      { moduleId: 'other', store: other, searchWeight: 1.12 },
    ]);
    await combined.initialize();
    expect(check).toHaveBeenCalledWith(['alias.b']);
    const selection = await combined.lookupAliases?.selectAliases('астма');
    expect(full).not.toHaveBeenCalled();
    expect(selection?.aliases).toEqual(await combined.listAliases());
    expect(full).toHaveBeenCalledOnce();
    const conflictingSeed = seed({ packId: 'conflicting', documentId: 'c', term: 'иное' });
    const conflict = await store({
      ...conflictingSeed,
      aliases: conflictingSeed.aliases.map((row) => ({ ...row, id: 'alias.a' })),
    });
    await expect(combined.addMount({ moduleId: 'conflict', store: conflict })).rejects.toThrow(
      'Conflicting alias ID',
    );
    expect(await combined.lookupAliases?.selectAliases('астма')).toEqual(selection);
    await combined.setEnabled('other', false);
    expect((await combined.lookupAliases?.selectAliases('астма'))?.aliases).toEqual(rows);
  });
  it('prunes only excluded index revisions and keeps scoped and fallback searches intact', async () => {
    const known = await store(seed({ packId: 'known', documentId: 'known.doc', term: 'одышка' }));
    const updated = await store(
      seed({ packId: 'updated', documentId: 'updated.doc', term: 'кашель' }),
    );
    const unindexed = await store(
      seed({ packId: 'unindexed', documentId: 'unindexed.doc', term: 'кашель' }),
    );
    const knownSearch = vi.spyOn(known, 'search');
    const checksum = `sha256:${'a'.repeat(64)}`;
    const router = vi.fn(async () => new Set([checksum]));
    const combined = new MultiMedicalStore(
      [
        { moduleId: 'known', store: known, indexSha256: checksum },
        { moduleId: 'updated', store: updated, indexSha256: `sha256:${'b'.repeat(64)}` },
        { moduleId: 'unindexed', store: unindexed },
      ],
      router,
    );
    await combined.initialize();
    const request = { ftsQuery: '"кашель"', terms: ['кашель'], filters: {}, limit: 5 };
    const routed = await combined.search(request);
    expect(routed.map((hit) => hit.document.id)).toEqual(['unindexed.doc', 'updated.doc']);
    expect(router).toHaveBeenCalledWith(request.ftsQuery);
    expect(knownSearch).not.toHaveBeenCalled();

    await combined.search({ ...request, filters: { documentIds: ['known.doc'] } });
    expect(knownSearch).toHaveBeenCalledOnce();
    expect(router).toHaveBeenCalledOnce();

    const scoped = await combined.search({
      ...request,
      filters: { documentIds: ['known.doc', 'updated.doc'] },
    });
    expect(scoped.map((hit) => hit.document.id)).toEqual(['updated.doc']);
    expect(knownSearch).toHaveBeenCalledOnce();

    router.mockResolvedValueOnce(new Set());
    expect(await combined.search(request)).toEqual(routed);
    expect(knownSearch).toHaveBeenCalledTimes(2);
  });

  it('reuses validated aliases and refreshes them when the active modules change', async () => {
    const core = await store(seed({ packId: 'core', documentId: 'core.topic', term: 'кашель' }));
    const extra = await store(
      seed({ packId: 'extra', documentId: 'extra.topic', term: 'лихорадка' }),
    );
    const readCore = vi.spyOn(core, 'listAliases');
    const combined = new MultiMedicalStore([
      { moduleId: 'core', store: core, required: true },
      { moduleId: 'extra', store: extra },
    ]);
    await combined.initialize();
    const expected = [...(await core.listAliases()), ...(await extra.listAliases())];
    readCore.mockClear();
    expect(await combined.listAliases()).toHaveLength(expected.length);
    expect(readCore).not.toHaveBeenCalled();
    await combined.setEnabled('extra', false);
    expect(await combined.listAliases()).toEqual(await core.listAliases());
    await combined.setEnabled('extra', true);
    expect(await combined.listAliases()).toHaveLength(expected.length);
    await combined.removeMount('extra');
    expect(await combined.listAliases()).toEqual(await core.listAliases());
  });

  it('validates native identities without loading full document metadata', async () => {
    const native = await store(
      seed({ packId: 'native', documentId: 'native.topic', term: 'кашель' }),
    );
    const companion = await store(
      seed({ packId: 'other', documentId: 'other.topic', term: 'кашель' }),
    );
    const identities = vi.fn(async () => [{ id: 'native.topic', versionId: 'native.topic@1' }]);
    Object.assign(native, { listDocumentIdentities: identities });
    const documents = vi
      .spyOn(native, 'listDocuments')
      .mockRejectedValue(new Error('Full catalog read'));
    const multi = new MultiMedicalStore([
      { moduleId: 'native', store: native, required: true },
      { moduleId: 'other', store: companion },
    ]);
    expect((await multi.initialize()).documentCount).toBe(2);
    expect(documents).not.toHaveBeenCalled();
    identities.mockResolvedValue([{ id: 'other.topic', versionId: 'native.topic@1' }]);
    await expect(multi.initialize()).rejects.toThrow('Duplicate active document ID');
    identities.mockResolvedValue([{ id: 'native.topic', versionId: 'other.topic@1' }]);
    await expect(multi.initialize()).rejects.toThrow('Duplicate active document-version ID');
  });

  it('combines enabled stores and routes exact records', async () => {
    const core = await store(seed({ packId: 'core', documentId: 'core.topic', term: 'лихорадка' }));
    const clinical = await store(
      seed({ packId: 'clinical', documentId: 'clinical.fever', term: 'лихорадка' }),
    );
    const multi = new MultiMedicalStore([
      { moduleId: 'core', store: core, required: true, searchWeight: 0.8 },
      { moduleId: 'clinical', store: clinical, searchWeight: 1.2 },
    ]);

    const health = await multi.initialize();
    const hits = await multi.search({
      ftsQuery: 'лихорадка',
      terms: ['лихорадка'],
      filters: {},
      limit: 10,
    });

    expect(health.backend).toBe('multi-store');
    expect(health.contentPackIds).toEqual(['clinical', 'core']);
    expect(health.documentCount).toBe(2);
    expect((await multi.getDocument('clinical.fever'))?.contentPackId).toBe('clinical');
    expect(hits.map((hit) => hit.document.id)).toEqual(['clinical.fever', 'core.topic']);
  });

  it("reads a document's sections and chunks from the mount that holds it", async () => {
    const core = await store(seed({ packId: 'core', documentId: 'core.topic', term: 'лихорадка' }));
    const clinical = await store(
      seed({ packId: 'clinical', documentId: 'clinical.fever', term: 'лихорадка' }),
    );
    const multi = new MultiMedicalStore([
      { moduleId: 'core', store: core, required: true },
      { moduleId: 'clinical', store: clinical },
    ]);
    await multi.initialize();

    const unrelatedDocument = vi.spyOn(core, 'getDocument');
    const unrelatedSections = vi.spyOn(core, 'getSectionsByDocument');
    const unrelatedChunks = vi.spyOn(core, 'getChunksByDocument');
    const unrelatedSection = vi.spyOn(core, 'getSection');
    const unrelatedSectionChunks = vi.spyOn(core, 'getChunksBySection');
    const unrelatedChunk = vi.spyOn(core, 'getChunk');
    const unrelatedWindow = vi.spyOn(core, 'getChunkWindow');
    expect((await multi.getDocument('clinical.fever'))?.contentPackId).toBe('clinical');
    await multi.getDocument('core.topic');
    unrelatedDocument.mockClear();
    const sections = await multi.getSectionsByDocument('clinical.fever');
    const chunks = await multi.getChunksByDocument('clinical.fever');

    expect(sections.map((section) => section.id)).toEqual(['clinical.fever@1/section']);
    expect(chunks.map((chunk) => chunk.sectionId)).toEqual(['clinical.fever@1/section']);
    const [section] = sections;
    const [chunk] = chunks;
    if (!section || !chunk) throw new Error('Expected a section with text.');
    const documentId = 'clinical.fever';
    expect(await multi.getSection(section.id, documentId)).toEqual(section);
    expect(await multi.getChunksBySection(section.id, documentId)).toEqual(chunks);
    expect(await multi.getChunk(chunk.id, documentId)).toEqual(chunk);
    expect(await multi.getChunkWindow(chunk.id, 1, documentId)).toEqual(chunks);
    expect(unrelatedSection).not.toHaveBeenCalled();
    expect(unrelatedSectionChunks).not.toHaveBeenCalled();
    expect(unrelatedChunk).not.toHaveBeenCalled();
    expect(unrelatedWindow).not.toHaveBeenCalled();
    expect(unrelatedSections).not.toHaveBeenCalled();
    expect(unrelatedChunks).not.toHaveBeenCalled();
    expect((await multi.getDocument('clinical.fever'))?.contentPackId).toBe('clinical');
    expect(await multi.getDocument('missing.document')).toBeNull();
    expect(unrelatedDocument).not.toHaveBeenCalled();
    expect(await multi.getSectionsByDocument('missing.document')).toEqual([]);
    await multi.setEnabled('clinical', false);
    expect(await multi.getChunk(chunk.id, documentId)).toBeNull();
    expect(await multi.getChunksByDocument('clinical.fever')).toEqual([]);
    expect(await multi.getDocument('clinical.fever')).toBeNull();
    await multi.setEnabled('clinical', true);
    expect(await multi.getChunksByDocument('clinical.fever')).toEqual(chunks);
    await multi.removeMount('clinical');
    expect(await multi.getDocument('clinical.fever')).toBeNull();
  });

  it('removes disabled optional modules from search without closing them', async () => {
    const core = await store(seed({ packId: 'core', documentId: 'core.topic', term: 'кашель' }));
    const clinical = await store(
      seed({ packId: 'clinical', documentId: 'clinical.cough', term: 'кашель' }),
    );
    const multi = new MultiMedicalStore([
      { moduleId: 'core', store: core, required: true },
      { moduleId: 'clinical', store: clinical },
    ]);
    await multi.initialize();

    await multi.setEnabled('clinical', false);
    const hits = await multi.search({
      ftsQuery: 'кашель',
      terms: ['кашель'],
      filters: {},
      limit: 10,
    });

    expect(hits.map((hit) => hit.document.id)).toEqual(['core.topic']);
    expect((await multi.getHealth()).documentCount).toBe(1);
    await expect(multi.setEnabled('core', false)).rejects.toThrow('cannot be disabled');
  });

  it('rejects duplicate global document IDs', async () => {
    const first = await store(seed({ packId: 'one', documentId: 'duplicate', term: 'один' }));
    const second = await store(seed({ packId: 'two', documentId: 'duplicate', term: 'два' }));
    const multi = new MultiMedicalStore([
      { moduleId: 'one', store: first, required: true },
      { moduleId: 'two', store: second },
    ]);

    await expect(multi.initialize()).rejects.toThrow('Duplicate active document ID');
  });

  it('stops at a proven reciprocal-rank cutoff and keeps heavier cold packs eligible', async () => {
    const mounts = await Promise.all(
      Array.from({ length: 40 }, async (_, i) => {
        const id = 'pack-' + String(i).padStart(2, '0');
        const base = await store(seed({ packId: id, documentId: id, term: 'кашель' }));
        const search = vi.spyOn(base, 'search');
        return {
          moduleId: id,
          store: Object.assign(base, { isWarm: () => i < 20 }),
          search,
          required: i === 0,
        };
      }),
    );
    const request = {
      ftsQuery: 'кашель',
      terms: ['кашель'],
      filters: {},
      limit: 3,
      compactDocumentMetadata: true,
    };
    const multi = new MultiMedicalStore(mounts);
    await multi.initialize();
    expect((await multi.search(request)).map((hit) => hit.document.id)).toEqual([
      'pack-00',
      'pack-01',
      'pack-02',
    ]);
    expect(mounts.at(-1)?.search).not.toHaveBeenCalled();
    const weighted = new MultiMedicalStore(
      mounts.map((mount, i) => ({ ...mount, searchWeight: i === 39 ? 2 : 1 })),
    );
    await weighted.initialize();
    expect((await weighted.search(request))[0]?.document.id).toBe('pack-39');
  });

  it('hydrates only selected lexical hits and scopes rank requests to their owning pack', async () => {
    const core = await store(seed({ packId: 'core', documentId: 'core.topic', term: 'кашель' }));
    const clinical = await store(
      seed({ packId: 'clinical', documentId: 'clinical.cough', term: 'кашель' }),
    );
    const request = { ftsQuery: 'кашель', terms: ['кашель'], filters: {}, limit: 1 };
    const mountStore = async (base: InMemoryMedicalStore) => {
      const hits = await base.search(request);
      const rankLexicalMatches = vi.fn(async () =>
        hits.map(({ chunk, rank }) => ({ chunkId: chunk.id, rank })),
      );
      const hydrateLexicalMatches = vi.fn(async (matches: readonly LexicalMatch[]) =>
        matches.flatMap(({ chunkId, rank }) => {
          const hit = hits.find(({ chunk }) => chunk.id === chunkId);
          return hit ? [{ ...hit, rank }] : [];
        }),
      );
      return Object.assign(base, { rankLexicalMatches, hydrateLexicalMatches });
    };
    const coreStore = await mountStore(core);
    const clinicalStore = await mountStore(clinical);
    const multi = new MultiMedicalStore([
      { moduleId: 'core', store: coreStore, required: true },
      { moduleId: 'clinical', store: clinicalStore, searchWeight: 2 },
    ]);
    await multi.initialize();

    const normal = await multi.search(request);
    const compact = await multi.search({ ...request, compactDocumentMetadata: true });
    expect(compact).toEqual(normal);
    expect(compact[0]?.document.id).toBe('clinical.cough');
    expect(coreStore.hydrateLexicalMatches).not.toHaveBeenCalled();
    expect(clinicalStore.hydrateLexicalMatches).toHaveBeenCalledTimes(1);

    const scoped = {
      ...request,
      compactDocumentMetadata: true,
      filters: { documentIds: ['core.topic', 'missing'] },
    };
    expect((await multi.search(scoped))[0]?.document.id).toBe('core.topic');
    expect(coreStore.rankLexicalMatches).toHaveBeenLastCalledWith({
      ...scoped,
      filters: { documentIds: ['core.topic'] },
    });
    expect(clinicalStore.rankLexicalMatches).toHaveBeenCalledTimes(1);

    // Identity completion requests full metadata and must skip unrelated packs too.
    const unrelated = vi.spyOn(clinicalStore, 'search');
    expect(
      (await multi.search({ ...scoped, compactDocumentMetadata: false }))[0]?.document.id,
    ).toBe('core.topic');
    expect(await multi.search({ ...request, filters: { documentIds: ['missing'] } })).toEqual([]);
    expect(unrelated).not.toHaveBeenCalled();
  });

  it('hydrates only the global vector window across packs', async () => {
    const hydrated: string[][] = [];
    const twoPhase = async (packId: string, documentId: string, score: number) => {
      const base = await store(seed({ packId, documentId, term: 'кашель' }));
      const chunkId = `${documentId}@1/section#chunk-1`;
      return Object.assign(base, {
        scoreVectors: async (): Promise<readonly VectorScore[]> => [{ chunkId, score }],
        hydrateVectorHits: async (scores: readonly VectorScore[]) => {
          hydrated.push(scores.map((item) => item.chunkId));
          const hits = await base.searchVector({
            profileId: 'test-profile',
            vector: [127, 0],
            norm: 127,
            filters: {},
            limit: 10,
          });
          return hits.map((hit) => ({ ...hit, score: scores[0]?.score ?? 0 }));
        },
      }) satisfies MedicalStore;
    };
    const multi = new MultiMedicalStore([
      { moduleId: 'a', store: await twoPhase('a', 'a.doc', 0.9), required: true, searchWeight: 1 },
      { moduleId: 'b', store: await twoPhase('b', 'b.doc', 0.5), searchWeight: 1 },
    ]);
    await multi.initialize();

    const hits = await multi.searchVector({
      profileId: 'test-profile',
      vector: [127, 0],
      norm: 127,
      filters: {},
      limit: 1,
    });

    expect(hits.map((hit) => [hit.document.id, hit.score])).toEqual([['a.doc', 0.9]]);
    // The window (≥100) holds both, so both packs hydrate exactly their chosen chunk.
    expect(hydrated.flat().toSorted()).toEqual([
      'a.doc@1/section#chunk-1',
      'b.doc@1/section#chunk-1',
    ]);
  });

  it('rejects incompatible schema versions', async () => {
    const first = await store(seed({ packId: 'one', documentId: 'one', term: 'один' }));
    const second = await store(
      seed({ packId: 'two', documentId: 'two', term: 'два', schemaVersion: 3 }),
    );
    const multi = new MultiMedicalStore([
      { moduleId: 'one', store: first, required: true },
      { moduleId: 'two', store: second },
    ]);

    await expect(multi.initialize()).rejects.toThrow('Incompatible module schema versions');
  });

  it('rejects the same embedding profile ID with another fingerprint', async () => {
    const first = await store(
      seed({ packId: 'one', documentId: 'one', term: 'один', fingerprint: 'one' }),
    );
    const second = await store(
      seed({ packId: 'two', documentId: 'two', term: 'два', fingerprint: 'two' }),
    );
    const multi = new MultiMedicalStore([
      { moduleId: 'one', store: first, required: true },
      { moduleId: 'two', store: second },
    ]);

    await expect(multi.initialize()).rejects.toThrow('Incompatible embedding profile');
  });
});
