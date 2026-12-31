import type {
  AnalyzeQueryRequest,
  AskRequest,
  AskResponse,
  ChunkContext,
  CoreCapabilities,
  CoreStatus,
  DefinitionReferenceReply,
  DefinitionReferenceRequest,
  InstallContentPackRequest,
  InstallContentPackResponse,
  LocalMedError,
  MedicalCore,
  MedicalDocument,
  MedicalDocumentSummary,
  MedicalSection,
  QueryAnalysis,
  Result,
  SearchDocumentDescriptor,
  SearchRequest,
  SearchResponse,
  SearchResult,
} from '@localmed/contracts';
import { err, localMedError, ok } from '@localmed/contracts';

import { CORE_READ_FAILED_MESSAGE } from '@/composition/calm-core-errors';
import { getPackagedContentBaseUrl } from '@/composition/create-browser-core';
import {
  rememberDocumentSummaries,
  rememberDocumentTitle,
} from '@/features/library/document-title-hints';
import type {
  SearchWorkerRequest,
  SearchWorkerResponse,
  SearchWorkerResult,
} from '@/features/search/search-worker-protocol';
import { scheduleMacrotask } from '@/state/yield-task';

/** A document opened later is named from these lists before its own text has loaded. */
function rememberListedDocuments(
  result: Result<readonly MedicalDocumentSummary[], LocalMedError>,
): Result<readonly MedicalDocumentSummary[], LocalMedError> {
  if (result.ok) rememberDocumentSummaries(result.value);
  return result;
}

/** A result opened next is named by the heading the list showed for it. */
function rememberSearchedDocuments(
  result: Result<SearchResponse, LocalMedError>,
): Result<SearchResponse, LocalMedError> {
  if (result.ok) {
    for (const group of result.value.groups) rememberDocumentTitle(group.documentId, group.title);
  }
  return result;
}

export class WorkerSearchMedicalCore implements MedicalCore {
  private worker: Worker | undefined;
  private closed = false;
  private readonly pending = new Map<
    number,
    {
      readonly resolve: (result: SearchWorkerResult) => void;
      readonly reject: (error: Error) => void;
    }
  >();
  private requestId = 0;
  private workerEligibility: Promise<boolean> | undefined;

  public constructor(
    private readonly base: MedicalCore,
    private readonly attachInstalled?: () => Promise<void>,
    private readonly currentCore?: () => MedicalCore | undefined,
  ) {}

  public get isDiscoveryOnly(): boolean {
    return !this.closed && this.attachInstalled !== undefined;
  }

  private async withInstalled<T>(
    run: (core: MedicalCore) => Promise<Result<T, LocalMedError>>,
  ): Promise<Result<T, LocalMedError>> {
    if (this.isDiscoveryOnly) {
      try {
        await this.attachInstalled?.();
      } catch (cause) {
        console.warn('Unable to open the installed search packs.', cause);
        return err(localMedError('DATABASE_UNAVAILABLE', CORE_READ_FAILED_MESSAGE));
      }
    }
    const current = this.currentCore?.();
    return run(current && current !== this ? current : this.base);
  }

  private startWorker(): void {
    this.worker = new Worker(new URL('./search.worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (event: MessageEvent<SearchWorkerResponse>) => {
      const pending = this.pending.get(event.data.id);
      if (!pending) return;
      this.pending.delete(event.data.id);
      if ('error' in event.data) {
        const error = new Error(event.data.error);
        scheduleMacrotask(() => pending.reject(error));
      } else {
        const result = event.data.result;
        scheduleMacrotask(() => pending.resolve(result));
      }
    };
    this.worker.onerror = () => this.disableWorker();
  }

  private disableWorker(): void {
    this.worker?.terminate();
    this.worker = undefined;
    for (const pending of this.pending.values()) {
      pending.reject(new Error('Фоновый поиск недоступен.'));
    }
    this.pending.clear();
  }

  private async canUseWorker(): Promise<boolean> {
    if (this.closed || this.isDiscoveryOnly || typeof Worker === 'undefined') return false;
    this.workerEligibility ??= this.base
      .getCapabilities()
      .then((result) => {
        const enabled = !this.closed && result.ok && result.value.searchExecution !== 'direct-only';
        if (enabled) this.startWorker();
        return enabled;
      })
      .catch(() => {
        this.disableWorker();
        return false;
      });
    return (await this.workerEligibility) && Boolean(this.worker);
  }

  private request(
    message:
      | { readonly method: 'analyzeQuery'; readonly request: AnalyzeQueryRequest }
      | { readonly method: 'search'; readonly request: SearchRequest },
  ): Promise<SearchWorkerResult> {
    if (!this.worker) return Promise.reject(new Error('Web Worker недоступен.'));
    const id = ++this.requestId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (!this.pending.delete(id)) return;
        this.disableWorker();
        reject(new Error('Фоновый поиск не ответил вовремя.'));
      }, 30_000);
      this.pending.set(id, {
        resolve: (result) => {
          clearTimeout(timer);
          resolve(result);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      this.worker?.postMessage({
        ...message,
        id,
        contentBaseUrl: getPackagedContentBaseUrl(),
      } satisfies SearchWorkerRequest);
    });
  }

  public reference(
    request: DefinitionReferenceRequest,
  ): Promise<Result<DefinitionReferenceReply, LocalMedError>> {
    return this.withInstalled((core) =>
      core.reference ? core.reference(request) : Promise.resolve(ok({ op: 'unavailable' })),
    );
  }

  public initialize(): Promise<Result<CoreStatus, LocalMedError>> {
    return this.base.initialize();
  }

  public getCapabilities(): Promise<Result<CoreCapabilities, LocalMedError>> {
    return this.base.getCapabilities();
  }

  public listDocuments(): Promise<Result<readonly MedicalDocumentSummary[], LocalMedError>> {
    return this.base.listDocuments();
  }

  public listNavigationDocuments(
    projection?: 'lookup',
  ): Promise<Result<readonly MedicalDocumentSummary[], LocalMedError>> {
    return (
      this.base.listNavigationDocuments
        ? this.base.listNavigationDocuments(projection)
        : this.base.listDocuments()
    ).then(rememberListedDocuments);
  }

  public listSearchDocuments(): Promise<
    Result<readonly SearchDocumentDescriptor[], LocalMedError>
  > {
    return this.withInstalled((core) =>
      core.listSearchDocuments ? core.listSearchDocuments() : core.listDocuments(),
    );
  }

  public async analyzeQuery(
    request: AnalyzeQueryRequest,
  ): Promise<Result<QueryAnalysis, LocalMedError>> {
    // Query analysis is pure text parsing: never block it behind attaching installed SQLite packs.
    const current = this.currentCore?.();
    const target = current && current !== this ? current : this.base;
    if (target !== this.base) return target.analyzeQuery(request);
    if (!(await this.canUseWorker())) return this.base.analyzeQuery(request);
    try {
      return (await this.request({ method: 'analyzeQuery', request })) as Result<
        QueryAnalysis,
        LocalMedError
      >;
    } catch {
      return this.base.analyzeQuery(request);
    }
  }

  public async search(request: SearchRequest): Promise<Result<SearchResponse, LocalMedError>> {
    const result = request.quick
      ? await this.searchOnce(request)
      : await this.withInstalled((core) =>
          core === this.base ? this.searchOnce(request) : core.search(request),
        );
    return rememberSearchedDocuments(result);
  }

  private async searchOnce(request: SearchRequest): Promise<Result<SearchResponse, LocalMedError>> {
    if (!(await this.canUseWorker())) return this.base.search(request);
    try {
      return (await this.request({ method: 'search', request })) as Result<
        SearchResponse,
        LocalMedError
      >;
    } catch {
      return this.base.search(request);
    }
  }

  public get getDocumentSummary(): MedicalCore['getDocumentSummary'] {
    return this.base.getDocumentSummary?.bind(this.base);
  }

  public getDocument(documentId: string): Promise<Result<MedicalDocument, LocalMedError>> {
    return this.base.getDocument(documentId);
  }

  public getSection(sectionId: string): Promise<Result<MedicalSection, LocalMedError>> {
    return this.base.getSection(sectionId);
  }

  public getContext(
    chunkId: string,
    radius?: number,
  ): Promise<Result<ChunkContext, LocalMedError>> {
    return this.base.getContext(chunkId, radius);
  }

  public getSearchResultContext(
    result: Pick<
      SearchResult,
      'chunkId' | 'documentId' | 'sectionId' | 'anchor' | 'title' | 'sectionPath' | 'sectionType'
    >,
    radius?: number,
  ): Promise<Result<ChunkContext, LocalMedError>> {
    return this.base.getSearchResultContext(result, radius);
  }

  public ask(request: AskRequest): Promise<Result<AskResponse, LocalMedError>> {
    return this.withInstalled((core) => core.ask(request));
  }

  public installContentPack(
    request: InstallContentPackRequest,
  ): Promise<Result<InstallContentPackResponse, LocalMedError>> {
    return this.base.installContentPack(request);
  }

  public async close(): Promise<void> {
    this.closed = true;
    this.disableWorker();
  }
}
