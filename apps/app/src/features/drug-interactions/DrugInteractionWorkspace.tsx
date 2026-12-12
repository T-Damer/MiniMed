import type { MedicalCore } from '@localmed/contracts';
import {
  createEffect,
  createMemo,
  createResource,
  createSignal,
  For,
  type JSX,
  Show,
} from 'solid-js';
import { PAGE_HEROES } from '@/app/page-heroes';
import { AppGlyph } from '@/components/AppGlyph';
import { NavBack } from '@/components/NavBack';
import { Page } from '@/components/Page';
import { SoftBreakText } from '@/components/SoftBreakText';
import { Heading } from '@/components/Text';
import { MAX_COMPARED_NAMES } from '@/features/drug-comparison/comparison-query';
import { InteractionBriefs } from '@/features/drug-interactions/InteractionFindings';
import { briefSources } from '@/features/drug-interactions/interaction-briefs';
import { RecentDrugsStrip, useRecentDrugs } from '@/features/drug-picker/RecentDrugsStrip';
import { type RecentDrugEntry, recordRecentDrug } from '@/features/drug-picker/recent-drugs';
import { notesDrugComparisonPath, notesDrugInteractionsPath } from '@/features/notes/notes-routing';
import { CONTENT_CHANGED_EVENT } from '@/state/content-events';
import { openDocumentOverlay } from '@/state/document-navigation';
import { buildOfficialDocumentHash } from '@/state/document-route';
import { replaceToolUrl } from '@/state/tool-url-state';
import { DrugSlot, type DrugSuggestion, namesAlcohol } from './DrugSlot';
import { cardDisplayName, type DrugCandidate, resolveTypedName } from './drug-candidates';
import { InteractionEmptyPreview } from './InteractionEmptyPreview';
import { InteractionPairsPanel } from './InteractionPairs';
import { ALCOHOL_ITEM_ID, type DrugItem } from './interaction-check';
import { loadInteractionIndex } from './interaction-load';
import { shouldShowInteractionPreview } from './interaction-preview';
import { INTERACTION_NOTICE } from './interaction-print';
import { ALCOHOL_QUERY_NAME } from './interaction-query';
import '@/styles/drug-interactions.css';

const MAX_ITEMS = 10;
/** The search fields offered one after another: the tool compares two drugs. */
const MAX_PICKED = 2;
const MAX_COMPARED = MAX_COMPARED_NAMES;

function alcoholItem(typed?: string): DrugItem {
  return {
    id: ALCOHOL_ITEM_ID,
    kind: 'alcohol',
    card: null,
    label: 'Алкоголь',
    typed: typed && typed.toLocaleLowerCase('ru-RU') !== 'алкоголь' ? typed : undefined,
  };
}

/**
 * «Взаимодействие препаратов»: 2–10 drugs, and for every pair the sentences of each drug's official
 * instruction that name the other drug or its class. A search over instruction texts, not a
 * clinical decision system: «не найдено» never means «безопасно».
 */
export function DrugInteractionWorkspace(props: {
  readonly core: MedicalCore | undefined;
  readonly initialNames: readonly string[];
  readonly initialCards: readonly string[];
  readonly onBack: () => void;
  readonly onContentChanged?: () => Promise<void>;
}): JSX.Element {
  const onContentChanged =
    props.onContentChanged ??
    (async () => {
      window.dispatchEvent(new Event(CONTENT_CHANGED_EVENT));
    });
  const [index] = createResource(loadInteractionIndex);
  const [items, setItems] = createSignal<readonly DrugItem[]>([]);
  const [unresolved, setUnresolved] = createSignal<readonly string[]>([]);
  const [resolving, setResolving] = createSignal(props.initialNames.length > 0);
  const [slotQuery, setSlotQuery] = createSignal('');
  const recentDrugs = useRecentDrugs();

  /** The drugs (not alcohol) that can be sent to «Сравнение препаратов». */
  const comparable = (): readonly DrugItem[] => items().filter((item) => item.kind === 'drug');
  const hasItem = (id: string): boolean => items().some((item) => item.id === id);
  const addItem = (item: DrugItem): void => {
    setItems((current) =>
      current.length >= MAX_ITEMS || current.some((entry) => entry.id === item.id)
        ? current
        : [...current, item],
    );
  };
  const addCandidate = (
    candidate: DrugCandidate,
    typed?: string,
    options?: { readonly record?: boolean },
  ): void => {
    if (options?.record !== false) {
      recordRecentDrug({ name: candidate.label, slug: candidate.slug });
    }
    addItem({
      id: candidate.slug,
      kind: 'drug',
      card: candidate.card,
      label: candidate.label,
      typed:
        typed && typed.toLocaleLowerCase('ru-RU') !== candidate.label.toLocaleLowerCase('ru-RU')
          ? typed
          : undefined,
    });
  };
  const removeItem = (id: string): void => {
    setSlotQuery('');
    setItems((current) => current.filter((item) => item.id !== id));
  };

  // The drugs the tool was opened with: exact cards first, then typed names through the drug search.
  let initialized = false;
  createEffect(() => {
    const loaded = index();
    const core = props.core;
    if (!loaded || initialized) return;
    if (props.initialNames.length > 0 && !core) return;
    initialized = true;
    void (async () => {
      for (const slug of props.initialCards) {
        const card = loaded.cardBySlug.get(slug);
        if (card !== undefined) {
          addCandidate({ slug, card, label: cardDisplayName(slug) }, undefined, { record: false });
        }
      }
      const missing: string[] = [];
      for (const name of props.initialNames) {
        if (namesAlcohol(name) || name === ALCOHOL_QUERY_NAME) {
          addItem(alcoholItem(name));
          continue;
        }
        if (!core) {
          missing.push(name);
          continue;
        }
        const found = await resolveTypedName(core, loaded, name);
        if (found.length === 0) missing.push(name);
        for (const candidate of found) addCandidate(candidate, name, { record: false });
      }
      setUnresolved(missing);
      setResolving(false);
    })();
  });

  // The chosen drugs live in the address (as in «Сравнение препаратов»): back from a drug screen,
  // a tab round trip and a reload bring them back. Only once the drugs the tool was opened with
  // are resolved, or the first pass would erase them.
  createEffect(() => {
    if (resolving()) return;
    const chosen = items();
    replaceToolUrl(
      '#/notes/drug-interactions',
      notesDrugInteractionsPath(
        chosen.some((item) => item.kind === 'alcohol') ? [ALCOHOL_QUERY_NAME] : [],
        chosen.filter((item) => item.kind === 'drug').map((item) => item.id),
      ),
    );
  });

  const [focusNext, setFocusNext] = createSignal(false);
  const pick = (suggestion: DrugSuggestion): void => {
    setSlotQuery('');
    setFocusNext(true);
    if (suggestion.kind === 'alcohol') addItem(alcoholItem());
    else addCandidate(suggestion.candidate);
  };
  const pickRecent = (drug: RecentDrugEntry): void => {
    const loaded = index();
    if (!loaded) return;
    setSlotQuery('');
    setFocusNext(true);
    if (drug.slug) {
      const card = loaded.cardBySlug.get(drug.slug);
      if (card !== undefined) {
        addCandidate({ slug: drug.slug, card, label: drug.name });
        return;
      }
    }
    const core = props.core;
    if (!core) return;
    void resolveTypedName(core, loaded, drug.name).then((found) => {
      const [first] = found;
      if (first) addCandidate(first);
    });
  };
  const openExamplePair = (slugs: readonly [string, string]): void => {
    const loaded = index();
    if (!loaded) return;
    setSlotQuery('');
    for (const slug of slugs) {
      const card = loaded.cardBySlug.get(slug);
      if (card !== undefined) {
        addCandidate({ slug, card, label: cardDisplayName(slug) });
      }
    }
  };
  /** A fresh field for every change of the chosen drugs, so the next one slides in. */
  const nextSlot = createMemo(() =>
    items().length < MAX_PICKED && !resolving() ? { position: items().length } : null,
  );
  const showEmptyPreview = (): boolean =>
    shouldShowInteractionPreview({
      itemCount: items().length,
      unresolvedCount: unresolved().length,
      resolving: resolving(),
      query: slotQuery(),
    });

  return (
    <section class="drug-interactions" aria-label="Взаимодействие препаратов">
      <Page
        hero={PAGE_HEROES.medications}
        navigation={
          <NavBack
            class="drug-interactions__back knowledge-back-button"
            aria-label="Назад"
            onClick={props.onBack}
          />
        }
        title={<Heading depth={1}>Взаимодействие препаратов</Heading>}
        description="По текстам официальных инструкций"
        helpSources={briefSources}
        help={
          <>
            <p class="drug-interactions__notice-text" data-testid="interaction-notice">
              {INTERACTION_NOTICE}
            </p>
            <p class="drug-interactions__help">
              Указатель построен заранее по текстам инструкций из ГРЛС и с сайтов производителей: в
              разделах «Взаимодействие с другими лекарственными средствами», «Особые указания»,
              «Противопоказания» и «С осторожностью» отмечены предложения, где названо другое
              вещество (по МНН) или группа препаратов (по официальному названию группы АТХ).
            </p>
            <p class="drug-interactions__help">
              Предложения показаны дословно из установленных инструкций, с названием раздела и
              ссылкой на то место, откуда они взяты. Отдельная памятка для рисперидона внутрь кратко
              описывает избранные риски. Список сочетаний и примеров внутри групп неполный.
            </p>
            <p class="drug-interactions__help">
              Если у препарата несколько инструкций, читается одна из них; тексты других
              производителей могут отличаться. Торговые названия в тексте не ищутся.
            </p>
            <p class="drug-interactions__help">
              Предложения из раздела «Взаимодействие с другими лекарственными средствами» показаны
              сразу; из «Особых указаний», «Противопоказаний» и «С осторожностью» — под строкой «ещё
              из других разделов».
            </p>
            <p class="drug-interactions__help">
              Если скачан необязательный модуль меток, рядом с парой, у которой есть предложение из
              инструкции, показана степень риска по международной базе DDInter. Это метка базы, а не
              текст инструкции.
            </p>
          </>
        }
      />

      <section class="drug-interactions__picker" aria-label="Препараты для проверки">
        <Show when={items().length > 0 || unresolved().length > 0 || resolving()}>
          <ul class="drug-interactions__items" aria-label="Выбранные препараты">
            <For each={items()}>
              {(item) => (
                <li class="drug-interactions__item" data-testid="interaction-item">
                  <span class="drug-interactions__item-text">
                    <Show
                      when={item.kind === 'drug'}
                      fallback={
                        <span class="drug-interactions__item-name">
                          <SoftBreakText text={item.label} />
                        </span>
                      }
                    >
                      <a
                        class="drug-interactions__item-name drug-interactions__item-link"
                        href={buildOfficialDocumentHash(`esklp.mnn.${item.id}`)}
                        onClick={(event) => {
                          if (event.button !== 0 || event.ctrlKey || event.metaKey) return;
                          event.preventDefault();
                          openDocumentOverlay(`esklp.mnn.${item.id}`, null, { title: item.label });
                        }}
                      >
                        <SoftBreakText text={item.label} />
                      </a>
                    </Show>
                    <Show when={item.typed}>
                      {(typed) => (
                        <span class="drug-interactions__item-typed">по запросу «{typed()}»</span>
                      )}
                    </Show>
                  </span>
                  <button
                    type="button"
                    class="drug-interactions__item-remove"
                    aria-label={`Убрать «${item.label}»`}
                    onClick={() => removeItem(item.id)}
                  >
                    <AppGlyph name="minus" />
                  </button>
                </li>
              )}
            </For>
            <For each={unresolved()}>
              {(name) => (
                <li class="drug-interactions__item drug-interactions__item--missing">
                  <span class="drug-interactions__item-text">
                    <span class="drug-interactions__item-name">Не найден: «{name}»</span>
                  </span>
                  <button
                    type="button"
                    class="drug-interactions__item-remove"
                    aria-label={`Убрать «${name}»`}
                    onClick={() =>
                      setUnresolved((current) => current.filter((entry) => entry !== name))
                    }
                  >
                    <AppGlyph name="minus" />
                  </button>
                </li>
              )}
            </For>
            <Show when={resolving()}>
              <li class="drug-interactions__item drug-interactions__item--busy" role="status">
                Ищем препараты из запроса…
              </li>
            </Show>
          </ul>
        </Show>
        <Show when={nextSlot()} keyed>
          {(slot) => (
            <DrugSlot
              core={props.core}
              index={index()}
              label={slot.position === 0 ? 'Первый препарат' : 'Второй препарат'}
              placeholder={slot.position === 0 ? 'Первый препарат' : 'Второй препарат'}
              taken={hasItem}
              entering={slot.position > 0}
              focusOnMount={focusNext() && slot.position > 0}
              onQueryChange={setSlotQuery}
              onPick={pick}
              onContentChanged={onContentChanged}
            />
          )}
        </Show>
        <Show when={nextSlot() !== null && slotQuery().trim().length === 0}>
          <RecentDrugsStrip
            drugs={recentDrugs()}
            isSelected={(drug) => Boolean(drug.slug && hasItem(drug.slug))}
            onSelect={pickRecent}
            data-testid="interaction-recent-drugs"
          />
        </Show>
      </section>

      <Show when={items().length === 1 && !resolving() && unresolved().length === 0 && items()[0]}>
        {(item) => <InteractionBriefs first={item().id} />}
      </Show>
      <Show when={showEmptyPreview()}>
        <InteractionEmptyPreview ready={Boolean(index())} onOpenExample={openExamplePair} />
      </Show>

      <Show when={items().length >= MAX_ITEMS}>
        <p class="drug-interactions__hint">Достигнут предел в {MAX_ITEMS} препаратов.</p>
      </Show>

      <Show when={index.error}>
        <p class="drug-interactions__hint" role="alert">
          Указатель взаимодействий не загрузился. Перезапустите приложение.
        </p>
      </Show>

      <Show when={items().length >= 2}>
        <div class="drug-interactions__results">
          <Show when={comparable().length >= 2}>
            <a
              class="drug-interactions__compare"
              href={notesDrugComparisonPath(
                [],
                comparable()
                  .slice(0, MAX_COMPARED)
                  .map((item) => item.id),
              )}
              data-testid="interaction-compare-link"
            >
              <AppGlyph name="pill" class="drug-interactions__compare-icon" />
              <span class="drug-interactions__compare-text">
                {comparable().length > MAX_COMPARED
                  ? `Сравнить первые ${MAX_COMPARED} препарата`
                  : 'Сравнить эти препараты'}
              </span>
              <AppGlyph name="caret-right" class="drug-interactions__compare-icon" />
            </a>
          </Show>
          <InteractionPairsPanel
            core={props.core}
            items={items()}
            onContentChanged={onContentChanged}
          />
        </div>
      </Show>
    </section>
  );
}
