import type {
  DefinitionReferenceReply,
  DefinitionReferenceRequest,
} from './definition-reference-api';
import type {
  ChunkContext,
  MedicalDocument,
  MedicalDocumentSummary,
  MedicalSection,
  SearchDocumentDescriptor,
} from './documents';
import type { LocalMedError } from './errors';
import type { Result } from './result';
import type {
  AnalyzeQueryRequest,
  QueryAnalysis,
  SearchRequest,
  SearchResponse,
  SearchResult,
} from './search';

export interface CoreStatus {
  readonly state: 'ready';
  readonly schemaVersion: number;
  readonly contentPackIds: readonly string[];
  readonly documentCount: number;
}

export interface CoreCapabilities {
  readonly lexicalSearch: true;
  readonly queryAnalysis: true;
  readonly searchExecution?: 'worker-compatible' | 'direct-only';
  readonly semanticSearch: boolean;
  readonly embeddingProfileIds: readonly string[];
  readonly cloudChat: false;
  readonly localCaseExtraction: boolean;
  readonly platform: 'web' | 'android' | 'ios' | 'test' | 'unknown';
  readonly sqliteVersion: string;
  readonly fts5Available: boolean;
  readonly storageBackend: 'in-memory' | 'sqlite-wasm' | 'sqlite-native' | 'multi-store';
  readonly persistentStorage: boolean;
  readonly storageInstallation: 'memory' | 'copied' | 'reused' | 'mixed';
  readonly storageSizeBytes: number | null;
}

export interface AskRequest {
  readonly query: string;
  readonly chunkIds: readonly string[];
}

export interface AskResponse {
  readonly text: string;
}

export interface InstallContentPackRequest {
  readonly source: string;
}

export interface InstallContentPackResponse {
  readonly contentPackId: string;
}

export interface MedicalCore {
  /** Bounded, edition-bound source reference. Unsupported backends return unavailable. */
  reference?(
    request: DefinitionReferenceRequest,
  ): Promise<Result<DefinitionReferenceReply, LocalMedError>>;
  initialize(): Promise<Result<CoreStatus, LocalMedError>>;
  getCapabilities(): Promise<Result<CoreCapabilities, LocalMedError>>;
  listDocuments(): Promise<Result<readonly MedicalDocumentSummary[], LocalMedError>>;
  /** Lookup lists retain titles, routing and ranking fields, but may omit reader previews and evidence. */
  listNavigationDocuments?(
    projection?: 'lookup',
  ): Promise<Result<readonly MedicalDocumentSummary[], LocalMedError>>;
  listSearchDocuments?(): Promise<Result<readonly SearchDocumentDescriptor[], LocalMedError>>;
  analyzeQuery(request: AnalyzeQueryRequest): Promise<Result<QueryAnalysis, LocalMedError>>;
  search(request: SearchRequest): Promise<Result<SearchResponse, LocalMedError>>;
  /** Reads one document's metadata without opening its sections or chunks. */
  readonly getDocumentSummary?:
    | ((
        documentId: string,
        projection?: 'medication-catalog',
      ) => Promise<Result<MedicalDocumentSummary, LocalMedError>>)
    | undefined;
  getDocument(documentId: string): Promise<Result<MedicalDocument, LocalMedError>>;
  getSection(sectionId: string): Promise<Result<MedicalSection, LocalMedError>>;
  getContext(chunkId: string, radius?: number): Promise<Result<ChunkContext, LocalMedError>>;
  getSearchResultContext(
    result: Pick<
      SearchResult,
      'chunkId' | 'documentId' | 'sectionId' | 'anchor' | 'title' | 'sectionPath' | 'sectionType'
    >,
    radius?: number,
  ): Promise<Result<ChunkContext, LocalMedError>>;
  ask(request: AskRequest): Promise<Result<AskResponse, LocalMedError>>;
  installContentPack(
    request: InstallContentPackRequest,
  ): Promise<Result<InstallContentPackResponse, LocalMedError>>;
  /**
   * Builds what the first search would otherwise build inside it (document, terminology and
   * spelling indexes over every mounted document), in pieces that yield between them. Optional;
   * results never depend on it. Called while the screen is idle after the core opens.
   */
  warmUp?(): Promise<void>;
  close(): Promise<void>;
}
