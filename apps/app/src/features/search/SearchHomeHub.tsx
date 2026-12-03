import { batch, createSignal, For, type JSX, onCleanup, onMount, Show } from 'solid-js';

import { AppGlyph, type AppGlyphName } from '@/components/AppGlyph';
import { OverlayDialog } from '@/components/OverlayDialog';
import { ECG_PHOTO_CALIPER_ID } from '@/features/calculators/calculator-registry';
import { UNIT_CONVERSION_SCHEMA } from '@/features/calculators/unit-conversion-schema';
import { DRUG_COMPARISON_TOOL } from '@/features/drug-comparison/drug-comparison-tool';
import { DRUG_INTERACTION_TOOL } from '@/features/drug-interactions/drug-interaction-tool';
import { MEDICATION_ATC_HASH } from '@/features/medications/medication-routing';
import { readStoredUnreadCount } from '@/features/news/news-storage';
import {
  diariesPath,
  notesFormsPath,
  notesPatientsPath,
  notesTemplatesPath,
  notesWorksheetsPath,
} from '@/features/notes/notes-routing';
import { PRESCRIPTION_TOOL } from '@/features/prescription/prescription-tool';
import { knowledgeBaseCountBadge, newsUnreadBadge } from '@/features/search/home-hub';
import type { SearchScope } from '@/features/search/ScopedMedicalCore';
import { SearchSectionsOverview } from '@/features/search/SearchSectionsOverview';
import type { SectionWaitMark } from '@/features/search/search-section-gate';
import type { SectionOverviewRow, SectionShortcutRow } from '@/features/search/sections-overview';
import { SKIN_PHOTO_TOOL } from '@/features/skin/skin-tool';
import { VACCINATION_TOOL } from '@/features/vaccination/vaccination-tool';
import { experimentalModulesEnabled } from '@/state/experimental-modules';

import './search-home-hub.css';

export type HomeHubGroupId = 'patients' | 'medications' | 'analog' | 'calendars';

export interface HomeHubSheetItem {
  readonly id: string;
  readonly icon: AppGlyphName;
  readonly title: string;
  readonly description: string;
  readonly href?: string;
  readonly run?: () => void;
}

interface HomeCardChip {
  readonly id: string;
  readonly label: string;
  readonly icon: AppGlyphName;
  readonly href?: string;
  readonly run?: () => void;
}

export interface HomeHubGroupSheet {
  readonly id: HomeHubGroupId;
  readonly title: string;
  readonly items: readonly HomeHubSheetItem[];
}

const PATIENT_HUB_ACTIONS: readonly HomeHubSheetItem[] = [
  {
    id: 'patients',
    icon: 'users',
    title: 'Карточки пациентов',
    description: 'Визиты, анамнез, динамика показателей и защищённое хранилище',
    href: notesPatientsPath(),
  },
  {
    id: 'diaries',
    icon: 'heartbeat',
    title: 'Дневники пациентов',
    description: 'Самочувствие и приём терапии между визитами',
    href: diariesPath(),
  },
  {
    id: 'templates',
    icon: 'notepad',
    title: 'Свои опросники и шаблоны',
    description: 'Конструктор бланков осмотра и личных анкет',
    href: notesTemplatesPath(),
  },
  {
    id: 'worksheets',
    icon: 'notepad',
    title: 'Заполненные анкеты',
    description: 'Сохранённые рабочие листы и опросники по пациентам',
    href: notesWorksheetsPath(),
  },
  {
    id: 'forms',
    icon: 'file-text',
    title: 'Официальные формы и бланки',
    description: 'Бланки Минздрава с автоподстановкой данных пациента',
    href: notesFormsPath(),
  },
];

function HomeHubChip(props: { readonly chip: HomeCardChip }): JSX.Element {
  return (
    <Show
      when={props.chip.href}
      fallback={
        <button
          type="button"
          class="search-home-hub__chip"
          onClick={(event) => {
            event.stopPropagation();
            props.chip.run?.();
          }}
        >
          <AppGlyph name={props.chip.icon} class="search-home-hub__chip-icon" />
          <span class="search-home-hub__chip-label">{props.chip.label}</span>
        </button>
      }
    >
      {(href) => (
        <a
          class="search-home-hub__chip"
          href={href()}
          onClick={(event) => {
            event.stopPropagation();
          }}
        >
          <AppGlyph name={props.chip.icon} class="search-home-hub__chip-icon" />
          <span class="search-home-hub__chip-label">{props.chip.label}</span>
        </a>
      )}
    </Show>
  );
}

/** Builds the modal sheet definition (title + items) for each grouped card on the Home screen. */
export function buildHomeHubGroupSheet(
  groupId: HomeHubGroupId,
  options: {
    readonly experimentalEnabled: boolean;
    readonly onSelectSection: (scope: SearchScope) => void;
    readonly onStartConversation: () => void;
  },
): HomeHubGroupSheet {
  switch (groupId) {
    case 'patients':
      return {
        id: 'patients',
        title: 'Пациенты и формы',
        items: PATIENT_HUB_ACTIONS,
      };
    case 'medications':
      return {
        id: 'medications',
        title: 'Препараты',
        items: [
          {
            id: 'prescription',
            icon: 'prescription',
            title: 'Дозы и рецепт',
            description: 'Расчёт доз, курсов и выписка рецепта',
            href: PRESCRIPTION_TOOL.href,
          },
          {
            id: 'comparison',
            icon: 'scales',
            title: 'Сравнение препаратов',
            description: 'Сопоставление состава, доз и показаний',
            href: DRUG_COMPARISON_TOOL.href,
          },
          {
            id: 'interactions',
            icon: 'warning',
            title: 'Взаимодействие',
            description: 'Проверка совместимости назначенных препаратов',
            href: DRUG_INTERACTION_TOOL.href,
          },
          {
            id: 'atc',
            icon: 'list-bullets',
            title: 'Классификация АТХ',
            description: 'Дерево групп и препаратов по коду АТХ',
            href: MEDICATION_ATC_HASH,
          },
        ],
      };
    case 'analog':
      return {
        id: 'analog',
        title: 'Аналоговое',
        items: [
          {
            id: 'conversation',
            icon: 'microphone',
            title: 'Запись беседы',
            description: 'Диктофон приёма, расшифровка и подстановка в формы',
            run: options.onStartConversation,
          },
          {
            id: 'ecg-photo',
            icon: 'heartbeat',
            title: 'ЭКГ по фото',
            description: 'Интервалы RR, PR, QRS, QT и QTc по снимку',
            href: `#/calculators/${ECG_PHOTO_CALIPER_ID}`,
          },
          ...(options.experimentalEnabled
            ? [
                {
                  id: 'skin-photo',
                  icon: 'camera' as const,
                  title: 'Анализ по фото',
                  description: 'Оценка снимков кожи на устройстве',
                  href: SKIN_PHOTO_TOOL.href,
                },
              ]
            : []),
        ],
      };
    case 'calendars':
      return {
        id: 'calendars',
        title: 'Календари и нормы',
        items: [
          {
            id: 'vaccination',
            icon: 'calendar-check',
            title: 'Календарь прививок',
            description: 'Национальный календарь и график вакцинации',
            href: VACCINATION_TOOL.href,
          },
          {
            id: 'unit-conversion',
            icon: 'sliders-horizontal',
            title: 'Единицы и нормы',
            description: 'Перевод единиц массы, длины и объёма',
            href: `#/calculators/${encodeURIComponent(UNIT_CONVERSION_SCHEMA.slug)}`,
          },
          {
            id: 'legal',
            icon: 'books',
            title: 'Приказы Минздрава',
            description: 'Порядки, стандарты и действующие приказы',
            run: () => options.onSelectSection('legal'),
          },
        ],
      };
  }
}

/**
 * Direct feature cards on the idle Home screen: Knowledge Base, Patients, News, plus direct
 * first-class cards for Calculators, Questionnaires, Medications (doses/comparison/prescription),
 * Analog capture (conversation recording/photo analysis/ECG), Forms, Calendars & Norms, and
 * CT/MRI viewer (owner 2026-12-02). Hides automatically once a query or section is active.
 */
export function SearchHomeHub(props: {
  readonly totalDocuments: number;
  readonly sectionRows: readonly SectionOverviewRow[];
  readonly sectionShortcuts: readonly SectionShortcutRow[];
  readonly sectionLocked: (scope: SearchScope) => boolean;
  readonly sectionWaitMark: SectionWaitMark;
  readonly onSelectSection: (scope: SearchScope) => void;
  readonly onOpenImaging: () => void;
  readonly onStartConversation: () => void;
}): JSX.Element {
  const [knowledgeOpen, setKnowledgeOpen] = createSignal(false);
  const [activeGroup, setActiveGroup] = createSignal<HomeHubGroupId | null>(null);
  // Keeps the dialog title and items stable while OverlayDialog plays its exit animation.
  const [displayedGroup, setDisplayedGroup] = createSignal<HomeHubGroupId>('patients');
  const [unreadNews, setUnreadNews] = createSignal(readStoredUnreadCount());

  onMount(() => {
    const refreshUnread = (): void => {
      setUnreadNews(readStoredUnreadCount());
    };
    window.addEventListener('storage', refreshUnread);
    window.addEventListener('focus', refreshUnread);
    onCleanup(() => {
      window.removeEventListener('storage', refreshUnread);
      window.removeEventListener('focus', refreshUnread);
    });
  });

  const openGroup = (groupId: HomeHubGroupId): void => {
    batch(() => {
      setDisplayedGroup(groupId);
      setActiveGroup(groupId);
    });
  };

  const activateSheetItem = (item: HomeHubSheetItem): void => {
    setActiveGroup(null);
    if (item.href) {
      window.location.hash = item.href;
      return;
    }
    item.run?.();
  };

  const displayedSheet = (): HomeHubGroupSheet =>
    buildHomeHubGroupSheet(displayedGroup(), {
      experimentalEnabled: experimentalModulesEnabled(),
      onSelectSection: props.onSelectSection,
      onStartConversation: props.onStartConversation,
    });

  const unreadBadge = () => newsUnreadBadge(unreadNews());

  const medicationChips: readonly HomeCardChip[] = [
    {
      id: 'prescription',
      label: 'Дозы и рецепт',
      icon: 'prescription',
      href: PRESCRIPTION_TOOL.href,
    },
    { id: 'comparison', label: 'Сравнение', icon: 'scales', href: DRUG_COMPARISON_TOOL.href },
    {
      id: 'interactions',
      label: 'Взаимодействие',
      icon: 'warning',
      href: DRUG_INTERACTION_TOOL.href,
    },
    { id: 'atc', label: 'АТХ', icon: 'list-bullets', href: MEDICATION_ATC_HASH },
  ];

  const analogChips = (): readonly HomeCardChip[] => [
    {
      id: 'conversation',
      label: 'Запись беседы',
      icon: 'microphone',
      run: () => props.onStartConversation(),
    },
    {
      id: 'ecg-photo',
      label: 'ЭКГ по фото',
      icon: 'heartbeat',
      href: `#/calculators/${ECG_PHOTO_CALIPER_ID}`,
    },
    ...(experimentalModulesEnabled()
      ? [
          {
            id: 'skin-photo',
            label: 'Анализ по фото',
            icon: 'camera' as const,
            href: SKIN_PHOTO_TOOL.href,
          },
        ]
      : []),
  ];

  const calendarNormsChips: readonly HomeCardChip[] = [
    { id: 'vaccination', label: 'Прививки', icon: 'calendar-check', href: VACCINATION_TOOL.href },
    {
      id: 'unit-conversion',
      label: 'Единицы и нормы',
      icon: 'sliders-horizontal',
      href: `#/calculators/${encodeURIComponent(UNIT_CONVERSION_SCHEMA.slug)}`,
    },
    {
      id: 'legal',
      label: 'Приказы',
      icon: 'books',
      run: () => props.onSelectSection('legal'),
    },
  ];

  return (
    <section class="search-home-hub" aria-label="Разделы и инструменты приложения">
      <div class="search-home-hub__grid search-home-hub__grid--primary">
        <button
          type="button"
          class="search-home-hub__card"
          data-testid="home-hub-knowledge"
          onClick={() => setKnowledgeOpen(true)}
        >
          <span class="search-home-hub__top">
            <span class="search-home-hub__icon-frame" aria-hidden="true">
              <AppGlyph name="book-open" class="search-home-hub__icon" />
            </span>
            <span class="search-home-hub__badge">
              {knowledgeBaseCountBadge(props.totalDocuments)}
            </span>
          </span>
          <span class="search-home-hub__title">База знаний</span>
          <span class="search-home-hub__desc">КР Минздрава, препараты, МКБ-10/11, травник</span>
        </button>

        <button
          type="button"
          class="search-home-hub__card"
          data-testid="home-hub-patients"
          onClick={() => openGroup('patients')}
        >
          <span class="search-home-hub__top">
            <span class="search-home-hub__icon-frame" aria-hidden="true">
              <AppGlyph name="users" class="search-home-hub__icon" />
            </span>
            <span class="search-home-hub__badge">Офлайн</span>
          </span>
          <span class="search-home-hub__title">Пациенты</span>
          <span class="search-home-hub__desc">Карточки, дневники, шаблоны и свои анкеты</span>
        </button>

        <a
          class="search-home-hub__card search-home-hub__card--link search-home-hub__card--span-mobile"
          href="#/news"
          data-testid="home-hub-news"
        >
          <span class="search-home-hub__top">
            <span class="search-home-hub__icon-frame" aria-hidden="true">
              <AppGlyph name="newspaper" class="search-home-hub__icon" />
            </span>
            <Show when={unreadBadge()} fallback={<span class="search-home-hub__badge">Лента</span>}>
              {(badge) => (
                <span class="search-home-hub__badge search-home-hub__badge--unread">{badge()}</span>
              )}
            </Show>
          </span>
          <span class="search-home-hub__title">Лента и новости</span>
          <span class="search-home-hub__desc">Свежие обновления КР и медицинские новости</span>
        </a>
      </div>

      <div class="search-home-hub__grid search-home-hub__grid--tools">
        <a
          class="search-home-hub__card search-home-hub__card--link"
          href="#/calculators"
          data-testid="home-hub-calculators"
        >
          <span class="search-home-hub__top">
            <span class="search-home-hub__icon-frame" aria-hidden="true">
              <AppGlyph name="calculator" class="search-home-hub__icon" />
            </span>
            <span class="search-home-hub__badge">Расчёты</span>
          </span>
          <span class="search-home-hub__title">Калькуляторы</span>
          <span class="search-home-hub__desc">Клинические формулы и индексы</span>
        </a>

        <a
          class="search-home-hub__card search-home-hub__card--link"
          href="#/assessments"
          data-testid="home-hub-assessments"
        >
          <span class="search-home-hub__top">
            <span class="search-home-hub__icon-frame" aria-hidden="true">
              <AppGlyph name="list-checks" class="search-home-hub__icon" />
            </span>
            <span class="search-home-hub__badge">Шкалы</span>
          </span>
          <span class="search-home-hub__title">Опросники</span>
          <span class="search-home-hub__desc">Шкалы оценки и анкеты</span>
        </a>

        <article
          class="search-home-hub__card search-home-hub__card--group"
          data-testid="home-hub-medications"
        >
          <button
            type="button"
            class="search-home-hub__card-trigger"
            aria-label="Открыть «Препараты»"
            data-testid="home-hub-medications-trigger"
            onClick={() => openGroup('medications')}
          />
          <div class="search-home-hub__top">
            <span class="search-home-hub__icon-frame" aria-hidden="true">
              <AppGlyph name="pill" class="search-home-hub__icon" />
            </span>
            <span class="search-home-hub__badge">ЛС</span>
          </div>
          <span class="search-home-hub__title">Препараты</span>
          <div class="search-home-hub__chips">
            <For each={medicationChips}>{(chip) => <HomeHubChip chip={chip} />}</For>
          </div>
        </article>

        <article
          class="search-home-hub__card search-home-hub__card--group"
          data-testid="home-hub-analog"
        >
          <button
            type="button"
            class="search-home-hub__card-trigger"
            aria-label="Открыть «Аналоговое»"
            data-testid="home-hub-analog-trigger"
            onClick={() => openGroup('analog')}
          />
          <div class="search-home-hub__top">
            <span class="search-home-hub__icon-frame" aria-hidden="true">
              <AppGlyph name="waveform" class="search-home-hub__icon" />
            </span>
            <span class="search-home-hub__badge">На приёме</span>
          </div>
          <span class="search-home-hub__title">Аналоговое</span>
          <div class="search-home-hub__chips">
            <For each={analogChips()}>{(chip) => <HomeHubChip chip={chip} />}</For>
          </div>
        </article>

        <a
          class="search-home-hub__card search-home-hub__card--link"
          href={notesFormsPath()}
          data-testid="home-hub-forms"
        >
          <span class="search-home-hub__top">
            <span class="search-home-hub__icon-frame" aria-hidden="true">
              <AppGlyph name="file-text" class="search-home-hub__icon" />
            </span>
            <span class="search-home-hub__badge">Бланки</span>
          </span>
          <span class="search-home-hub__title">Формы</span>
          <span class="search-home-hub__desc">Официальные бланки с автоподстановкой</span>
        </a>

        <button
          type="button"
          class="search-home-hub__card"
          data-testid="home-hub-imaging"
          onClick={() => props.onOpenImaging()}
        >
          <span class="search-home-hub__top">
            <span class="search-home-hub__icon-frame" aria-hidden="true">
              <AppGlyph name="image" class="search-home-hub__icon" />
            </span>
            <span class="search-home-hub__badge">DICOM / NIfTI</span>
          </span>
          <span class="search-home-hub__title">Просмотр МРТ и КТ</span>
          <span class="search-home-hub__desc">Примеры КТ и МРТ, свой файл и «Мои файлы»</span>
        </button>

        <article
          class="search-home-hub__card search-home-hub__card--group"
          data-testid="home-hub-calendars"
        >
          <button
            type="button"
            class="search-home-hub__card-trigger"
            aria-label="Открыть «Календари и нормы»"
            data-testid="home-hub-calendars-trigger"
            onClick={() => openGroup('calendars')}
          />
          <div class="search-home-hub__top">
            <span class="search-home-hub__icon-frame" aria-hidden="true">
              <AppGlyph name="calendar-check" class="search-home-hub__icon" />
            </span>
            <span class="search-home-hub__badge">Справочник</span>
          </div>
          <span class="search-home-hub__title">Календари и нормы</span>
          <div class="search-home-hub__chips">
            <For each={calendarNormsChips}>{(chip) => <HomeHubChip chip={chip} />}</For>
          </div>
        </article>
      </div>

      <OverlayDialog
        open={knowledgeOpen()}
        title="База знаний"
        class="search-home-hub-dialog"
        onClose={() => setKnowledgeOpen(false)}
      >
        <SearchSectionsOverview
          rows={props.sectionRows}
          shortcuts={props.sectionShortcuts}
          locked={props.sectionLocked}
          waitMark={props.sectionWaitMark}
          onSelect={(next) => {
            setKnowledgeOpen(false);
            props.onSelectSection(next);
          }}
        />
      </OverlayDialog>

      <OverlayDialog
        open={activeGroup() !== null}
        title={displayedSheet().title}
        class="search-home-hub-dialog"
        onClose={() => setActiveGroup(null)}
      >
        <ul class="search-home-hub-sheet__list" data-testid="home-hub-group-sheet-list">
          <For each={displayedSheet().items}>
            {(item) => (
              <li class="search-home-hub-sheet__item">
                <button
                  type="button"
                  class="search-home-hub-sheet__row"
                  data-testid={`home-hub-sheet-item-${item.id}`}
                  onClick={() => activateSheetItem(item)}
                >
                  <span class="search-home-hub-sheet__icon-frame" aria-hidden="true">
                    <AppGlyph name={item.icon} class="search-home-hub-sheet__icon" />
                  </span>
                  <span class="search-home-hub-sheet__copy">
                    <span class="search-home-hub-sheet__title">{item.title}</span>
                    <span class="search-home-hub-sheet__desc">{item.description}</span>
                  </span>
                  <AppGlyph name="caret-right" class="search-home-hub-sheet__caret" />
                </button>
              </li>
            )}
          </For>
        </ul>
      </OverlayDialog>
    </section>
  );
}
