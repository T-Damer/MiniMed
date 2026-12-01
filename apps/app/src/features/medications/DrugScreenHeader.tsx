import { createEffect, createSignal, For, type JSX, onCleanup, Show } from 'solid-js';

import type { DecodedTextbookGroup } from '@/features/medications/codebook/drug-codebook-load';
import type {
  DrugAtcCode,
  DrugGroupLink,
  DrugHeaderModel,
} from '@/features/medications/drug-screen';
import {
  type ResolvedMedicationPackagingImage,
  resolveMedicationPackagingImage,
} from '@/features/medications/medication-packaging-images';
import { PackagingImageSource } from '@/features/medications/PackagingImageSource';

import '@/features/medications/drug-screen.css';

/**
 * Redesigned drug first-screen header (owner 2026-11-30):
 * - Drug name + packaging photo thumbnail (when available) with the small structural formula
 *   right beside the package photo (or beside the title when no package photo exists).
 * - Prominent pharmacological group + ATC code right next to it, plus the memorable textbook
 *   clinical class name alongside the official chemical/ATC name.
 */
export function DrugScreenHeader(props: {
  readonly header: DrugHeaderModel;
  readonly graphicsReady?: boolean | undefined;
  /** The title element: the reader draws it so that «find in document» can mark it. */
  readonly title: JSX.Element;
  /** The active substance's structural formula, placed beside the packaging image (or title). */
  readonly aside?: JSX.Element;
  /** Official pharmacological group links from ESKLP/GRLS. */
  readonly groups?: readonly DrugGroupLink[] | undefined;
  /** Memorable textbook clinical group names from the compiled Drug Codebook. */
  readonly textbookGroups?: readonly DecodedTextbookGroup[] | undefined;
  /** Authoritative ATC codes to show right next to the pharmacological group. */
  readonly atcCodes?: readonly DrugAtcCode[] | undefined;
  /** Fallback ATC code string from offline drug-codebook when full registry metadata is absent. */
  readonly fallbackAtcCode?: string | undefined;
  readonly onOpenGroup?: ((group: DrugGroupLink) => void) | undefined;
  readonly onOpenAtc?: ((code: DrugAtcCode) => void) | undefined;
  readonly onImageResolved?: ((url: string | null) => void) | undefined;
}): JSX.Element {
  const [image, setImage] = createSignal<ResolvedMedicationPackagingImage | null>(null);

  createEffect(() => {
    const reference = props.header.imageReference;
    setImage(null);
    props.onImageResolved?.(null);
    if (!reference || props.graphicsReady === false) return;
    let stale = false;
    onCleanup(() => {
      stale = true;
    });
    void resolveMedicationPackagingImage(reference).then((resolved) => {
      if (stale) return;
      setImage(resolved);
      props.onImageResolved?.(resolved?.url ?? null);
    });
  });

  const primaryGroup = () => props.textbookGroups?.[0] ?? null;
  const officialGroup = () => props.groups?.[0] ?? null;
  const primaryAtc = () => props.atcCodes?.[0] ?? null;
  const hasClassification = () =>
    Boolean(primaryGroup() || officialGroup() || primaryAtc() || props.fallbackAtcCode);

  return (
    <header class="drug-header" data-testid="drug-screen-header">
      <div class="drug-header__top">
        <div class="drug-header__body">
          <Show when={props.header.kind === 'substance'}>
            <p class="drug-header__kicker">{props.header.kicker}</p>
          </Show>
          <h1 class="drug-header__title">{props.title}</h1>
          <Show
            when={props.header.latinName || props.header.country || props.header.meta.length > 0}
          >
            <p class="drug-header__meta">
              <Show when={props.header.latinName}>
                {(latin) => (
                  <span class="drug-header__meta-item drug-header__meta-item--latin" lang="la">
                    {latin()}
                  </span>
                )}
              </Show>
              <Show when={props.header.country}>
                {(country) => (
                  <span class="drug-header__meta-item" title={props.header.countryTitle}>
                    <span class="sr-only">Страна производства: </span>
                    {country()}
                  </span>
                )}
              </Show>
              <For each={props.header.meta}>
                {(item) => <span class="drug-header__meta-item">{item}</span>}
              </For>
            </p>
          </Show>
        </div>

        <Show when={image() || props.aside}>
          <div class="drug-header__visuals" data-testid="drug-header-visuals">
            <Show when={image()}>
              {(resolved) => (
                <div class="drug-header__pack-card">
                  <img
                    class="drug-header__pack-img"
                    src={resolved().url}
                    alt={`Упаковка: ${props.header.title}`}
                    decoding="async"
                    onError={() => {
                      setImage(null);
                      props.onImageResolved?.(null);
                    }}
                  />
                  <PackagingImageSource image={resolved()} class="drug-header__pack-source" />
                </div>
              )}
            </Show>
            <Show when={props.aside}>
              <div class="drug-header__formula">{props.aside}</div>
            </Show>
          </div>
        </Show>
      </div>

      <Show when={hasClassification()}>
        <div class="drug-header__classification" data-testid="drug-header-classification">
          <div class="drug-header__group-row">
            <Show
              when={primaryGroup()}
              fallback={
                <Show when={officialGroup()}>
                  {(grp) => (
                    <button
                      type="button"
                      class="drug-header__group-primary"
                      onClick={() => props.onOpenGroup?.(grp())}
                    >
                      {grp().label}
                    </button>
                  )}
                </Show>
              }
            >
              {(textbook) => (
                <span class="drug-header__group-primary" data-testid="drug-textbook-group">
                  {textbook().ru}
                </span>
              )}
            </Show>

            <Show
              when={primaryAtc()}
              fallback={
                <Show when={props.fallbackAtcCode}>
                  {(code) => (
                    <span class="drug-header__atc-badge" data-testid="drug-header-atc">
                      {code()}
                    </span>
                  )}
                </Show>
              }
            >
              {(code) => (
                <button
                  type="button"
                  class="drug-header__atc-badge"
                  data-testid="drug-header-atc"
                  aria-haspopup="dialog"
                  title="Пояснить код АТХ по уровням"
                  onClick={() => props.onOpenAtc?.(code())}
                >
                  {code().code}
                </button>
              )}
            </Show>
          </div>

          <Show when={primaryGroup() && officialGroup()}>
            {(grp) => (
              <button
                type="button"
                class="drug-header__group-alt"
                title={grp().title}
                onClick={() => props.onOpenGroup?.(grp())}
              >
                По реестру / АТХ: {grp().label}
              </button>
            )}
          </Show>
        </div>
      </Show>
    </header>
  );
}
