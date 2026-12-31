import type {
  ContentPackSeed,
  DefinitionReferenceRequest,
  SearchFilters,
} from '@localmed/contracts';
import type {
  DocumentTitlePageRequest,
  LexicalMatch,
  LexicalSearchRequest,
  VectorScore,
  VectorSearchRequest,
} from '@localmed/storage';
import type { IntegrityScan } from '@localmed/storage-sqlite';
import type { EncodedModuleIndex } from '@/features/modules/encoded-index-reader';
import type { EpochInstallPhase } from '@/features/modules/install-timing';

export const CORE_OPFS_POOL = 'minimed-sah-core';

export type OpfsPackWorkerMethod =
  | 'reference'
  | 'initialize'
  | 'getHealth'
  | 'inspectIntegrity'
  | 'listDocumentIdentities'
  | 'listCoreIdentityNames'
  | 'lookupCoreIdentities'
  | 'listSearchDocuments'
  | 'listNavigationDocuments'
  | 'listNavigationDetails'
  | 'listDocumentTitles'
  | 'listInstructionDocuments'
  | 'listDocuments'
  | 'getDocument'
  | 'getDocumentByVersionId'
  | 'getSectionsByDocument'
  | 'getSection'
  | 'getChunksByDocument'
  | 'getChunksBySection'
  | 'getChunk'
  | 'getChunkWindow'
  | 'spellingAliases'
  | 'selectAliases'
  | 'aliasesById'
  | 'lookupAliasTerms'
  | 'listAliases'
  | 'listEmbeddingProfiles'
  | 'search'
  | 'rankLexicalMatches'
  | 'hydrateLexicalMatches'
  | 'searchVector'
  | 'scoreVectors'
  | 'hydrateVectorHits'
  | 'close';

export type OpfsPackWorkerRequest =
  | { readonly id: number; readonly type: 'approve-download' }
  | ({
      readonly id: number;
      readonly type: 'open';
    } & OpfsPackWorkerOpenOptions)
  | {
      readonly id: number;
      readonly type: 'call';
      readonly method: OpfsPackWorkerMethod;
      readonly args: readonly unknown[];
    };

// `lock-wait` means another tab owns the pool; `lock-acquired` starts the open timeout.
export type OpfsPackWorkerLockStatus = 'lock-wait' | 'lock-acquired';

export type OpfsPackWorkerResponse =
  | { readonly id: number; readonly event: 'download-required' }
  | {
      readonly id: number;
      readonly event: 'timing';
      /** Phases of the open on the worker's clock, as epoch milliseconds. */
      readonly phases: readonly EpochInstallPhase[];
    }
  | {
      readonly id: number;
      readonly event: 'download-progress';
      readonly loaded: number;
      /** 0 when the size of the streamed bytes is unknown (for example, compressed in transit). */
      readonly total: number;
      /** Present once the download is written and the database is being opened and checked. */
      readonly phase?: 'installing';
    }
  /**
   * One page of a long array result (listings of every document or alias): the client gathers the
   * pages and resolves the call with them when `result` arrives. One message of tens of megabytes
   * held the main thread for half a second while it was decoded; pages decode in short tasks.
   */
  | { readonly id: number; readonly part: readonly unknown[] }
  | { readonly id: number; readonly result: unknown }
  | { readonly id: number; readonly error: string }
  | { readonly id: number; readonly status: OpfsPackWorkerLockStatus };

/** What an OPFS pack worker opens: fetched, already installed, or decoded from a zstd archive. */
export type OpfsPackWorkerSource =
  | { readonly url: string }
  | { readonly installed: { readonly byteLength: number } }
  | { readonly encoded: EncodedModuleIndex };

export type OpfsPackWorkerOpenOptions = OpfsPackWorkerSource & {
  readonly databaseName: string;
  readonly fetchTimeoutMs: number;
  readonly poolName: string;
  readonly waitForDownloadApproval?: boolean;
};

export type OpfsPackWorkerCallArgs = {
  readonly reference: readonly [request: DefinitionReferenceRequest];
  readonly initialize: readonly [seed?: ContentPackSeed];
  readonly getHealth: readonly [];
  readonly inspectIntegrity: readonly [scan?: IntegrityScan];
  readonly listDocumentIdentities: readonly [];
  readonly listCoreIdentityNames: readonly [];
  readonly lookupCoreIdentities: readonly [query: string];
  readonly listSearchDocuments: readonly [];
  readonly listNavigationDocuments: readonly [projection?: 'lookup'];
  readonly listNavigationDetails: readonly [];
  readonly listDocumentTitles: readonly [request: DocumentTitlePageRequest];
  readonly listInstructionDocuments: readonly [registrations: readonly string[]];
  readonly listDocuments: readonly [];
  readonly getDocument: readonly [id: string, projection?: 'medication-catalog'];
  readonly getDocumentByVersionId: readonly [versionId: string];
  readonly getSectionsByDocument: readonly [documentId: string];
  readonly getSection: readonly [id: string];
  readonly getChunksByDocument: readonly [documentId: string];
  readonly getChunksBySection: readonly [sectionId: string];
  readonly getChunk: readonly [id: string];
  readonly getChunkWindow: readonly [chunkId: string, radius: number];
  readonly spellingAliases: readonly [reserved: readonly string[]];
  readonly selectAliases: readonly [query: string];
  readonly aliasesById: readonly [ids: readonly string[]];
  readonly lookupAliasTerms: readonly [spellings: readonly string[]];
  readonly listAliases: readonly [];
  readonly listEmbeddingProfiles: readonly [];
  readonly search: readonly [request: LexicalSearchRequest];
  readonly rankLexicalMatches: readonly [request: LexicalSearchRequest];
  readonly hydrateLexicalMatches: readonly [
    matches: readonly LexicalMatch[],
    compactMetadata: boolean,
  ];
  readonly searchVector: readonly [request: VectorSearchRequest];
  readonly scoreVectors: readonly [request: VectorSearchRequest];
  readonly hydrateVectorHits: readonly [scores: readonly VectorScore[], filters: SearchFilters];
  readonly close: readonly [];
};
