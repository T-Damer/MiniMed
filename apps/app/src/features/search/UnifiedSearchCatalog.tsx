import type { MedicalCore, MedicalDocumentSummary } from '@localmed/contracts';
import { type JSX, Show } from 'solid-js';
import { AppGlyph } from '@/components/AppGlyph';
import { Button } from '@/components/Button';
import { EmptyState } from '@/components/EmptyState';
import { LayoutVirtualizedGrid } from '@/components/LayoutVirtualizedGrid';
import { DocumentLibrary } from '@/features/library/DocumentLibrary';
import type { InstalledMountProgress } from '@/features/modules/browser-module-runtime';
import type { SearchScope } from '@/features/search/ScopedMedicalCore';
import { SearchSectionWait } from '@/features/search/SearchSectionWait';
import type { SearchCoreStatus } from '@/features/search/search-core-status';
import type { SearchCatalogResult } from '@/features/search/searchCatalog';
import {
  ItemCollectionMenu,
  ItemFavoriteButton,
  toolItem,
} from '@/features/search/ToolPinControls';
import { ToolAgeBadge } from '@/features/tools/ToolAgeBadge';

export function UnifiedSearchCatalog(props: {
  /** Absent while the medical core opens: tools stay listed, documents wait for the core. */
  readonly core?: MedicalCore | undefined;
  /** Why the core is not ready yet; undefined once it is. */
  readonly coreStatus?: SearchCoreStatus | undefined;
  readonly installedProgress?: InstalledMountProgress | undefined;
  readonly onRetryCore?: (() => void) | undefined;
  readonly onDownloadCore?: (() => void) | undefined;
  readonly scope: SearchScope;
  readonly query: string;
  readonly hideDocuments?: boolean;
  readonly catalogOnly?: boolean;
  readonly documents: readonly MedicalDocumentSummary[];
  readonly tools: readonly SearchCatalogResult[];
  readonly loading: boolean;
  readonly error: string | undefined;
  readonly onRetry?: (() => void) | undefined;
  readonly specialtyProfiles?: readonly string[] | undefined;
  readonly onEditSpecialty?: (() => void) | undefined;
  readonly onOpenTool: () => void;
}): JSX.Element {
  const tools = () =>
    props.catalogOnly || props.scope === 'calculators' || props.scope === 'assessments';
  return (
    <section class="unified-catalog" aria-label="Каталог выбранного раздела">
      <Show when={tools() || props.tools.length > 0}>
        <div class="unified-catalog__tools">
          <LayoutVirtualizedGrid data={props.tools} columns={1} rowSize={76}>
            {(entry) => (
              <div class="unified-catalog__tool-shell">
                <Show
                  when={!entry.createsNew}
                  fallback={
                    // «Создать свой …» is an action, not a tool: the dashed «add» tile, never a card.
                    <a
                      class="unified-catalog__create"
                      href={entry.href}
                      aria-label={entry.title}
                      onClick={props.onOpenTool}
                    >
                      <span class="unified-catalog__create-plus">
                        <AppGlyph name="plus" class="unified-catalog__create-icon" />
                      </span>
                      <strong class="unified-catalog__create-title">{entry.title}</strong>
                    </a>
                  }
                >
                  <a
                    class="source-document-row unified-catalog__tool-link"
                    href={entry.href}
                    aria-label={entry.title}
                    onClick={props.onOpenTool}
                  >
                    <span class="source-document-row__icon">
                      <AppGlyph name={entry.icon} class="unified-catalog__icon" />
                    </span>
                    <strong class="source-document-row__title">{entry.title}</strong>
                    <span class="source-document-row__detail">{entry.description}</span>
                    <Show when={entry.scope !== 'app'}>
                      <ToolAgeBadge scope={entry.ageScope} class="unified-catalog__age-badge" />
                    </Show>
                  </a>
                  {/* Siblings of the link, layered over its corner: buttons cannot nest in <a>. */}
                  <Show when={entry.scope !== 'app' || !entry.transient}>
                    <div class="unified-catalog__tool-pins">
                      <ItemFavoriteButton item={toolItem(entry.id, entry.title)} />
                      <ItemCollectionMenu item={toolItem(entry.id, entry.title)} />
                    </div>
                  </Show>
                </Show>
              </div>
            )}
          </LayoutVirtualizedGrid>
        </div>
        <Show when={props.tools.length === 0}>
          <EmptyState
            glyph="search"
            title="Инструменты не найдены"
            text="Уточните запрос или выберите другой раздел."
            class="unified-catalog__empty-state"
          />
        </Show>
      </Show>
      <Show when={!props.hideDocuments && !tools() && !props.query.trim()}>
        {/* One loading state until the catalog stands: it names the waiting core and its progress. */}
        <Show when={props.loading || (!props.core && !props.error)}>
          <SearchSectionWait
            status={props.coreStatus}
            installedProgress={props.installedProgress}
            onRetry={props.onRetryCore}
            onDownload={props.onDownloadCore}
          />
        </Show>
        <Show when={props.error}>
          {(message) => (
            <EmptyState
              glyph="warning"
              title="Не удалось открыть раздел"
              text={message()}
              class="unified-catalog__error-state"
              data-testid="unified-catalog-error"
              actions={
                <Show when={props.onRetry ?? props.onRetryCore}>
                  {(retry) => (
                    <Button
                      type="button"
                      variant="primary"
                      icon={<AppGlyph name="refresh" />}
                      data-testid="unified-catalog-retry"
                      onClick={() => retry()()}
                    >
                      Повторить
                    </Button>
                  )}
                </Show>
              }
            />
          )}
        </Show>
        <Show when={!props.loading && !props.error && props.core}>
          {(core) => (
            <DocumentLibrary
              core={core()}
              embedded
              hideGraphControl
              query=""
              documents={props.documents}
              specialtyProfiles={props.specialtyProfiles}
              onEditSpecialty={props.onEditSpecialty}
            />
          )}
        </Show>
      </Show>
    </section>
  );
}
