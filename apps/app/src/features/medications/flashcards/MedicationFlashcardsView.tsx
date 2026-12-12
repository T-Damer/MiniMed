import { createMemo, createSignal, For, type JSX, Show } from 'solid-js';
import { AppGlyph } from '@/components/AppGlyph';
import { SearchField } from '@/components/SearchField';
import { SegmentedControl } from '@/components/SegmentedControl';
import { displayDrugName } from '@/features/medications/drug-screen';
import {
  advanceFlashcardSession,
  buildCustomFlashcardDeck,
  buildUserCollectionDecks,
  createFlashcardSession,
  type FlashcardSessionState,
  type FlashcardStudyDirection,
  type MedicationFlashcard,
  type MedicationFlashcardDeck,
  READY_FLASHCARD_DECKS,
} from '@/features/medications/flashcards/medication-flashcards';
import { NarcologyReview } from '@/features/medications/flashcards/NarcologyReview';
import { narcologyDecks } from '@/features/medications/flashcards/narcology';
import { openMedicationCatalogSearch } from '@/features/medications/medication-navigation';
import type { MedicationProduct } from '@/features/medications/medication-record';
import { normalizeInnLookupKey } from '@/features/medications/pharmacology/drug-pharmacology-schema';
import { pluralRu } from '@/i18n/labels';
import { openDocumentOverlay } from '@/state/document-navigation';
import { itemCollections } from '@/state/item-collections';

import '@/features/medications/flashcards/medication-flashcards.css';

export function MedicationFlashcardsView(props: {
  readonly clinicalOnly?: boolean;
  readonly products: readonly MedicationProduct[];
  readonly onOpenProduct?: ((product: MedicationProduct) => void) | undefined;
}): JSX.Element {
  const userDecks = createMemo(() => buildUserCollectionDecks(itemCollections(), props.products));
  const [activeDeck, setActiveDeck] = createSignal<MedicationFlashcardDeck | null>(null);
  const [session, setSession] = createSignal<FlashcardSessionState | null>(null);
  const [flipped, setFlipped] = createSignal(false);
  const [direction, setDirection] = createSignal<FlashcardStudyDirection>('drug-to-facts');

  // Custom selection from installed catalog
  const [customQuery, setCustomQuery] = createSignal('');
  const [selectedKeys, setSelectedKeys] = createSignal<readonly string[]>([]);

  const uniqueCatalogInns = createMemo(() => {
    const seen = new Set<string>();
    const rows: MedicationProduct[] = [];
    for (const product of props.products) {
      const key = (product.inn || product.tradeName).toLocaleLowerCase('ru-RU').trim();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      rows.push(product);
    }
    return rows;
  });

  const filteredCustomCandidates = createMemo(() => {
    const needle = customQuery().trim().toLocaleLowerCase('ru-RU');
    const all = uniqueCatalogInns();
    if (!needle) return all.slice(0, 18);
    return all
      .filter(
        (item) =>
          item.tradeName.toLocaleLowerCase('ru-RU').includes(needle) ||
          item.inn.toLocaleLowerCase('ru-RU').includes(needle),
      )
      .slice(0, 24);
  });

  const selectedProducts = createMemo(() => {
    const set = new Set(selectedKeys());
    return uniqueCatalogInns().filter((item) => set.has(item.registrationDocumentId));
  });

  const toggleCustomPick = (id: string): void => {
    setSelectedKeys((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const startDeck = (deck: MedicationFlashcardDeck): void => {
    if (deck.cards.length === 0) return;
    setActiveDeck(deck);
    setSession(createFlashcardSession(deck.cards));
    setFlipped(false);
  };

  const clinical = () => activeDeck()?.kind === 'clinical';
  const currentCard = (): MedicationFlashcard | undefined => session()?.queue[0];

  const handleVerdict = (verdict: 'know' | 'repeat'): void => {
    const current = session();
    if (!current) return;
    setSession(advanceFlashcardSession(current, verdict));
    setFlipped(false);
  };

  const openCardInReference = (card: MedicationFlashcard): void => {
    if (card.documentId) {
      openDocumentOverlay(card.documentId);
      return;
    }
    const needle = normalizeInnLookupKey(card.lookupQuery);
    const match = props.products.find(
      (item) =>
        normalizeInnLookupKey(item.inn) === needle ||
        normalizeInnLookupKey(item.tradeName) === needle,
    );
    if (match && props.onOpenProduct) {
      props.onOpenProduct(match);
      return;
    }
    openMedicationCatalogSearch(card.lookupQuery);
  };

  const progressPct = (): number => {
    const current = session();
    if (!current || current.totalUnique === 0) return 0;
    return Math.round((current.knownIds.length / current.totalUnique) * 100);
  };

  return (
    <div class="med-flashcards" data-testid="medication-flashcards">
      <Show
        when={activeDeck() && session()}
        fallback={
          <>
            <For
              each={[
                { heading: 'Наборы по специальностям', decks: READY_FLASHCARD_DECKS },
                { heading: 'Наркология', decks: narcologyDecks },
              ].filter((group) => !props.clinicalOnly || group.decks === narcologyDecks)}
            >
              {(group) => (
                <section class="med-flashcards__section" aria-label={group.heading}>
                  <h2 class="med-flashcards__heading">{group.heading}</h2>
                  <div class="med-flashcards__decks">
                    <For each={group.decks}>
                      {(deck) => (
                        <button
                          type="button"
                          class="med-flashcards__deck"
                          data-testid={`flashcard-deck-${deck.id}`}
                          onClick={() => startDeck(deck)}
                        >
                          <div class="med-flashcards__deck-head">
                            <strong class="med-flashcards__deck-title">{deck.title}</strong>
                            <span class="med-flashcards__deck-count">
                              {deck.cards.length}{' '}
                              {pluralRu(deck.cards.length, 'карточка', 'карточки', 'карточек')}
                            </span>
                          </div>
                          <p class="med-flashcards__deck-sub">{deck.subtitle}</p>
                        </button>
                      )}
                    </For>
                  </div>
                  <Show when={group.decks === narcologyDecks}>
                    <NarcologyReview />
                  </Show>
                </section>
              )}
            </For>

            <Show when={!props.clinicalOnly && userDecks().length > 0}>
              <section class="med-flashcards__section" aria-label="Ваши наборы препаратов">
                <h2 class="med-flashcards__heading">Из ваших наборов и избранного</h2>
                <div class="med-flashcards__decks">
                  <For each={userDecks()}>
                    {(deck) => (
                      <button
                        type="button"
                        class="med-flashcards__deck"
                        onClick={() => startDeck(deck)}
                      >
                        <div class="med-flashcards__deck-head">
                          <strong class="med-flashcards__deck-title">{deck.title}</strong>
                          <span class="med-flashcards__deck-count">
                            {deck.cards.length}{' '}
                            {pluralRu(deck.cards.length, 'препарат', 'препарата', 'препаратов')}
                          </span>
                        </div>
                        <p class="med-flashcards__deck-sub">{deck.subtitle}</p>
                      </button>
                    )}
                  </For>
                </div>
              </section>
            </Show>

            <Show when={props.products.length > 0}>
              <section class="med-flashcards__custom-box" aria-label="Собрать набор для заучивания">
                <div class="med-flashcards__custom-head">
                  <h2 class="med-flashcards__heading">Собрать свой набор из базы</h2>
                  <Show when={selectedProducts().length > 0}>
                    <button
                      type="button"
                      class="med-flashcards__action med-flashcards__action--know"
                      onClick={() => startDeck(buildCustomFlashcardDeck(selectedProducts()))}
                    >
                      Учить ({selectedProducts().length})
                    </button>
                  </Show>
                </div>
                <SearchField
                  value={customQuery()}
                  onInput={setCustomQuery}
                  onClear={() => setCustomQuery('')}
                  label="Найти препарат для набора"
                  hideLabel
                  placeholder="Выберите препараты из базы (название или МНН)"
                />
                <div class="med-flashcards__custom-chips">
                  <For each={filteredCustomCandidates()}>
                    {(product) => {
                      const picked = () => selectedKeys().includes(product.registrationDocumentId);
                      return (
                        <button
                          type="button"
                          class="med-flashcards__pick-chip"
                          classList={{ 'med-flashcards__pick-chip--selected': picked() }}
                          aria-pressed={picked()}
                          onClick={() => toggleCustomPick(product.registrationDocumentId)}
                        >
                          {displayDrugName(product.inn || product.tradeName)}
                        </button>
                      );
                    }}
                  </For>
                </div>
              </section>
            </Show>
          </>
        }
      >
        <div class="med-flashcards__stage">
          <div class="med-flashcards__topbar">
            <button
              type="button"
              class="med-flashcards__back-btn"
              onClick={() => {
                setActiveDeck(null);
                setSession(null);
                setFlipped(false);
              }}
            >
              <AppGlyph name="arrow-left" class="med-flashcards__btn-icon" />
              Все пачки
            </button>
            <span class="med-flashcards__progress-meta">
              {activeDeck()?.title} · {session()?.knownIds.length ?? 0} из{' '}
              {session()?.totalUnique ?? 0}
            </span>
          </div>

          <SegmentedControl<FlashcardStudyDirection>
            label="Направление карточек"
            value={direction()}
            onChange={(next) => {
              setDirection(next);
              setFlipped(false);
            }}
            options={[
              {
                value: 'drug-to-facts',
                label: clinical() ? 'Тема → разбор' : 'Препарат → свойства',
              },
              {
                value: 'facts-to-drug',
                label: clinical() ? 'Случай → тема' : 'Свойства → препарат',
              },
            ]}
          />

          <div class="med-flashcards__progress-track" aria-hidden="true">
            <div class="med-flashcards__progress-fill" style={{ width: `${progressPct()}%` }} />
          </div>

          <Show
            when={currentCard()}
            fallback={
              <div class="med-flashcards__done" data-testid="flashcards-complete">
                <h3 class="med-flashcards__done-title">Пачка пройдена</h3>
                <p class="med-flashcards__done-stats">
                  Изучено {session()?.totalUnique ?? 0}{' '}
                  {pluralRu(session()?.totalUnique ?? 0, 'карточка', 'карточки', 'карточек')} ·
                  повторений: {session()?.repeatCount ?? 0}
                </p>
                <div class="med-flashcards__controls">
                  <button
                    type="button"
                    class="med-flashcards__action"
                    onClick={() => {
                      const deck = activeDeck();
                      if (deck) startDeck(deck);
                    }}
                  >
                    Пройти ещё раз
                  </button>
                  <button
                    type="button"
                    class="med-flashcards__action med-flashcards__action--know"
                    onClick={() => {
                      setActiveDeck(null);
                      setSession(null);
                    }}
                  >
                    Выбрать другую пачку
                  </button>
                </div>
              </div>
            }
          >
            {(card) => (
              <>
                <button
                  type="button"
                  class="med-flashcards__card"
                  classList={{ 'med-flashcards__card--flipped': flipped() }}
                  data-testid="flashcard-active"
                  aria-pressed={flipped()}
                  onClick={() => setFlipped((value) => !value)}
                >
                  <span class="med-flashcards__card-side">
                    <span>{flipped() ? 'Ответ' : 'Вопрос'}</span>
                    <span>
                      {flipped() ? 'Нажмите, чтобы скрыть' : 'Нажмите, чтобы перевернуть'}
                    </span>
                  </span>

                  <Show
                    when={!flipped()}
                    fallback={
                      <>
                        <h3 class="med-flashcards__card-title">{card().title}</h3>
                        <p class="med-flashcards__card-sub">{card().subtitle}</p>
                        <dl class="med-flashcards__facts">
                          <For each={card().facts}>
                            {(fact) => (
                              <div class="med-flashcards__fact">
                                <dt class="med-flashcards__fact-label">{fact.label}</dt>
                                <dd class="med-flashcards__fact-value">{fact.value}</dd>
                              </div>
                            )}
                          </For>
                        </dl>
                      </>
                    }
                  >
                    <Show
                      when={direction() === 'drug-to-facts'}
                      fallback={<p class="med-flashcards__clue">{card().promptClue}</p>}
                    >
                      <h3 class="med-flashcards__card-title">{card().title}</h3>
                      <p class="med-flashcards__card-sub">{card().subtitle}</p>
                      <p class="med-flashcards__hint">
                        {clinical()
                          ? 'Назовите отличительные признаки и первоочередные действия.'
                          : 'Вспомните механизм/рецепторы, ключевые эффекты, дозировки и главные риски.'}
                      </p>
                    </Show>
                  </Show>
                </button>

                <div class="med-flashcards__controls">
                  <Show
                    when={flipped()}
                    fallback={
                      <button
                        type="button"
                        class="med-flashcards__action med-flashcards__action--know med-flashcards__action--wide"
                        onClick={() => setFlipped(true)}
                      >
                        Показать ответ
                      </button>
                    }
                  >
                    <button
                      type="button"
                      class="med-flashcards__action med-flashcards__action--repeat"
                      data-testid="flashcard-repeat"
                      onClick={() => handleVerdict('repeat')}
                    >
                      Повторить позже
                    </button>
                    <button
                      type="button"
                      class="med-flashcards__action med-flashcards__action--know"
                      data-testid="flashcard-know"
                      onClick={() => handleVerdict('know')}
                    >
                      Знаю
                    </button>
                  </Show>
                  <button
                    type="button"
                    class="med-flashcards__action med-flashcards__action--wide"
                    onClick={() => openCardInReference(card())}
                  >
                    <AppGlyph name="arrow-square-out" class="med-flashcards__btn-icon" />
                    {clinical()
                      ? 'Открыть клинические рекомендации'
                      : 'Открыть препарат в справочнике'}
                  </button>
                </div>
              </>
            )}
          </Show>
        </div>
      </Show>
    </div>
  );
}
