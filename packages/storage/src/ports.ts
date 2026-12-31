import type {
  ContentPackSeed,
  CoreIdentityHit,
  DefinitionReferenceReply,
  DefinitionReferenceRequest,
  EmbeddingProfile,
  SearchFilters,
} from '@localmed/contracts';
import type { AliasRecord, ChunkRecord, DocumentRecord, SectionRecord } from '@localmed/domain';

export type StorageBackend = 'in-memory' | 'sqlite-wasm' | 'sqlite-native' | 'multi-store';
export type StorageInstallation = 'memory' | 'copied' | 'reused' | 'mixed';

export interface StorageHealth {
  readonly schemaVersion: number;
  readonly sqliteVersion: string;
  readonly fts5Available: boolean;
  readonly contentPackIds: readonly string[];
  readonly documentCount: number;
  readonly backend: StorageBackend;
  readonly persistent: boolean;
  readonly installation: StorageInstallation;
  readonly sizeBytes: number | null;
}

export interface LexicalSearchRequest {
  readonly ftsQuery: string;
  readonly terms: readonly string[];
  readonly filters: SearchFilters;
  readonly limit: number;
  /** Defaults to true for lookup; clinical branches retain their bounded context candidates. */
  readonly diversifyDocuments?: boolean;
  /** The caller only needs metadata used for search ranking and presentation. */
  readonly compactDocumentMetadata?: boolean;
}

export interface LexicalHit {
  readonly chunk: ChunkRecord;
  readonly section: SectionRecord;
  readonly document: DocumentRecord;
  readonly rank: number;
}

export interface LexicalMatch {
  readonly chunkId: string;
  readonly rank: number;
}

export interface VectorSearchRequest {
  readonly profileId: string;
  readonly vector: readonly number[];
  readonly norm: number;
  readonly filters: SearchFilters;
  readonly limit: number;
}

/** Phase one of a two-phase vector search: a chunk's cosine score, before any hydration. */
export interface VectorScore {
  readonly chunkId: string;
  readonly score: number;
}

export interface VectorHit {
  readonly chunk: ChunkRecord;
  readonly section: SectionRecord;
  readonly document: DocumentRecord;
  readonly score: number;
}

export type SearchDocumentDescriptor = Pick<
  DocumentRecord,
  'id' | 'title' | 'shortTitle' | 'sourceType' | 'metadata'
>;

export interface DocumentIdentity {
  readonly id: string;
  readonly versionId: string;
}

export interface DocumentTitlePageRequest {
  readonly offset: number;
  readonly limit: number;
  readonly titlePrefix?: string;
}

export type DocumentTitleRow = Pick<DocumentRecord, 'id' | 'title'>;

/** The global drug spelling vocabulary is stable. Expansion needs only the current query's rows. */
export interface LookupAliasSelection {
  readonly aliases: readonly AliasRecord[];
  readonly knownNonDrug: boolean;
}

export interface LookupAliasSource {
  spellingAliases(reserved: readonly string[]): Promise<readonly AliasRecord[]>;
  selectAliases(query: string): Promise<LookupAliasSelection>;
}

export interface MedicalStore {
  /** A SQLite pack has unique alias ids. Test only possible overlaps with other packs. */
  aliasesById?(ids: readonly string[]): Promise<readonly AliasRecord[]>;
  readonly lookupAliases?: LookupAliasSource | undefined;
  listDocumentTitles?(request: DocumentTitlePageRequest): Promise<readonly DocumentTitleRow[]>;
  lookupCoreIdentities?(query: string): Promise<readonly CoreIdentityHit[]>;
  /** Every distinct exact source name of `core_identities`: words a misspelt query is corrected to. */
  listCoreIdentityNames?(): Promise<readonly string[]>;
  reference?(request: DefinitionReferenceRequest): Promise<DefinitionReferenceReply>;
  initialize(seed?: ContentPackSeed): Promise<StorageHealth>;
  getHealth(): Promise<StorageHealth>;
  listDocuments(): Promise<readonly DocumentRecord[]>;
  /** Lookup lists retain titles, routing and ranking fields, but may omit reader previews and evidence. */
  listNavigationDocuments?(projection?: 'lookup'): Promise<readonly DocumentRecord[]>;
  listInstructionDocuments?(registrations: readonly string[]): Promise<readonly DocumentRecord[]>;
  /** Optional narrow projection for cross-pack validation without loading document metadata. */
  listDocumentIdentities?(): Promise<readonly DocumentIdentity[]>;
  /** Compact ranking, audience and content-kind metadata; never a full document record. */
  listSearchDocuments?(): Promise<readonly SearchDocumentDescriptor[]>;
  getDocument(id: string, projection?: 'medication-catalog'): Promise<DocumentRecord | null>;
  getDocumentByVersionId(versionId: string): Promise<DocumentRecord | null>;
  getSectionsByDocument(documentId: string): Promise<readonly SectionRecord[]>;
  /** Pass the owning document when known so a composite store can read only that pack. */
  getSection(id: string, documentId?: string): Promise<SectionRecord | null>;
  getChunksByDocument(documentId: string): Promise<readonly ChunkRecord[]>;
  getChunksBySection(sectionId: string, documentId?: string): Promise<readonly ChunkRecord[]>;
  getChunk(id: string, documentId?: string): Promise<ChunkRecord | null>;
  getChunkWindow(
    chunkId: string,
    radius: number,
    documentId?: string,
  ): Promise<readonly ChunkRecord[]>;
  listAliases(): Promise<readonly AliasRecord[]>;
  lookupAliasTerms?(spellings: readonly string[]): Promise<readonly string[]>;
  listEmbeddingProfiles(): Promise<readonly EmbeddingProfile[]>;
  search(request: LexicalSearchRequest): Promise<readonly LexicalHit[]>;
  /** Rank in SQLite first so a multi-pack search only hydrates its combined top hits. */
  rankLexicalMatches?(request: LexicalSearchRequest): Promise<readonly LexicalMatch[]>;
  hydrateLexicalMatches?(
    matches: readonly LexicalMatch[],
    compactMetadata: boolean,
  ): Promise<readonly LexicalHit[]>;
  /** Optional hint for multi-pack scheduling: true when this store's backing worker is already warm. */
  isWarm?(): boolean;
  searchVector(request: VectorSearchRequest): Promise<readonly VectorHit[]>;
  /**
   * Optional two-phase vector search for multi-pack scans: the best `request.limit` scores after
   * filters, then hydration of only the chunks chosen across every pack (MultiMedicalStore).
   */
  scoreVectors?(request: VectorSearchRequest): Promise<readonly VectorScore[]>;
  hydrateVectorHits?(
    scores: readonly VectorScore[],
    filters: SearchFilters,
  ): Promise<readonly VectorHit[]>;
  close(): Promise<void>;
}
