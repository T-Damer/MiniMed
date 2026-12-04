import type { MedicalDocument } from '@localmed/contracts';
import {
  createEffect,
  createMemo,
  createResource,
  createSignal,
  For,
  type JSX,
  on,
  onCleanup,
  Show,
  untrack,
} from 'solid-js';
import { toast } from 'solid-sonner';
import { PAGE_HEROES } from '@/app/page-heroes';

import { AppGlyph } from '@/components/AppGlyph';
import { AsciiSpinner } from '@/components/AsciiSpinner';
import { Button } from '@/components/Button';
import { EmptyState } from '@/components/EmptyState';
import { NavBack } from '@/components/NavBack';
import { Page } from '@/components/Page';
import { SearchField } from '@/components/SearchField';
import { Switch } from '@/components/Switch';
import { Heading } from '@/components/Text';
import { InstructionDownloadOffer } from '@/features/drug-interactions/InstructionDownloadOffer';
import { InteractionPairsPanel } from '@/features/drug-interactions/InteractionPairs';
import type { DrugItem } from '@/features/drug-interactions/interaction-check';
import { loadInteractionIndex } from '@/features/drug-interactions/interaction-load';
import type { PrintPair } from '@/features/drug-interactions/interaction-print';
import { type PairView, printPairs } from '@/features/drug-interactions/interaction-view';
import { RecentDrugsStrip, useRecentDrugs } from '@/features/drug-picker/RecentDrugsStrip';
import { type RecentDrugEntry, recordRecentDrug } from '@/features/drug-picker/recent-drugs';
import { loadAtcNames } from '@/features/medications/atc-names';
import { joinProductAndSubstance } from '@/features/medications/drug-label';
import { displayDrugName } from '@/features/medications/drug-screen';
import { notesDrugComparisonPath } from '@/features/notes/notes-routing';
import { PrintManager } from '@/features/printing/print-manager';
import { CONTENT_CHANGED_EVENT } from '@/state/content-events';
import { replaceToolUrl } from '@/state/tool-url-state';
import { ComparisonDrugPicker, ComparisonDrugRows } from './ComparisonDrugPicker';
import { ComparisonMatrix, ComparisonSources } from './ComparisonMatrix';
import { ComparisonSections } from './ComparisonSections';
import { decodeDrug, type FoundDrug, findDrugs, resolveDrugName } from './comparison-candidates';
import { loadComparisonIndex } from './comparison-load';
import { printModelOf } from './comparison-model';
import {
  COMPARISON_PRINT_TITLE,
  comparisonShareText,
  renderComparisonPrintHtml,
} from './comparison-print';
import {
  REGISTRY_ROWS,
  type RegistryCell,
  registryCell,
  registrySourceLine,
} from './comparison-registry';
import { safetyRowViews } from './comparison-safety';
import { type ExtractedRow, extractRows } from './comparison-sections';
import {
  COMPARISON_NOTICE,
  COMPARISON_NOTICE_SHORT,
  type CompareItem,
  chooseDocuments,
  columnViews,
  type DocumentState,
  MAX_DRUGS,
  MIN_DRUGS,
  quoteRowViews,
  sectionRowViews,
} from './comparison-view';
import '@/styles/drug-comparison.css';
import './drug-comparison-ux.css';

const QUICK_PAIR_CANDIDATES: readonly (readonly [string, string])[] = [
  ['Ибупрофен', 'Нимесулид'],
  ['Омепразол', 'Пантопразол'],
  ['Амоксициллин', 'Азитромицин'],
  ['Эналаприл', 'Лозартан'],
];

function todayText(): string {
  return new Date().toLocaleDateString('ru-RU');
}

/**
 * «Сравнение препаратов»: 2–4 drugs in columns, registry rows and quoted instruction sections in
 * rows, statements matched across the instructions and marked «у обоих» / «у других совпадения нет». A
 * comparison of instruction texts, not a clinical recommendation: nothing is summarised, nothing is
 * called better or worse.
 */
export function DrugComparisonWorkspace(props: {
  readonly core: import('@localmed/contracts').MedicalCore | undefined;
  readonly initialNames: readonly string[];
  readonly initialDrugs: readonly string[];
  readonly onBack: () => void;
  readonly onContentChanged?: () => Promise<void>;
}): JSX.Element {
  const onContentChanged =
    props.onContentChanged ??
    (async () => {
      window.dispatchEvent(new Event(CONTENT_CHANGED_EVENT));
    });
  const [index] = createResource(loadComparisonIndex);
  const [interactionIndex] = createResource(() => loadInteractionIndex().catch(() => null));
  const [atc] = createResource(() => loadAtcNames().catch(() => null));
  const [items, setItems] = createSignal<readonly CompareItem[]>([]);
  const [unresolved, setUnresolved] = createSignal<readonly string[]>([]);
  const [query, setQuery] = createSignal('');
  const [candidates, setCandidates] = createSignal<readonly FoundDrug[]>([]);
  const [searching, setSearching] = createSignal(false);
  const [searchedQuery, setSearchedQuery] = createSignal('');
  const [resolving, setResolving] = createSignal(
    props.initialNames.length > 0 || props.initialDrugs.length > 0,
  );
  const [documents, setDocuments] = createSignal<ReadonlyMap<string, DocumentState>>(new Map());
  const [overrides, setOverrides] = createSignal<ReadonlyMap<string, string>>(new Map());
  const [onlyDifferences, setOnlyDifferences] = createSignal(false);
  const [pairs, setPairs] = createSignal<readonly PairView[]>([]);
  const [pairModules, setPairModules] = createSignal<readonly string[]>([]);
  const [pickerOpen, setPickerOpen] = createSignal(false);
  const recentDrugs = useRecentDrugs();

  const itemId = (drug: Pick<FoundDrug, 'slug' | 'product'>): string =>
    drug.product ? `${drug.slug}|${drug.product}` : drug.slug;
  const hasDrug = (drug: FoundDrug): boolean => items().some((item) => item.id === itemId(drug));
  const isRecentSelected = (drug: RecentDrugEntry): boolean =>
    Boolean(
      drug.slug &&
        items().some((item) => item.id === drug.slug || item.id.startsWith(`${drug.slug}|`)),
    );
  const availableRecentDrugs = createMemo(() =>
    recentDrugs().filter((drug) => !isRecentSelected(drug)),
  );

  const addDrug = (
    drug: FoundDrug,
    typed?: string,
    options?: { readonly record?: boolean },
  ): void => {
    const loaded = index();
    const card = loaded?.cardBySlug.get(drug.slug);
    if (!loaded || card === undefined) return;
    const name = displayDrugName(loaded.asset.cards[card]?.n ?? drug.slug);
    const label = joinProductAndSubstance(drug.product ?? null, name);
    if (options?.record !== false) {
      recordRecentDrug({
        name: drug.product ?? name,
        slug: drug.slug,
        product: drug.product,
      });
    }
    setItems((current) =>
      current.length >= MAX_DRUGS || current.some((item) => item.id === itemId(drug))
        ? current
        : [
            ...current,
            {
              id: itemId(drug),
              card,
              label,
              product: drug.product,
              typed:
                typed && typed.toLocaleLowerCase('ru-RU') !== label.toLocaleLowerCase('ru-RU')
                  ? typed
                  : undefined,
            },
          ],
    );
  };
  const pickRecent = (drug: RecentDrugEntry): void => {
    const loaded = index();
    if (drug.slug && loaded?.cardBySlug.has(drug.slug)) {
      addDrug({ slug: drug.slug, label: drug.name, product: drug.product ?? null });
      return;
    }
    void resolveDrugName(props.core, drug.name).then((found) => {
      if (found) addDrug(found);
      else setQuery(drug.name);
    });
  };
  const removeItem = (id: string): void => {
    setItems((current) => current.filter((item) => item.id !== id));
    setOverrides((current) => {
      const next = new Map(current);
      next.delete(id);
      return next;
    });
  };

  // The drugs the tool was opened with: exact drugs first, then typed names through the drug search.
  // Works as soon as the bundled comparison index loads (never stalls waiting for `core`).
  let initialized = false;
  createEffect(() => {
    const loaded = index();
    if (!loaded || initialized) return;
    initialized = true;
    const core = props.core;
    void (async () => {
      for (const value of props.initialDrugs) {
        const { slug, product } = decodeDrug(value);
        if (loaded.cardBySlug.has(slug)) {
          addDrug({ slug, product, label: slug }, undefined, { record: false });
        }
      }
      const missing: string[] = [];
      for (const name of props.initialNames) {
        const found = await resolveDrugName(core, name);
        if (found) addDrug(found, name, { record: false });
        else missing.push(name);
      }
      setUnresolved(missing);
      setResolving(false);
    })();
  });

  // The chosen drugs live in the address, so back from a drug screen, a tab round trip and a reload
  // bring them back. Only once the drugs the tool was opened with are resolved.
  createEffect(() => {
    if (resolving()) return;
    replaceToolUrl(
      '#/notes/drug-comparison',
      notesDrugComparisonPath(
        [],
        items().map((item) => item.id),
      ),
    );
  });

  // The drug search box: works immediately from the bundled comparison index even while modules load.
  createEffect(() => {
    const text = query().trim();
    const core = props.core;
    const loaded = index();
    if (text.length < 2 || !loaded) {
      setCandidates([]);
      setSearching(false);
      setSearchedQuery('');
      return;
    }
    setSearching(true);
    const handle = setTimeout(() => {
      void findDrugs(core, text)
        .then((found) => {
          if (untrack(() => query().trim()) !== text) return;
          setCandidates(found);
          setSearchedQuery(text);
        })
        .finally(() => {
          if (untrack(() => query().trim()) === text) setSearching(false);
        });
    }, 250);
    onCleanup(() => clearTimeout(handle));
  });

  const quickPairs = createMemo(() => {
    // Returning users need their recent choices, not a second index of example names.
    if (recentDrugs().length > 0 || items().length > 0) return [];
    const loaded = index();
    if (!loaded) return [];
    const wanted = new Set(
      QUICK_PAIR_CANDIDATES.flatMap((pair) => pair.map((name) => name.toLocaleLowerCase('ru-RU'))),
    );
    const cardByName = new Map<string, FoundDrug>();
    for (const card of loaded.asset.cards) {
      const normalized = card.n.toLocaleLowerCase('ru-RU').trim();
      if (wanted.delete(normalized)) {
        cardByName.set(normalized, {
          slug: card.s,
          label: displayDrugName(card.n),
          product: null,
        });
      }
      if (wanted.size === 0) break;
    }
    return QUICK_PAIR_CANDIDATES.flatMap(([firstName, secondName]) => {
      const first = cardByName.get(firstName.toLocaleLowerCase('ru-RU'));
      const second = cardByName.get(secondName.toLocaleLowerCase('ru-RU'));
      return first && second ? [{ first, second }] : [];
    });
  });

  const chosen = createMemo(() => {
    const loaded = index();
    return loaded
      ? chooseDocuments(loaded, items(), overrides())
      : new Map<string, string | null>();
  });

  // Installed instructions: read once per document; a reconnected core or a content change starts over.
  let requested = new Set<string>();
  const forgetDocuments = (): void => {
    requested = new Set();
    setDocuments(new Map());
  };
  createEffect(on(() => props.core, forgetDocuments, { defer: true }));
  createEffect(() => {
    const core = props.core;
    documents();
    if (!core) return;
    const generation = requested;
    for (const id of chosen().values()) {
      if (!id || generation.has(id)) continue;
      generation.add(id);
      setDocuments((current) => new Map(current).set(id, 'loading'));
      void core.getDocument(id).then((result) => {
        if (generation !== requested) return;
        setDocuments((current) =>
          new Map(current).set(id, result.ok ? { document: result.value } : 'missing'),
        );
      });
    }
  });
  window.addEventListener(CONTENT_CHANGED_EVENT, forgetDocuments);
  onCleanup(() => window.removeEventListener(CONTENT_CHANGED_EVENT, forgetDocuments));

  const columns = createMemo(() => {
    const loaded = index();
    return loaded ? columnViews(loaded, items(), chosen(), documents()) : [];
  });
  const readDocuments = createMemo(() => {
    const map = new Map<number, MedicalDocument>();
    for (const column of columns()) {
      const state = column.documentId ? documents().get(column.documentId) : undefined;
      if (column.state === 'ready' && state && typeof state === 'object') {
        map.set(column.position, state.document);
      }
    }
    return map;
  });
  // Extraction runs once per installed document.
  const extractedCache = new Map<MedicalDocument, ReadonlyMap<string, ExtractedRow>>();
  const extracted = createMemo(() => {
    const map = new Map<number, ReadonlyMap<string, ExtractedRow>>();
    for (const [position, document] of readDocuments()) {
      let rows = extractedCache.get(document);
      if (!rows) {
        rows = extractRows(document);
        extractedCache.set(document, rows);
      }
      map.set(position, rows);
    }
    return map;
  });
  const ownNames = createMemo(() => {
    const loaded = index();
    const map = new Map<number, readonly string[]>();
    for (const column of columns()) {
      const card = loaded?.asset.cards[column.item.card];
      map.set(
        column.position,
        [card?.n, column.item.product, column.tradeName].filter(
          (name): name is string => typeof name === 'string' && name !== '',
        ),
      );
    }
    return map;
  });
  const sectionRows = createMemo(() => sectionRowViews(columns(), extracted(), ownNames()));
  const quoteRows = createMemo(() => quoteRowViews(columns(), readDocuments()));
  const safetyRows = createMemo(() => safetyRowViews(columns(), readDocuments()));
  const registry = createMemo(() => {
    const loaded = index();
    if (!loaded) return [];
    const catalog = atc() ?? null;
    return REGISTRY_ROWS.map((spec) => ({
      spec,
      cells: columns().map((column): RegistryCell => {
        const card = loaded.asset.cards[column.item.card];
        return card
          ? registryCell(spec.id, card, loaded.asset, catalog)
          : { lines: ['В реестре не указано'], more: [], empty: true };
      }),
    }));
  });
  const registrySource = createMemo(() => {
    const loaded = index();
    return loaded ? registrySourceLine(loaded.asset, atc() ?? null) : '';
  });
  /** The instruction modules the columns need and the device does not have: one offer for each. */
  const missingModules = createMemo(() => [
    ...new Set([
      ...columns().flatMap((column) =>
        column.state === 'not-installed' && column.moduleId ? [column.moduleId] : [],
      ),
      ...pairModules(),
    ]),
  ]);

  // The same substances for the interaction panel (one per substance).
  const interactionItems = createMemo<readonly DrugItem[]>(() => {
    const loaded = interactionIndex();
    if (!loaded) return [];
    const seen = new Set<string>();
    const list: DrugItem[] = [];
    for (const item of items()) {
      const slug = item.id.split('|')[0] ?? item.id;
      const card = loaded.cardBySlug.get(slug);
      if (card === undefined || seen.has(slug)) continue;
      seen.add(slug);
      list.push({
        id: slug,
        kind: 'drug',
        card,
        label: displayDrugName(index()?.asset.cards[item.card]?.n ?? slug),
      });
    }
    return list;
  });

  const printInteractions = (): readonly PrintPair[] => printPairs(pairs());
  const printModel = () =>
    printModelOf({
      columns: columns(),
      registry: registry(),
      quoteRows: quoteRows(),
      safetyRows: safetyRows(),
      sectionRows: sectionRows(),
      onlyDifferences: onlyDifferences(),
      interactions: printInteractions(),
      registrySource: registrySource(),
    });
  const printOut = (): void => {
    const html = renderComparisonPrintHtml(printModel(), todayText());
    if (!PrintManager.html(html, COMPARISON_PRINT_TITLE)) {
      toast.error('Не удалось открыть печать. Разрешите всплывающие окна для этого сайта.');
    }
  };
  const share = async (): Promise<void> => {
    const text = comparisonShareText(printModel());
    try {
      if ('share' in navigator && typeof navigator.share === 'function') {
        await navigator.share({ title: COMPARISON_PRINT_TITLE, text });
        return;
      }
      await navigator.clipboard.writeText(text);
      toast.success('Текст скопирован.');
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === 'AbortError') return;
      toast.error('Не удалось поделиться текстом.');
    }
  };

  return (
    <section class="drug-comparison" aria-label="Сравнение препаратов">
      <Page
        hero={PAGE_HEROES.comparison}
        navigation={
          <NavBack
            class="drug-comparison__back knowledge-back-button"
            aria-label="Назад"
            onClick={props.onBack}
          />
        }
        title={<Heading depth={1}>Сравнение препаратов</Heading>}
        description="Двух–четырёх препаратов рядом"
        help={
          <>
            <p class="drug-comparison__notice-text" data-testid="comparison-notice">
              {COMPARISON_NOTICE_SHORT}
            </p>
            <p class="drug-comparison__help">
              Реестровые строки (МНН, группа АТХ, формы и дозировки, условия отпуска, ЖНВЛП, число
              регистраций) взяты из ЕСКЛП, ГРЛС и НСИ «АТХ» и подписаны источником.
            </p>
            <p class="drug-comparison__help">
              Разделы инструкций показаны дословно из установленных текстов. Каждый пункт
              (предложение или пункт списка) приводится к общему виду: регистр, знаки, окончания
              слов, название самого препарата не учитываются. Пункты с одинаковыми словами отмечены
              «у обоих», пункты, у которых совпадает не менее 60 % слов, показаны рядом с пометкой
              «формулировки различаются», а различающиеся слова и числа выделены. Остальные пункты
              отмечены «у других совпадения нет»: другая инструкция может говорить о том же иными
              словами — проверьте её раздел. Ничего не пересказывается и не оценивается.
            </p>
            <p class="drug-comparison__help">
              Для каждого препарата читается одна инструкция; где возможно, у всех препаратов
              берётся одна лекарственная форма. Если у вещества несколько препаратов, это инструкция
              одного из них: тексты других производителей могут отличаться. Другую инструкцию можно
              выбрать в заголовке столбца.
            </p>
          </>
        }
      />

      <section class="drug-comparison__picker" aria-label="Препараты для сравнения">
        <SearchField
          class="drug-comparison__search"
          label="Добавить препарат"
          placeholder="Препарат, МНН или код АТХ"
          value={query()}
          onInput={setQuery}
          onClear={() => {
            setQuery('');
            setCandidates([]);
            setSearchedQuery('');
            setSearching(false);
          }}
        />
        <Show
          when={
            items().length < MAX_DRUGS &&
            query().trim().length === 0 &&
            availableRecentDrugs().length > 0
          }
        >
          <RecentDrugsStrip
            drugs={availableRecentDrugs()}
            onSelect={pickRecent}
            disabled={!index()}
            data-testid={
              items().length < MIN_DRUGS
                ? 'comparison-recent-drugs'
                : 'comparison-picker-recent-drugs'
            }
          />
        </Show>
        <Show when={index.loading}>
          <p class="drug-comparison__status" role="status" data-testid="comparison-index-loading">
            <AsciiSpinner class="drug-comparison__status-spinner" />
            Загружаем справочник препаратов…
          </p>
        </Show>
        <Show when={!index.loading && !props.core}>
          <p class="drug-comparison__status" role="status" data-testid="comparison-core-loading">
            <AsciiSpinner class="drug-comparison__status-spinner" />
            Подключаем базу инструкций — выбор и реестровые свойства уже доступны.
          </p>
        </Show>
        <Show when={index() && candidates().length > 0}>
          <ComparisonDrugRows
            index={index() as NonNullable<ReturnType<typeof index>>}
            names={atc() ?? null}
            drugs={candidates()}
            label="Найденные препараты"
            chosen={hasDrug}
            full={items().length >= MAX_DRUGS}
            onPick={(drug) => {
              addDrug(drug);
              setQuery('');
              setCandidates([]);
              setSearchedQuery('');
              setSearching(false);
            }}
          />
        </Show>
        <Show when={query().trim().length >= 2 && searching() && candidates().length === 0}>
          <p class="drug-comparison__status" role="status">
            <AsciiSpinner class="drug-comparison__status-spinner" />
            Ищем препараты…
          </p>
        </Show>
        <Show
          when={
            query().trim().length >= 2 &&
            !searching() &&
            searchedQuery() === query().trim() &&
            candidates().length === 0 &&
            !index.loading
          }
        >
          <p class="drug-comparison__hint" role="status">
            Ничего не найдено по запросу «{query().trim()}». Попробуйте МНН, торговое название или
            код АТХ.
          </p>
        </Show>
      </section>

      <Show when={items().length > 0 || unresolved().length > 0 || resolving()}>
        <ul class="drug-comparison__items" aria-label="Выбранные препараты">
          <For each={items()}>
            {(item) => (
              <li class="drug-comparison__item" data-testid="comparison-item">
                <span class="drug-comparison__item-name">{item.label}</span>
                <Show when={item.typed}>
                  {(typed) => (
                    <span class="drug-comparison__item-typed">по запросу «{typed()}»</span>
                  )}
                </Show>
                <button
                  type="button"
                  class="drug-comparison__item-remove"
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
              <li class="drug-comparison__item drug-comparison__item--missing">
                <span class="drug-comparison__item-name">Не найден: «{name}»</span>
                <button
                  type="button"
                  class="drug-comparison__item-remove"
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
            <li class="drug-comparison__item drug-comparison__item--busy" role="status">
              Ищем препараты…
            </li>
          </Show>
        </ul>
      </Show>
      <Show when={items().length >= MAX_DRUGS}>
        <p class="drug-comparison__hint">Достигнут предел в {MAX_DRUGS} препарата.</p>
      </Show>
      <Show when={index.error}>
        <p class="drug-comparison__hint" role="alert">
          Указатель сравнения не загрузился. Перезапустите приложение.
        </p>
      </Show>

      <Show
        when={items().length >= MIN_DRUGS}
        fallback={
          <Show when={!resolving()}>
            <div class="drug-comparison__starter" data-testid="comparison-empty">
              <EmptyState
                class="drug-comparison__empty-state"
                glyph="pill"
                title={
                  items().length === 0
                    ? 'Выберите 2–4 препарата для сравнения'
                    : 'Добавьте ещё один препарат'
                }
                text={
                  items().length === 0
                    ? 'Формы, дозировки, условия отпуска, взаимодействия и разделы официальных инструкций рядом.'
                    : `Можно добавить ещё до ${MAX_DRUGS - items().length} препаратов или выбрать аналог из той же группы АТХ.`
                }
                actions={
                  <div class="drug-comparison__starter-stack">
                    <Show when={index()}>
                      <Button
                        type="button"
                        variant="primary"
                        class="drug-comparison__choose drug-comparison__choose--centered"
                        data-testid="comparison-choose"
                        icon={<AppGlyph name="plus" />}
                        onClick={() => setPickerOpen(true)}
                      >
                        {items().length === 0 ? 'Выбрать препарат' : 'Выбрать второй препарат'}
                      </Button>
                    </Show>
                    <Show
                      when={
                        items().length === 0 &&
                        recentDrugs().length === 0 &&
                        quickPairs().length > 0
                      }
                    >
                      <section
                        class="drug-comparison__examples drug-comparison__starter-divider"
                        aria-label="Примеры сравнения"
                      >
                        <span class="drug-comparison__examples-label">Примеры</span>
                        <div class="drug-comparison__examples-list">
                          <For each={quickPairs()}>
                            {(pair) => (
                              <button
                                type="button"
                                class="drug-comparison__example-chip"
                                onClick={() => {
                                  addDrug(pair.first);
                                  addDrug(pair.second);
                                }}
                              >
                                {pair.first.label} ↔ {pair.second.label}
                              </button>
                            )}
                          </For>
                        </div>
                      </section>
                    </Show>
                  </div>
                }
              />
            </div>
          </Show>
        }
      >
        <div class="drug-comparison__toolbar">
          <div class="drug-comparison__differences">
            <Switch
              checked={onlyDifferences()}
              onChange={setOnlyDifferences}
              aria-label="Показать только различия"
            />
            <span class="drug-comparison__differences-label">Показать только различия</span>
          </div>
          <div class="drug-comparison__actions-bar">
            <Button
              type="button"
              variant="secondary"
              icon={<AppGlyph name="printer" />}
              onClick={printOut}
            >
              Печать
            </Button>
            <Button
              type="button"
              variant="secondary"
              icon={<AppGlyph name="share" />}
              onClick={() => void share()}
            >
              Поделиться
            </Button>
          </div>
        </div>

        <Show when={missingModules().length > 0}>
          <section class="drug-comparison__offers paper-card" aria-label="Инструкции для чтения">
            <p class="drug-comparison__offers-text">
              Тексты этих инструкций ещё не скачаны: разделы инструкций можно прочитать и сравнить
              только из установленных текстов.
            </p>
            <For each={missingModules()}>
              {(moduleId) => (
                <InstructionDownloadOffer moduleId={moduleId} onContentChanged={onContentChanged} />
              )}
            </For>
          </section>
        </Show>

        <ComparisonMatrix
          columns={columns()}
          registry={registry()}
          registrySource={registrySource()}
          quoteRows={quoteRows()}
          safetyRows={safetyRows()}
          onRemove={removeItem}
          onChoose={(id, documentId) =>
            setOverrides((current) => new Map(current).set(id, documentId))
          }
        />
        <ComparisonSections
          rows={sectionRows()}
          columns={columns()}
          onlyDifferences={onlyDifferences()}
        />

        <Show when={interactionItems().length >= 2}>
          <section
            class="drug-comparison__interactions"
            aria-label="Взаимодействие между препаратами"
          >
            <h3 class="drug-comparison__group">Взаимодействие между этими препаратами</h3>
            <p class="drug-comparison__group-source">
              Предложения из официальных инструкций, где один препарат упоминает другой (поиск по
              текстам, как в инструменте «Взаимодействие препаратов»).
            </p>
            <InteractionPairsPanel
              core={props.core}
              items={interactionItems()}
              onContentChanged={onContentChanged}
              actions={false}
              onPairs={setPairs}
              offers={false}
              onMissingModules={setPairModules}
            />
          </section>
        </Show>
        <ComparisonSources columns={columns()} />
        <p class="drug-comparison__footnote">{COMPARISON_NOTICE}</p>
      </Show>
      <Show when={index()}>
        {(loaded) => (
          <ComparisonDrugPicker
            open={pickerOpen()}
            core={props.core}
            index={loaded()}
            names={atc() ?? null}
            chosenCards={items().map((item) => item.card)}
            chosen={hasDrug}
            full={items().length >= MAX_DRUGS}
            onPick={(drug) => {
              addDrug(drug);
              setPickerOpen(false);
            }}
            onClose={() => setPickerOpen(false)}
          />
        )}
      </Show>
    </section>
  );
}
