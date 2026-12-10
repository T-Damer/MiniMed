import type { SearchResult, SearchResultGroup } from '@localmed/contracts';
import { createMemo, createSignal, createUniqueId, For, type JSX, Show } from 'solid-js';
import { AppGlyph, type AppGlyphName } from '@/components/AppGlyph';
import { IcdText } from '@/components/IcdText';
import { ListRow } from '@/components/ListRow';
import { isIcd11DocumentId } from '@/features/icd11/icd11-document';
import { AtcMatchBadge } from '@/features/medications/AtcMatchBadge';
import type { KrAspectBriefSnippet } from '@/features/search/kr-aspect-brief';
import { SearchResultFragment } from '@/features/search/SearchResultFragment';
import {
  orderResultsForDisplay,
  softBreakPluses,
  splitResultTitle,
} from '@/features/search/search-result-presentation';
import {
  RESULT_ROW_TONES,
  RESULT_TYPE_VISUALS,
  resultTypeVisual,
} from '@/features/search/searchResultKindVisuals';
import { browserI18n } from '@/i18n';
import '@/features/search/search-result-group.css';

/** Another source of the same name, listed under the card that leads it. */
export interface ResultSource {
  readonly documentId: string;
  readonly icon: AppGlyphName;
  readonly label: string;
}

export function SearchResultGroupCard(props: {
  readonly group: SearchResultGroup;
  readonly selectedChunkId: string | undefined;
  readonly action: JSX.Element;
  readonly audience?: string | undefined;
  readonly qualifier?: string | undefined;
  readonly source?: string | undefined;
  readonly onOpenDocument: (documentId: string, anchor?: string | null) => void;
  readonly onOpenKrBrief?: (documentId: string, brief: KrAspectBriefSnippet) => void;
  readonly sources?: readonly ResultSource[] | undefined;
  readonly krBrief?: KrAspectBriefSnippet | undefined;
  readonly inText?: boolean | undefined;
  readonly loadContext?: ((result: SearchResult) => Promise<string | undefined>) | undefined;
}): JSX.Element {
  const [expanded, setExpanded] = createSignal(false);
  const excerptId = createUniqueId();
  const kind = () =>
    isIcd11DocumentId(props.group.documentId)
      ? RESULT_TYPE_VISUALS.icd11
      : resultTypeVisual(props.group);
  const title = () => splitResultTitle(props.group.title);
  const best = createMemo(() => orderResultsForDisplay(props.group.results)[0]);
  const open = (): void => {
    const anchor =
      props.group.documentKind === 'medication'
        ? null
        : props.krBrief
          ? props.krBrief.sectionAnchor
          : props.group.contentKind === 'pointer'
            ? null
            : (best()?.anchor ?? null);
    props.onOpenDocument(props.group.documentId, anchor);
  };
  const sources = (): JSX.Element => (
    <Show when={props.sources?.length ? props.sources : undefined}>
      {(entries) => (
        <ul class="result-group__sources" aria-label="Другие источники">
          <For each={entries()}>
            {(entry) => (
              <li class="result-group__source-item">
                <button
                  type="button"
                  class="result-group__source"
                  data-document-id={entry.documentId}
                  onClick={() => props.onOpenDocument(entry.documentId, null)}
                >
                  <AppGlyph name={entry.icon} class="result-group__source-icon" />
                  <span class="result-group__source-label">{entry.label}</span>
                </button>
              </li>
            )}
          </For>
        </ul>
      )}
    </Show>
  );
  const krBriefBlock = (): JSX.Element => (
    <Show when={props.krBrief}>
      {(brief) => (
        <div class="result-group__brief" data-testid="search-result-kr-brief">
          <button
            type="button"
            class="result-group__brief-open"
            onClick={() =>
              props.onOpenKrBrief
                ? props.onOpenKrBrief(props.group.documentId, brief())
                : props.onOpenDocument(props.group.documentId, brief().sectionAnchor)
            }
          >
            <span class="result-group__brief-head">
              <span class="result-group__brief-tag">
                <AppGlyph name="graph" class="result-group__brief-icon" />
                <span class="result-group__brief-heading">{brief().heading}</span>
              </span>
              <span class="result-group__brief-section">
                <span>{brief().sectionTitle}</span>
                <AppGlyph name="arrow-right" class="result-group__brief-arrow" />
              </span>
            </span>
            <Show when={brief().points.length > 0}>
              <ul class="result-group__brief-points">
                <For each={brief().points}>
                  {(point) => <li class="result-group__brief-point">{point}</li>}
                </For>
              </ul>
            </Show>
            <Show when={brief().drugs.length > 0}>
              <span class="result-group__brief-drugs">
                <For each={brief().drugs}>
                  {(drug) => <span class="result-group__brief-drug">{drug}</span>}
                </For>
              </span>
            </Show>
          </button>
        </div>
      )}
    </Show>
  );
  const audienceBadge = () => {
    const raw = props.audience?.trim().toLowerCase();
    if (!raw) return undefined;
    if (raw === 'дети') return { label: 'Дети', children: true };
    if (raw === 'взрослые') return { label: 'Взрослые', children: false };
    if (raw === 'взрослые и дети') return { label: 'Взрослые и дети', children: false };
    return { label: raw.slice(0, 1).toUpperCase() + raw.slice(1), children: false };
  };
  const subtitle = () => (
    <>
      <span class="result-group-header__kind-label">{kind().label}</span>
      <Show when={title().meta || props.qualifier}>
        {' '}
        · {[title().meta, props.qualifier].filter(Boolean).join(' · ')}
      </Show>
      <Show when={props.group.atcMatch}>
        {(match) => <AtcMatchBadge class="result-group-header__atc" match={match()} />}
      </Show>
    </>
  );
  return (
    <ListRow
      class="result-group search-result-item"
      mainClass="result-group-header search-result-item__open"
      data-document-id={props.group.documentId}
      data-testid="search-result"
      icon={kind().icon}
      tone={RESULT_ROW_TONES[props.group.documentKind ?? 'reference']}
      title={
        <strong class="result-group-header__title search-result-item__title">
          <IcdText text={softBreakPluses(title().title)} />
          <Show when={audienceBadge()}>
            {(badge) => (
              <span
                class="result-group-header__audience"
                classList={{
                  'result-group-header__audience--children': badge().children,
                }}
              >
                {badge().label}
              </span>
            )}
          </Show>
        </strong>
      }
      subtitle={props.inText ? undefined : subtitle()}
      selected={best() !== undefined && props.selectedChunkId === best()?.chunkId}
      onClick={open}
      action={
        props.inText && best() ? (
          <button
            type="button"
            class="search-result-item__disclosure"
            aria-controls={excerptId}
            aria-expanded={expanded()}
            aria-label={browserI18n.getMessage(
              expanded() ? 'search_hide_excerpt' : 'search_show_excerpt',
              title().title,
            )}
            onClick={() => setExpanded((open) => !open)}
          >
            <AppGlyph
              name="caret-down"
              class={`search-result-item__disclosure-icon${expanded() ? ' search-result-item__disclosure-icon--open' : ''}`}
            />
          </button>
        ) : (
          props.action
        )
      }
      details={
        props.inText ? (
          <div id={excerptId} class="search-result-item__details" hidden={!expanded()}>
            <Show when={expanded() ? best() : undefined}>
              {(result) => (
                <SearchResultFragment
                  result={result()}
                  source={props.source ?? kind().label}
                  loadContext={props.loadContext}
                />
              )}
            </Show>
            <Show when={expanded()}>
              {sources()}
              <Show when={props.action}>
                <div class="search-result-item__detail-action">{props.action}</div>
              </Show>
            </Show>
          </div>
        ) : props.krBrief || props.sources?.length ? (
          <>
            {krBriefBlock()}
            {sources()}
          </>
        ) : undefined
      }
    />
  );
}
