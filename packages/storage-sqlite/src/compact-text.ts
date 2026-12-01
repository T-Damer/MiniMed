import type { ChunkRecord } from '@localmed/domain';
import type { Database, SqlValue } from '@sqlite.org/sqlite-wasm';
import { decompress as decompressZstd } from 'fzstd';

import { readBlob, readNullableNumber, readNumber, readString, type SqlRow } from './row-readers';

export interface StoredMediaAsset {
  readonly sha256: string;
  readonly mimeType: string;
  readonly width: number | null;
  readonly height: number | null;
  readonly byteLength: number;
  readonly payload: Uint8Array;
}

export interface StoredDocumentBriefing {
  readonly documentId: string;
  readonly documentVersionId: string;
  readonly sourceSha256: string;
  readonly schemaVersion: number;
  readonly payload: Record<string, unknown>;
}

interface ChunkTextSpanRow {
  readonly chunkId: string;
  readonly blockId: number;
  readonly byteOffset: number;
  readonly byteLength: number;
}

const utf8Decoder = new TextDecoder('utf-8');
/** Small bounded LRU of decompressed document text blocks to keep consecutive chunk reads O(1). */
const MAX_CACHED_BLOCKS = 4;

function queryAll(
  database: Database,
  sql: string,
  bind?: readonly SqlValue[] | SqlValue,
): SqlRow[] {
  const rows: SqlRow[] = [];
  database.exec({
    sql,
    ...(bind === undefined ? {} : { bind }),
    rowMode: 'object',
    resultRows: rows,
  });
  return rows;
}

function tableExists(database: Database, name: string): boolean {
  const count = Number(
    database.selectValue(
      "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?)",
      [name],
    ),
  );
  return count === 1;
}

/**
 * Transparent reader for Migration 012 compact storage (`chunk_text_blocks`, `chunk_text_spans`,
 * `media_assets`, `document_briefings`). On legacy packs where `chunk_text_spans` is absent or
 * empty, every hydration call is a zero-query no-op.
 */
export class CompactTextReader {
  private hasCompactSpansCache: boolean | undefined;
  private hasMediaAssetsCache: boolean | undefined;
  private hasBriefingsCache: boolean | undefined;
  private readonly blockCache = new Map<number, Uint8Array>();

  public constructor(private readonly database: Database) {}

  public get hasCompactText(): boolean {
    if (this.hasCompactSpansCache === undefined) {
      this.hasCompactSpansCache =
        tableExists(this.database, 'chunk_text_spans') &&
        Number(this.database.selectValue('SELECT EXISTS(SELECT 1 FROM chunk_text_spans)')) === 1;
    }
    return this.hasCompactSpansCache;
  }

  /** Clears cached decompressed blocks and schema probes (e.g. after seeding or before close). */
  public reset(): void {
    this.hasCompactSpansCache = undefined;
    this.hasMediaAssetsCache = undefined;
    this.hasBriefingsCache = undefined;
    this.blockCache.clear();
  }

  public hydrateChunk(chunk: ChunkRecord): ChunkRecord {
    if (chunk.originalText.length > 0 || !this.hasCompactText) return chunk;
    return this.hydrateChunks([chunk])[0] ?? chunk;
  }

  public hydrateChunks(chunks: readonly ChunkRecord[]): readonly ChunkRecord[] {
    if (chunks.length === 0 || !this.hasCompactText) return chunks;
    const missingIds: string[] = [];
    for (const chunk of chunks) {
      if (chunk.originalText.length === 0) missingIds.push(chunk.id);
    }
    if (missingIds.length === 0) return chunks;

    const spanRows = queryAll(
      this.database,
      `SELECT chunk_id, block_id, byte_offset, byte_length
       FROM chunk_text_spans
       WHERE chunk_id IN (SELECT value FROM json_each(?))`,
      [JSON.stringify(missingIds)],
    );
    if (spanRows.length === 0) return chunks;

    const spansByChunk = new Map<string, ChunkTextSpanRow>();
    const batchBlocks = new Map<number, Uint8Array>();
    const neededBlockIds = new Set<number>();
    for (const row of spanRows) {
      const span: ChunkTextSpanRow = {
        chunkId: readString(row, 'chunk_id'),
        blockId: readNumber(row, 'block_id'),
        byteOffset: readNumber(row, 'byte_offset'),
        byteLength: readNumber(row, 'byte_length'),
      };
      spansByChunk.set(span.chunkId, span);
      const cached = this.getCachedBlock(span.blockId);
      if (cached) {
        batchBlocks.set(span.blockId, cached);
      } else {
        neededBlockIds.add(span.blockId);
      }
    }

    if (neededBlockIds.size > 0) {
      const blockRows = queryAll(
        this.database,
        `SELECT id, codec, dictionary_id, payload
         FROM chunk_text_blocks
         WHERE id IN (SELECT value FROM json_each(?))`,
        [JSON.stringify([...neededBlockIds])],
      );
      for (const row of blockRows) {
        const blockId = readNumber(row, 'id');
        const codec = readString(row, 'codec');
        const dictionaryId = row['dictionary_id'];
        if (dictionaryId !== null && dictionaryId !== undefined) {
          throw new Error(
            `Compact text block ${blockId} requires an external zstd dictionary (${String(dictionaryId)}), which is not supported by the pure-JS decoder.`,
          );
        }
        const payload = readBlob(row, 'payload');
        const decoded = codec === 'zstd' ? decompressZstd(payload) : payload;
        batchBlocks.set(blockId, decoded);
        this.cacheBlock(blockId, decoded);
      }
    }

    return chunks.map((chunk) => {
      if (chunk.originalText.length > 0) return chunk;
      const span = spansByChunk.get(chunk.id);
      if (!span) return chunk;
      const block = batchBlocks.get(span.blockId);
      if (!block) return chunk;
      const slice = block.subarray(span.byteOffset, span.byteOffset + span.byteLength);
      return {
        ...chunk,
        originalText: utf8Decoder.decode(slice),
      };
    });
  }

  public getMediaAsset(sha256: string): StoredMediaAsset | null {
    if (this.hasMediaAssetsCache === undefined) {
      this.hasMediaAssetsCache = tableExists(this.database, 'media_assets');
    }
    if (!this.hasMediaAssetsCache) return null;
    const row = queryAll(
      this.database,
      `SELECT sha256, mime_type, width, height, byte_length, payload
       FROM media_assets
       WHERE sha256 = ?
       LIMIT 1`,
      [sha256],
    )[0];
    if (!row) return null;
    return {
      sha256: readString(row, 'sha256'),
      mimeType: readString(row, 'mime_type'),
      width: readNullableNumber(row, 'width'),
      height: readNullableNumber(row, 'height'),
      byteLength: readNumber(row, 'byte_length'),
      payload: readBlob(row, 'payload'),
    };
  }

  public getDocumentBriefing(documentId: string): StoredDocumentBriefing | null {
    if (this.hasBriefingsCache === undefined) {
      this.hasBriefingsCache = tableExists(this.database, 'document_briefings');
    }
    if (!this.hasBriefingsCache) return null;
    const row = queryAll(
      this.database,
      `SELECT document_id, document_version_id, source_sha256, schema_version, payload_json
       FROM document_briefings
       WHERE document_id = ?
       LIMIT 1`,
      [documentId],
    )[0];
    if (!row) return null;
    const parsed = JSON.parse(readString(row, 'payload_json')) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new TypeError(`Invalid briefing JSON object for document ${documentId}.`);
    }
    return {
      documentId: readString(row, 'document_id'),
      documentVersionId: readString(row, 'document_version_id'),
      sourceSha256: readString(row, 'source_sha256'),
      schemaVersion: readNumber(row, 'schema_version'),
      payload: parsed as Record<string, unknown>,
    };
  }

  private cacheBlock(blockId: number, bytes: Uint8Array): void {
    this.blockCache.delete(blockId);
    this.blockCache.set(blockId, bytes);
    while (this.blockCache.size > MAX_CACHED_BLOCKS) {
      const oldest = this.blockCache.keys().next().value;
      if (oldest === undefined) break;
      this.blockCache.delete(oldest);
    }
  }

  private getCachedBlock(blockId: number): Uint8Array | undefined {
    const hit = this.blockCache.get(blockId);
    if (!hit) return undefined;
    // Refresh LRU recency.
    this.blockCache.delete(blockId);
    this.blockCache.set(blockId, hit);
    return hit;
  }
}
