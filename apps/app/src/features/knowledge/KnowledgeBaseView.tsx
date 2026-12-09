import type { CoreStatus, MedicalCore } from '@localmed/contracts';
import { createSignal, type JSX, onCleanup, onMount, Show } from 'solid-js';
import { PAGE_HEROES } from '@/app/page-heroes';
import { AppGlyph } from '@/components/AppGlyph';
import { Page } from '@/components/Page';
import { Heading } from '@/components/Text';
import { ConditionCatalogView } from '@/features/conditions/ConditionCatalogView';
import { isConditionCatalogRoute } from '@/features/conditions/condition-routing';
import { HerbalBookView } from '@/features/herbal/HerbalBookView';
import { isHerbalBookRoute } from '@/features/herbal/herbal-routing';
import {
  knowledgeDocumentBackHash,
  shouldResetKnowledgeCatalogScroll,
} from '@/features/knowledge/knowledge-routing';
import { UserLibraryPage } from '@/features/library/UserLibraryPage';
import {
  isUserLibraryCatalogRoute,
  migrateLegacyUserDocumentHash,
} from '@/features/library/user-library-routing';
import { MedicationCatalogView } from '@/features/medications/MedicationCatalogView';
import { isMedicationCatalogRoute } from '@/features/medications/medication-routing';
import { ModuleCatalogView } from '@/features/modules/ModuleCatalogView';
import { SearchCoreStatusNote } from '@/features/search/SearchCoreStatusNote';
import type { SearchCoreStatus } from '@/features/search/search-core-status';
import { navigateBack } from '@/state/app-back';
import { isDocumentReadRoute } from '@/state/document-route';

type KnowledgeRoute = 'conditions' | 'documents' | 'herbal' | 'medications';

interface KnowledgeBaseViewProps {
  readonly core: MedicalCore | undefined;
  readonly status: CoreStatus | undefined;
  /** Why the medical core is not ready yet; the page shows it instead of staying blank. */
  readonly coreStatus?: SearchCoreStatus | undefined;
  readonly onRetryCore?: () => void;
  readonly onDownloadCore?: () => void;
  readonly active: boolean;
  readonly onContentChanged?: () => Promise<void>;
  readonly onOpenInstalledCatalog?: () => Promise<void>;
  readonly onAvailableUpdates?: (count: number) => void;
  /** No «База знаний» tab in the navigation: «Мои файлы» offers it as a folder instead. */
  readonly knowledgeBaseEntry?: boolean;
}

function routeFromLocation(): KnowledgeRoute {
  if (isMedicationCatalogRoute(window.location.hash)) {
    return 'medications';
  }
  if (isConditionCatalogRoute(window.location.hash)) {
    return 'conditions';
  }
  if (isHerbalBookRoute(window.location.hash)) {
    return 'herbal';
  }
  return 'documents';
}

function documentsRouteFromLocation(): string {
  return window.location.hash.replace(/^#\/?/u, '');
}

export function KnowledgeBaseView(props: KnowledgeBaseViewProps): JSX.Element {
  const [route, setRoute] = createSignal<KnowledgeRoute>(routeFromLocation());
  const [documentsRoute, setDocumentsRoute] = createSignal(documentsRouteFromLocation());
  const ready = () => {
    const core = props.core;
    const status = props.status;
    return core && status ? { core, status } : undefined;
  };

  const canonicalizeDocumentsHash = (): void => {
    const currentRoute = window.location.hash.replace(/^#\/?/u, '');
    if (currentRoute !== 'modules') return;
    window.history.replaceState({ view: 'modules', route: 'documents' }, '', '#/modules/documents');
  };

  const leaveCatalogPage = (): void => {
    const currentRoute = window.location.hash.replace(/^#\/?/u, '');
    const backHash = knowledgeDocumentBackHash(currentRoute);
    if (backHash) navigateBack(backHash);
  };

  let lastHash = window.location.hash;
  const handleHashChange = (): void => {
    migrateLegacyUserDocumentHash();
    canonicalizeDocumentsHash();
    const nextHash = window.location.hash;
    const wasReader = isDocumentReadRoute(lastHash);
    lastHash = nextHash;
    if (!shouldResetKnowledgeCatalogScroll(nextHash)) return;
    setRoute(routeFromLocation());
    setDocumentsRoute(documentsRouteFromLocation());
    if (
      !(wasReader && isMedicationCatalogRoute(nextHash)) &&
      !document.documentElement.classList.contains('using-root-view-transition')
    ) {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  };

  onMount(() => {
    migrateLegacyUserDocumentHash();
    canonicalizeDocumentsHash();
    window.addEventListener('hashchange', handleHashChange);
  });

  onCleanup(() => {
    window.removeEventListener('hashchange', handleHashChange);
  });

  return (
    <section class="knowledge-base-page page-surface page-grain">
      <Show when={route() === 'documents' && isUserLibraryCatalogRoute(documentsRoute())}>
        <UserLibraryPage knowledgeBaseEntry={props.knowledgeBaseEntry ?? false} />
      </Show>
      <Show when={route() === 'herbal'}>
        <HerbalBookView
          onBack={leaveCatalogPage}
          {...(props.onContentChanged ? { onContentChanged: props.onContentChanged } : {})}
        />
      </Show>
      <Show
        when={
          !ready() &&
          route() !== 'herbal' &&
          !isUserLibraryCatalogRoute(documentsRoute()) &&
          props.coreStatus
        }
      >
        {(status) => (
          <div class="knowledge-base-page__pending">
            <Page
              hero={PAGE_HEROES.knowledge}
              class="module-page-header"
              icon={<AppGlyph name="folder-open" class="page__icon-glyph" />}
              title={<Heading depth={1}>База знаний</Heading>}
              description="Разделы откроются, когда локальная база будет готова."
            />
            <SearchCoreStatusNote
              status={status()}
              {...(props.onRetryCore ? { onRetry: props.onRetryCore } : {})}
              {...(props.onDownloadCore ? { onDownload: props.onDownloadCore } : {})}
            />
          </div>
        )}
      </Show>
      <Show when={ready()}>
        {(state) => (
          <>
            <Show when={route() === 'documents' && !isUserLibraryCatalogRoute(documentsRoute())}>
              <ModuleCatalogView
                core={state().core}
                status={state().status}
                active={props.active && route() === 'documents'}
                embedded
                onBack={leaveCatalogPage}
                {...(props.onContentChanged ? { onContentChanged: props.onContentChanged } : {})}
                {...(props.onAvailableUpdates
                  ? { onAvailableUpdates: props.onAvailableUpdates }
                  : {})}
              />
            </Show>
            <Show when={route() === 'medications'}>
              <MedicationCatalogView
                core={state().core}
                status={state().status}
                onBack={leaveCatalogPage}
                {...(props.onContentChanged ? { onContentChanged: props.onContentChanged } : {})}
                {...(props.onOpenInstalledCatalog
                  ? { onOpenInstalledCatalog: props.onOpenInstalledCatalog }
                  : {})}
              />
            </Show>

            <Show when={route() === 'conditions'}>
              <ConditionCatalogView
                core={state().core}
                onBack={leaveCatalogPage}
                {...(props.onOpenInstalledCatalog
                  ? { onOpenInstalledCatalog: props.onOpenInstalledCatalog }
                  : {})}
              />
            </Show>
          </>
        )}
      </Show>
    </section>
  );
}
