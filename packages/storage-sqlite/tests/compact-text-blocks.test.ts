import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { SqliteMedicalStore } from '../src/sqlite-medical-store';

function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function zstdCompress(bytes: Uint8Array): Uint8Array {
  return new Uint8Array(execFileSync('zstd', ['-12', '-q', '--no-check', '-c'], { input: bytes }));
}

describe('Migration 012 compact zstd text blocks, media assets, and briefings', () => {
  it('transparently decompresses zstd chunk blocks and serves media/briefings', async () => {
    const store = await SqliteMedicalStore.create();
    const textA =
      'Пневмония — острое инфекционное заболевание лёгких с альвеолярной экссудацией. Назначают амоксициллин 500 мг 3 раза в сутки.';
    const textB =
      'При тяжёлом течении показана парентеральная терапия цефтриаксоном и контроль SpO2. См. схему: ![Алгоритм](minimed-media://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa)';

    await store.initialize({
      manifest: {
        id: 'pack.compact.test',
        version: '0.12.0',
        schemaVersion: 2,
        title: 'Compact Test Pack',
        checksum: `sha256:${'1'.repeat(64)}`,
        builtAt: '2026-12-01T00:00:00Z',
      },
      documents: [
        {
          id: 'doc.pneumonia',
          title: 'Внебольничная пневмония',
          shortTitle: 'Пневмония',
          sourceType: 'clinical-recommendation',
          status: 'active',
          specialties: ['therapy'],
          metadata: {},
          version: {
            id: 'doc.pneumonia@v1',
            label: '2026',
            effectiveFrom: '2026-01-01',
            effectiveTo: null,
            sourceChecksum: `sha256:${'b'.repeat(64)}`,
            extractedAt: '2026-12-01T00:00:00Z',
          },
          sections: [
            {
              id: 'sec.1',
              parentSectionId: null,
              title: '1. Лечение',
              normalizedTitle: 'лечение',
              sectionType: 'treatment',
              depth: 1,
              orderIndex: 0,
              pageStart: 1,
              pageEnd: 2,
              anchor: 'sec-1',
              sectionPath: ['1. Лечение'],
              chunks: [
                {
                  id: 'chk.1',
                  orderIndex: 0,
                  originalText: textA,
                  normalizedText: textA.toLowerCase(),
                  pageStart: 1,
                  pageEnd: 1,
                  charStart: 0,
                  charEnd: textA.length,
                  anchor: 'chk-1',
                  metadata: {},
                },
                {
                  id: 'chk.2',
                  orderIndex: 1,
                  originalText: textB,
                  normalizedText: textB.toLowerCase(),
                  pageStart: 2,
                  pageEnd: 2,
                  charStart: 0,
                  charEnd: textB.length,
                  anchor: 'chk-2',
                  metadata: {},
                },
              ],
            },
          ],
        },
      ],
      aliases: [],
    });

    // Pack the two chunks into a single zstd block, empty inline original_text, and add media + briefing.
    const bytesA = new TextEncoder().encode(textA);
    const bytesB = new TextEncoder().encode(textB);
    const combined = new Uint8Array(bytesA.byteLength + bytesB.byteLength);
    combined.set(bytesA, 0);
    combined.set(bytesB, bytesA.byteLength);
    const compressed = zstdCompress(combined);

    const db = (
      store as unknown as {
        database: { exec: (input: string | { sql: string; bind?: unknown[] }) => void };
      }
    ).database;
    db.exec({
      sql: `INSERT INTO chunk_text_blocks(id, document_version_id, dictionary_id, codec, uncompressed_bytes, sha256, payload)
       VALUES (?, ?, NULL, 'zstd', ?, ?, ?)`,
      bind: [1, 'doc.pneumonia@v1', combined.byteLength, sha256Hex(combined), compressed],
    });
    db.exec({
      sql: `INSERT INTO chunk_text_spans(chunk_id, block_id, byte_offset, byte_length, text_sha256)
       VALUES (?, 1, 0, ?, ?), (?, 1, ?, ?, ?)`,
      bind: [
        'chk.1',
        bytesA.byteLength,
        sha256Hex(bytesA),
        'chk.2',
        bytesA.byteLength,
        bytesB.byteLength,
        sha256Hex(bytesB),
      ],
    });
    db.exec("UPDATE chunks SET original_text = '', normalized_text = ''");

    const mediaPayload = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x10, 0x00, 0x00, 0x00]);
    const mediaSha = 'a'.repeat(64);
    db.exec({
      sql: `INSERT INTO media_assets(sha256, mime_type, width, height, byte_length, payload)
       VALUES (?, 'image/webp', 640, 480, ?, ?)`,
      bind: [mediaSha, mediaPayload.byteLength, mediaPayload],
    });
    db.exec({
      sql: `INSERT INTO document_briefings(document_id, document_version_id, source_sha256, schema_version, payload_json)
       VALUES ('doc.pneumonia', 'doc.pneumonia@v1', ?, 1, ?)`,
      bind: ['b'.repeat(64), JSON.stringify({ definition: 'Острая инфекция лёгких.' })],
    });

    // Verify transparent decompression across every reader path + FTS search!
    const single = await store.getChunk('chk.1');
    expect(single?.originalText).toBe(textA);

    const byDoc = await store.getChunksByDocument('doc.pneumonia');
    expect(byDoc.map((chunk) => chunk.originalText)).toEqual([textA, textB]);

    const bySec = await store.getChunksBySection('sec.1');
    expect(bySec.map((chunk) => chunk.originalText)).toEqual([textA, textB]);

    const hits = await store.search({
      ftsQuery: 'амоксициллин',
      filters: {},
      limit: 5,
    });
    expect(hits).toHaveLength(1);
    expect(hits[0]?.chunk.originalText).toBe(textA);

    const media = await store.getMediaAsset(mediaSha);
    expect(media?.mimeType).toBe('image/webp');
    expect(media?.width).toBe(640);
    expect(Array.from(media?.payload ?? [])).toEqual(Array.from(mediaPayload));

    const briefing = await store.getDocumentBriefing('doc.pneumonia');
    expect(briefing?.sourceSha256).toBe('b'.repeat(64));
    expect(briefing?.payload).toEqual({ definition: 'Острая инфекция лёгких.' });

    await store.close();
  });

  it('hydrates search hits spanning more blocks than the LRU cache capacity', async () => {
    const store = await SqliteMedicalStore.create();
    const docs = Array.from({ length: 6 }, (_, index) => {
      const num = index + 1;
      const text = `Документ ${num}: антикоагулянтная терапия апиксабаном при фибрилляции предсердий.`;
      return {
        id: `doc.${num}`,
        title: `Рекомендация ${num}`,
        shortTitle: `КР ${num}`,
        sourceType: 'clinical-recommendation',
        status: 'active',
        specialties: ['cardiology'],
        metadata: {},
        version: {
          id: `doc.${num}@v1`,
          label: '2026',
          effectiveFrom: '2026-01-01',
          effectiveTo: null,
          sourceChecksum: `sha256:${String(num).repeat(64)}`,
          extractedAt: '2026-12-01T00:00:00Z',
        },
        sections: [
          {
            id: `sec.${num}`,
            parentSectionId: null,
            title: '3. Лечение',
            normalizedTitle: 'лечение',
            sectionType: 'treatment',
            depth: 1,
            orderIndex: 0,
            pageStart: 1,
            pageEnd: 1,
            anchor: `sec-${num}`,
            sectionPath: ['3. Лечение'],
            chunks: [
              {
                id: `chk.${num}`,
                orderIndex: 0,
                originalText: text,
                normalizedText: text.toLowerCase(),
                pageStart: 1,
                pageEnd: 1,
                charStart: 0,
                charEnd: text.length,
                anchor: `chk-${num}`,
                metadata: {},
              },
            ],
          },
        ],
      };
    });

    await store.initialize({
      manifest: {
        id: 'pack.compact.multiblock',
        version: '0.12.0',
        schemaVersion: 2,
        title: 'Multi-block Compact Test Pack',
        checksum: `sha256:${'2'.repeat(64)}`,
        builtAt: '2026-12-01T00:00:00Z',
      },
      documents: docs,
      aliases: [],
    });

    const db = (
      store as unknown as {
        database: { exec: (input: string | { sql: string; bind?: unknown[] }) => void };
      }
    ).database;
    for (const [index, doc] of docs.entries()) {
      const blockId = index + 1;
      const chunk = doc.sections[0]?.chunks[0];
      if (!chunk) throw new Error('Expected test chunk.');
      const raw = new TextEncoder().encode(chunk.originalText);
      const compressed = zstdCompress(raw);
      db.exec({
        sql: `INSERT INTO chunk_text_blocks(id, document_version_id, dictionary_id, codec, uncompressed_bytes, sha256, payload)
         VALUES (?, ?, NULL, 'zstd', ?, ?, ?)`,
        bind: [blockId, doc.version.id, raw.byteLength, sha256Hex(raw), compressed],
      });
      db.exec({
        sql: `INSERT INTO chunk_text_spans(chunk_id, block_id, byte_offset, byte_length, text_sha256)
         VALUES (?, ?, 0, ?, ?)`,
        bind: [chunk.id, blockId, raw.byteLength, sha256Hex(raw)],
      });
    }
    db.exec("UPDATE chunks SET original_text = '', normalized_text = ''");

    const hits = await store.search({
      ftsQuery: 'апиксабаном',
      filters: {},
      limit: 10,
    });
    expect(hits).toHaveLength(6);
    for (const hit of hits) {
      expect(hit.chunk.originalText).toContain('апиксабаном');
    }

    await store.close();
  });
});
