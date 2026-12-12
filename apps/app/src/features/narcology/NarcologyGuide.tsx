import { createMemo, createSignal, For, type JSX, lazy, Show, Suspense } from 'solid-js';
import { createDebouncedValue } from '@/components/debounced-value';
import { HelpSources } from '@/components/HelpSources';
import { OverlayDialog } from '@/components/OverlayDialog';
import { SkeletonLines } from '@/components/PageSkeleton';
import { SearchField } from '@/components/SearchField';
import { BriefLinkedText } from '@/features/medications/codebook/BriefLinkedText';
import { StructureFormula } from '@/features/medications/compounds/StructureFormula';
import { Course } from '@/features/narcology/Course';
import { articleSources, type Substance, sectionsFor } from '@/features/narcology/clinicalGuide';
import { molecules } from '@/features/narcology/molecules';
import { references } from '@/features/narcology/sources';
import { classes, routes } from '@/features/narcology/substances';
import { openDocumentOverlay } from '@/state/document-navigation';
import '@/features/narcology/narcology.css';

const Study = lazy(() =>
  import('@/features/medications/flashcards/MedicationFlashcardsView').then((m) => ({
    default: m.MedicationFlashcardsView,
  })),
);

function Article(props: { readonly item: Substance }): JSX.Element {
  const [forms, setForms] = createSignal(false);
  const item = props.item;
  const molecule = item.cid && molecules[item.cid];
  return (
    <div class="narco">
      <div class="narco__intro">
        <div class="narco__body">
          <span class="narco__meta">{classes[item.group]}</span>
          <Show when={item.aliases}>
            <strong class="narco__label">{item.aliases}</strong>
          </Show>
          <Show
            when={molecule}
            fallback={<span class="narco__meta">Состав различается, единой формулы нет</span>}
          >
            {(mol) => (
              <span class="narco__formula">
                {item.representative && `${item.representative} · `}
                {mol().formula.replace(/\d/gu, (n) => String.fromCharCode(0x2080 + Number(n)))}
              </span>
            )}
          </Show>
        </div>
        <Show when={molecule}>
          {(mol) => (
            <StructureFormula
              smiles={mol().smiles}
              label={`Структура · ${item.representative ?? item.name}`}
              size="large"
              class="narco__molecule"
            />
          )}
        </Show>
      </div>
      <BriefLinkedText text={item.note} />
      <button type="button" class="narco__row" onClick={() => setForms(true)}>
        <span class="narco__body">
          Формы и пути поступления
          <span class="narco__meta">{item.routes.map((code) => routes[code][0]).join(' · ')}</span>
        </span>
        <span aria-hidden="true" class="narco__arrow">
          ›
        </span>
      </button>
      <Course item={item} />
      <button type="button" class="narco__row" onClick={() => openDocumentOverlay('kr.rf.888_1')}>
        КР · Острая интоксикация
        <span aria-hidden="true" class="narco__arrow">
          ›
        </span>
      </button>
      <div class="narco__sources">
        <HelpSources sources={articleSources(item)} />
      </div>
      <OverlayDialog
        title="Пути поступления"
        subtitle={item.name}
        open={forms()}
        onClose={() => setForms(false)}
      >
        <div class="narco">
          <For each={item.routes}>
            {(code) => (
              <section class="narco__body">
                <strong class="narco__label">{routes[code][0]}</strong>
                <BriefLinkedText text={routes[code][1]} />
              </section>
            )}
          </For>
        </div>
      </OverlayDialog>
    </div>
  );
}
const guidelines = [
  ['784_1', 'Отмена алкоголя'],
  ['590_2', 'Отмена с делирием'],
  ['888_1', 'Острая интоксикация'],
  ['32_2', 'Отмена других ПАВ'],
  ['817_1', 'Психотические расстройства'],
] as const;
export default function NarcologyGuide(): JSX.Element {
  const [review, setReview] = createSignal(false);
  const [query, setQuery] = createSignal('');
  const needle = createDebouncedValue(query, 120);
  const groups = createMemo(() => sectionsFor(needle()));
  const [item, setItem] = createSignal<Substance>();
  return (
    <div class="narco">
      <details class="narco__section">
        <summary class="narco__summary">Основы наркологии</summary>
        <div class="narco__body">
          <BriefLinkedText text="Интоксикация возникает после поступления вещества. Сначала оцените угрозу дыханию и кровообращению. Токсидром — сочетание признаков, которое помогает предположить класс вещества. При смешанном отравлении картина меняется." />
          <BriefLinkedText text="Синдром отмены возникает после прекращения или снижения регулярного употребления. Для оценки зависимости важны тяга, потеря контроля и продолжение употребления вопреки вреду. Толерантность и физическая зависимость сами по себе не определяют диагноз." />
          <BriefLinkedText text="Единого срока формирования зависимости нет. В анамнезе уточняют частоту, путь поступления, рост дозы, эпизоды отмены и последствия. Срок обнаружения в моче не показывает тяжесть интоксикации." />
          <For each={guidelines}>
            {([id, name]) => (
              <button
                class="narco__row"
                type="button"
                onClick={() => openDocumentOverlay(`kr.rf.${id}`)}
              >
                КР · {name}
                <span class="narco__arrow" aria-hidden="true">
                  ›
                </span>
              </button>
            )}
          </For>
          <HelpSources sources={[references.cl, references.tox, references.wd, references.time]} />
        </div>
      </details>
      <SearchField
        value={query()}
        onInput={setQuery}
        label="Поиск по веществам"
        hideLabel
        placeholder="Вещество, класс или кличка"
      />
      <div class="narco__groups">
        <For
          each={groups()}
          fallback={<span class="narco__meta">Нет совпадений. Попробуйте другое название.</span>}
        >
          {(group) => (
            <details class="narco__section" open={Boolean(needle().trim())}>
              <summary class="narco__summary">
                {group.label} <span class="narco__count">{group.rows.length}</span>
              </summary>
              <For each={group.rows}>
                {(row) => (
                  <button type="button" class="narco__row" onClick={() => setItem(row)}>
                    {row.name}
                    <span class="narco__arrow" aria-hidden="true">
                      ›
                    </span>
                  </button>
                )}
              </For>
            </details>
          )}
        </For>
      </div>
      <button type="button" class="narco__row" onClick={() => setReview(true)}>
        Карточки для повторения
        <span class="narco__arrow" aria-hidden="true">
          ›
        </span>
      </button>
      <OverlayDialog
        open={review()}
        title="Карточки · Наркология"
        closeAs="back"
        onClose={() => setReview(false)}
      >
        <Show when={review()}>
          <Suspense fallback={<SkeletonLines label="Загружаем карточки" />}>
            <Study products={[]} clinicalOnly />
          </Suspense>
        </Show>
      </OverlayDialog>
      <OverlayDialog
        open={!!item()}
        title={item()?.name ?? ''}
        closeAs="back"
        class="narco-dialog"
        onClose={() => setItem(undefined)}
      >
        <Show when={item()} keyed>
          {(value) => <Article item={value} />}
        </Show>
      </OverlayDialog>
    </div>
  );
}
