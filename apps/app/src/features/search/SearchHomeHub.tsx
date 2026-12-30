import type { MedicalCore } from '@localmed/contracts';
import { batch, createMemo, createSignal, For, type JSX, lazy, Show } from 'solid-js';
import { AppGlyph, type AppGlyphName } from '@/components/AppGlyph';
import type { ListTileTone } from '@/components/ListRow';
import { OverlayDialog } from '@/components/OverlayDialog';
import { SPECTRUM_TOOL } from '@/features/antimicrobial-spectrum/spectrum-tool';
import { ASSESSMENT_SPECIALTIES } from '@/features/assessments/assessment-catalog';
import {
  specialtyPath,
  userQuestionnaireHomePath,
} from '@/features/assessments/assessment-routing';
import { CALCULATOR_SECTIONS } from '@/features/calculators/calculator-packs';
import { ECG_PHOTO_CALIPER_ID } from '@/features/calculators/calculator-registry';
import { calculatorSectionPath } from '@/features/calculators/calculator-routing';
import { UNIT_CONVERSION_SCHEMA } from '@/features/calculators/unit-conversion-schema';
import { DRUG_COMPARISON_TOOL } from '@/features/drug-comparison/drug-comparison-tool';
import { DRUG_INTERACTION_TOOL } from '@/features/drug-interactions/drug-interaction-tool';
import {
  MEDICATION_ATC_HASH,
  MEDICATION_FLASHCARDS_HASH,
  MEDICATION_TABLE_HASH,
} from '@/features/medications/medication-routing';
import {
  diariesPath,
  notesFormsPath,
  notesPatientsPath,
  notesTemplatesPath,
  notesWorksheetsPath,
} from '@/features/notes/notes-routing';
import { PRESCRIPTION_TOOL } from '@/features/prescription/prescription-tool';
import { knowledgeBaseCountBadge } from '@/features/search/home-hub';
import { APP_TOOL_IDS } from '@/features/search/quick-tools';
import type { SearchScope } from '@/features/search/ScopedMedicalCore';
import { SearchSectionsOverview } from '@/features/search/SearchSectionsOverview';
import type { SectionWaitMark } from '@/features/search/search-section-gate';
import type { SearchCatalogTool } from '@/features/search/searchCatalog';
import type { SectionOverviewRow, SectionShortcutRow } from '@/features/search/sections-overview';
import { ItemFavoriteButton, toolItem } from '@/features/search/ToolPinControls';
import { SKIN_PHOTO_TOOL } from '@/features/skin/skin-tool';
import { VACCINATION_TOOL } from '@/features/vaccination/vaccination-tool';
import { formatCount } from '@/i18n/format-count';
import { pluralRu } from '@/i18n/labels';
import { experimentalModulesEnabled } from '@/state/experimental-modules';
import { afterLayersClosed } from '@/state/history-layer';
import {
  type HomeHubCardId,
  rankCalculatorSectionsByProfile,
  rankHomeHubCardsByProfile,
} from '@/state/specialty-profiles';
import { USER_LIBRARY_EXAMPLE_SLOTS } from '@/state/user-library';
import '@/features/search/search-home-hub.css';

const NarcologyGuide = lazy(() => import('@/features/narcology/NarcologyGuide'));
const PediatricGuide = lazy(() => import('@/features/medications/PediatricGuide'));
const QuickPlan = lazy(() => import('@/features/diary/QuickPlan'));
export type HomeHubGroupId =
  | 'assessments'
  | 'patients'
  | 'calculators'
  | 'medications'
  | 'analog'
  | 'calendars';

type HomeHubTileTone = ListTileTone | 'red';

const HOME_HUB_CARD_TONE: Readonly<Record<HomeHubCardId, HomeHubTileTone>> = {
  knowledge: 'green',
  patients: 'blue',
  calculators: 'orange',
  assessments: 'teal',
  medications: 'pink',
  analog: 'purple',
  imaging: 'gray',
  calendars: 'red',
};

export interface HomeHubSheetItem {
  readonly id: string;
  /** Stable QuickTool id so starring the row inside the modal pins it to SearchQuickAccess. */
  readonly toolId?: string;
  readonly icon: AppGlyphName | 'signum';
  readonly tone?: HomeHubTileTone;
  readonly title: string;
  readonly description: string;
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
    id: 'diaries',
    toolId: APP_TOOL_IDS.diaries,
    icon: 'signum',
    title: 'Наблюдение и чат',
    description: 'Приём лекарств, анкеты, самочувствие и данные с часов',
    href: diariesPath(),
  },
  {
    id: 'patients',
    toolId: APP_TOOL_IDS.patients,
    icon: 'users',
    title: 'Карточки пациентов',
    description: 'Визиты, анамнез, динамика показателей и защищённое хранилище',
    href: notesPatientsPath(),
  },
  {
    id: 'forms',
    toolId: APP_TOOL_IDS.forms,
    icon: 'file-text',
    title: 'Официальные формы и бланки',
    description: 'Бланки Минздрава с автоподстановкой данных пациента',
    href: notesFormsPath(),
  },
  {
    id: 'templates',
    toolId: APP_TOOL_IDS.templates,
    icon: 'notepad',
    title: 'Свои опросники и шаблоны',
    description: 'Конструктор бланков осмотра и личных анкет',
    href: notesTemplatesPath(),
  },
  {
    id: 'worksheets',
    toolId: APP_TOOL_IDS.worksheets,
    icon: 'notepad',
    title: 'Заполненные анкеты',
    description: 'Сохранённые рабочие листы и опросники по пациентам',
    href: notesWorksheetsPath(),
  },
];

function HubCount(props: {
  count: number;
  forms: readonly [string, string, string];
  showUnit?: boolean;
}) {
  const label = () => `${formatCount(props.count)} ${pluralRu(props.count, ...props.forms)}`;
  return (
    <span class="search-home-hub__badge" title={label()}>
      {props.showUnit ? label() : formatCount(props.count)}
    </span>
  );
}

/** Builds the modal sheet definition (title + pinnable items) for each grouped card on the Home screen. */
const SIGNUM_SHEET: HomeHubGroupSheet = {
  id: 'patients',
  title: 'Signum',
  items: [
    {
      id: 'quick-plan',
      icon: 'list-checks',
      title: 'Назначить без наблюдения',
      description: 'Шаблоны, ссылка и QR-код для семьи',
    },
    ...PATIENT_HUB_ACTIONS,
  ],
};

export function buildHomeHubGroupSheet(
  groupId: HomeHubGroupId,
  options: {
    readonly experimentalEnabled: boolean;
    readonly specialtyProfiles: readonly string[];
    readonly calculatorCount: number;
    readonly onSelectSection: (scope: SearchScope) => void;
    readonly onStartConversation: () => void;
  },
): HomeHubGroupSheet {
  switch (groupId) {
    case 'patients':
      return SIGNUM_SHEET;
    case 'assessments':
      return {
        id: 'assessments',
        title: 'Опросники',
        items: [
          {
            id: 'all-assessments',
            toolId: APP_TOOL_IDS.assessments,
            icon: 'search',
            title: 'Все опросники',
            description: 'Каталог и поиск по шкалам',
            href: '#/assessments',
          },
          {
            id: 'mine',
            icon: 'list-checks',
            title: 'Мои опросники',
            description: 'Создание и заполнение',
            href: userQuestionnaireHomePath(),
          },
          ...ASSESSMENT_SPECIALTIES.map((s) => ({
            ...s,
            icon: 'list-checks' as const,
            href: specialtyPath(s.id),
          })),
        ],
      };
    case 'calculators': {
      const rankedSections = rankCalculatorSectionsByProfile(
        CALCULATOR_SECTIONS,
        options.specialtyProfiles,
      );
      return {
        id: 'calculators',
        title: 'Калькуляторы',
        items: [
          {
            id: 'all-calculators',
            toolId: APP_TOOL_IDS.calculators,
            icon: 'calculator',
            tone: 'orange',
            title: 'Все калькуляторы',
            description:
              options.calculatorCount > 0
                ? `Полный каталог · ${formatCount(options.calculatorCount)} ${pluralRu(options.calculatorCount, 'инструмент', 'инструмента', 'инструментов')}`
                : 'Полный каталог и поиск по формулам',
            href: '#/calculators',
          },
          ...rankedSections.map((section) => ({
            id: `calc-section-${section.id}`,
            icon: section.icon,
            tone: section.tone,
            title: section.title,
            description: section.description,
            href: calculatorSectionPath(section.id),
          })),
        ],
      };
    }
    case 'medications':
      return {
        id: 'medications',
        title: 'Препараты',
        items: [
          {
            id: 'search-medications',
            toolId: APP_TOOL_IDS.medicationSearch,
            icon: 'search',
            title: 'Поиск по препаратам',
            description: 'Поиск по названиям, МНН и показаниям',
            run: () => options.onSelectSection('medications'),
          },
          {
            id: 'narcology',
            icon: 'brain',
            title: 'Наркология',
            description: 'Классификация, вещества и помощь при отравлении',
          },
          {
            id: 'pediatric-guide',
            icon: 'pill',
            title: 'Детская психофармакология',
            description: '33 препарата · подбор по возрасту',
          },
          {
            id: 'table',
            icon: 'text-columns',
            title: 'Таблица',
            description: 'Список препаратов в компактной таблице',
            href: MEDICATION_TABLE_HASH,
          },
          {
            id: 'flashcards',
            toolId: APP_TOOL_IDS.medicationFlashcards,
            icon: 'brain',
            title: 'Карточки',
            description: 'Препараты и наркология',
            href: MEDICATION_FLASHCARDS_HASH,
          },
          {
            id: 'prescription',
            toolId: PRESCRIPTION_TOOL.id,
            icon: 'prescription',
            title: 'Дозы и рецепт',
            description: 'Расчёт доз, курсов и выписка рецепта',
            href: PRESCRIPTION_TOOL.href,
          },
          {
            id: 'antimicrobial-spectrum',
            toolId: SPECTRUM_TOOL.id,
            icon: SPECTRUM_TOOL.icon,
            title: SPECTRUM_TOOL.title,
            description: SPECTRUM_TOOL.description,
            href: SPECTRUM_TOOL.href,
          },
          {
            id: 'comparison',
            toolId: DRUG_COMPARISON_TOOL.id,
            icon: 'scales',
            title: 'Сравнение препаратов',
            description: 'Сопоставление состава, доз и показаний',
            href: DRUG_COMPARISON_TOOL.href,
          },
          {
            id: 'interactions',
            toolId: DRUG_INTERACTION_TOOL.id,
            icon: 'warning',
            title: 'Взаимодействие',
            description: 'Проверка совместимости назначенных препаратов',
            href: DRUG_INTERACTION_TOOL.href,
          },
          {
            id: 'atc',
            toolId: APP_TOOL_IDS.atcTree,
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
        title: 'Запись и фото',
        items: [
          {
            id: 'conversation',
            toolId: APP_TOOL_IDS.conversation,
            icon: 'microphone',
            title: 'Запись беседы',
            description: 'Диктофон приёма, расшифровка и подстановка в формы',
            run: options.onStartConversation,
          },
          {
            id: 'ecg-photo',
            toolId: APP_TOOL_IDS.ecgPhoto,
            icon: 'heartbeat',
            title: 'ЭКГ по фото',
            description: 'Интервалы RR, PR, QRS, QT и QTc по снимку',
            href: `#/calculators/${ECG_PHOTO_CALIPER_ID}`,
          },
          ...(options.experimentalEnabled
            ? [
                {
                  id: 'skin-photo',
                  toolId: SKIN_PHOTO_TOOL.id,
                  icon: 'camera' as const,
                  title: SKIN_PHOTO_TOOL.title,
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
            toolId: VACCINATION_TOOL.id,
            icon: 'calendar-check',
            title: 'Календарь прививок',
            description: 'Национальный календарь и график вакцинации',
            href: VACCINATION_TOOL.href,
          },
          {
            id: 'unit-conversion',
            toolId: UNIT_CONVERSION_SCHEMA.id,
            icon: 'sliders-horizontal',
            title: 'Единицы и нормы',
            description: 'Перевод единиц массы, длины и объёма',
            href: `#/calculators/${encodeURIComponent(UNIT_CONVERSION_SCHEMA.slug)}`,
          },
          {
            id: 'legal',
            toolId: APP_TOOL_IDS.legal,
            icon: 'books',
            title: 'Приказы Минздрава',
            description: 'Порядки, стандарты и действующие приказы',
            run: () => options.onSelectSection('legal'),
          },
        ],
      };
  }
}

/** Directory of sections and tools on the idle search screen, ranked by specialty profile. */
export function SearchHomeHub(props: {
  readonly core?: MedicalCore | undefined;
  readonly tools: readonly SearchCatalogTool[];
  readonly totalDocuments: number;
  readonly sectionRows: readonly SectionOverviewRow[];
  readonly sectionShortcuts: readonly SectionShortcutRow[];
  readonly sectionLocked: (scope: SearchScope) => boolean;
  readonly sectionWaitMark: SectionWaitMark;
  readonly specialtyProfiles: readonly string[];
  readonly onSelectSection: (scope: SearchScope) => void;
  readonly onOpenImaging: () => void;
  readonly onStartConversation: () => void;
}): JSX.Element {
  const [knowledgeOpen, setKnowledgeOpen] = createSignal(false);
  const [activeGroup, setActiveGroup] = createSignal<HomeHubGroupId | null>(null);
  // Keeps the dialog title and items stable while OverlayDialog plays its exit animation.
  const [displayedGroup, setDisplayedGroup] = createSignal<HomeHubGroupId>('patients');
  const openGroup = (groupId: HomeHubGroupId): void => {
    batch(() => {
      setDisplayedGroup(groupId);
      setActiveGroup(groupId);
    });
  };

  const groupSheet = (group: HomeHubGroupId): HomeHubGroupSheet =>
    buildHomeHubGroupSheet(group, {
      experimentalEnabled: experimentalModulesEnabled(),
      specialtyProfiles: props.specialtyProfiles,
      calculatorCount: catalogCounts().calculators,
      onSelectSection: props.onSelectSection,
      onStartConversation: props.onStartConversation,
    });

  const catalogCounts = createMemo(() => {
    const counts = { calculators: 0, assessments: 0 };
    for (const tool of props.tools) if (!tool.createsNew) counts[tool.scope]++;
    return counts;
  });

  const displayedSheet = (): HomeHubGroupSheet => groupSheet(displayedGroup());
  const orderedCards = createMemo(() => rankHomeHubCardsByProfile(props.specialtyProfiles));
  const analogCount = () => (experimentalModulesEnabled() ? 3 : 2);
  const analogDesc = () =>
    experimentalModulesEnabled()
      ? 'Диктофон приёма · ЭКГ по фото · Кожа по фото'
      : 'Диктофон приёма · ЭКГ по фото';

  const renderCard = (cardId: HomeHubCardId): JSX.Element => {
    switch (cardId) {
      case 'knowledge':
        return (
          <button
            type="button"
            class="search-home-hub__card"
            data-testid="home-hub-knowledge"
            onClick={() => setKnowledgeOpen(true)}
          >
            <span class="search-home-hub__top">
              <span
                class={`search-home-hub__icon-frame search-home-hub__icon-frame--${HOME_HUB_CARD_TONE.knowledge}`}
                aria-hidden="true"
              >
                <AppGlyph name="book-open" class="search-home-hub__icon" />
              </span>
              <span
                class="search-home-hub__badge"
                title={knowledgeBaseCountBadge(props.totalDocuments)}
              >
                {props.totalDocuments > 0 ? formatCount(props.totalDocuments) : '—'}
              </span>
            </span>
            <span class="search-home-hub__title">База знаний</span>
            <span class="search-home-hub__desc">Клинические рекомендации · Препараты · МКБ</span>
          </button>
        );
      case 'patients':
        return (
          <button
            type="button"
            class="search-home-hub__card"
            data-testid="home-hub-patients"
            onClick={() => openGroup('patients')}
          >
            <span class="search-home-hub__top">
              <img
                class="search-home-hub__icon-frame search-home-hub__logo"
                src={`${import.meta.env.BASE_URL}diaries/icon-192.png`}
                alt=""
              />
            </span>
            <span class="search-home-hub__title">Signum</span>
            <HubCount
              count={PATIENT_HUB_ACTIONS.length + 1}
              forms={['раздел', 'раздела', 'разделов']}
              showUnit
            />
            <span class="search-home-hub__desc">Назначить · Наблюдение · Пациенты и формы</span>
          </button>
        );
      case 'calculators':
        return (
          <button
            type="button"
            class="search-home-hub__card"
            data-testid="home-hub-calculators"
            onClick={() => openGroup('calculators')}
          >
            <span class="search-home-hub__top">
              <span
                class={`search-home-hub__icon-frame search-home-hub__icon-frame--${HOME_HUB_CARD_TONE.calculators}`}
                aria-hidden="true"
              >
                <AppGlyph name="calculator" class="search-home-hub__icon" />
              </span>
            </span>
            <span class="search-home-hub__title">Калькуляторы</span>
            <HubCount
              count={catalogCounts().calculators}
              forms={['инструмент', 'инструмента', 'инструментов']}
            />
            <span class="search-home-hub__desc">СКФ · Индексы риска · Дозы и шкалы</span>
          </button>
        );
      case 'assessments':
        return (
          <button
            type="button"
            class="search-home-hub__card search-home-hub__card--link"
            onClick={() => openGroup('assessments')}
            data-testid="home-hub-assessments"
          >
            <span class="search-home-hub__top">
              <span
                class={`search-home-hub__icon-frame search-home-hub__icon-frame--${HOME_HUB_CARD_TONE.assessments}`}
                aria-hidden="true"
              >
                <AppGlyph name="list-checks" class="search-home-hub__icon" />
              </span>
            </span>
            <span class="search-home-hub__title">Опросники</span>
            <HubCount
              count={catalogCounts().assessments}
              forms={['опросник', 'опросника', 'опросников']}
            />
            <span class="search-home-hub__desc">Скрининг · Шкалы симптомов · Качество жизни</span>
          </button>
        );
      case 'medications':
        return (
          <button
            type="button"
            class="search-home-hub__card"
            data-testid="home-hub-medications"
            onClick={() => openGroup('medications')}
          >
            <span class="search-home-hub__top">
              <span
                class={`search-home-hub__icon-frame search-home-hub__icon-frame--${HOME_HUB_CARD_TONE.medications}`}
                aria-hidden="true"
              >
                <AppGlyph name="pill" class="search-home-hub__icon" />
              </span>
            </span>
            <span class="search-home-hub__title">Препараты</span>
            <HubCount
              count={groupSheet('medications').items.length}
              forms={['инструмент', 'инструмента', 'инструментов']}
            />
            <span class="search-home-hub__desc">
              Поиск · Наркология · Детская психофармакология · Таблица · Карточки · Рецепт · Спектр
              антибиотиков · Сравнение · Совместимость · АТХ
            </span>
          </button>
        );
      case 'analog':
        return (
          <button
            type="button"
            class="search-home-hub__card"
            data-testid="home-hub-analog"
            onClick={() => openGroup('analog')}
          >
            <span class="search-home-hub__top">
              <span
                class={`search-home-hub__icon-frame search-home-hub__icon-frame--${HOME_HUB_CARD_TONE.analog}`}
                aria-hidden="true"
              >
                <AppGlyph name="waveform" class="search-home-hub__icon" />
              </span>
            </span>
            <span class="search-home-hub__title">Запись и фото</span>
            <HubCount count={analogCount()} forms={['инструмент', 'инструмента', 'инструментов']} />
            <span class="search-home-hub__desc">{analogDesc()}</span>
          </button>
        );
      case 'imaging':
        return (
          <button
            type="button"
            class="search-home-hub__card"
            data-testid="home-hub-imaging"
            onClick={() => props.onOpenImaging()}
          >
            <span class="search-home-hub__top">
              <span
                class={`search-home-hub__icon-frame search-home-hub__icon-frame--${HOME_HUB_CARD_TONE.imaging}`}
                aria-hidden="true"
              >
                <AppGlyph name="image" class="search-home-hub__icon" />
              </span>
            </span>
            <span class="search-home-hub__title">Просмотр МРТ и КТ</span>
            <HubCount
              count={USER_LIBRARY_EXAMPLE_SLOTS.length}
              forms={['пример', 'примера', 'примеров']}
              showUnit
            />
            <span class="search-home-hub__desc">Примеры · Свой снимок · Мои файлы</span>
          </button>
        );
      case 'calendars':
        return (
          <button
            type="button"
            class="search-home-hub__card"
            data-testid="home-hub-calendars"
            onClick={() => openGroup('calendars')}
          >
            <span class="search-home-hub__top">
              <span
                class={`search-home-hub__icon-frame search-home-hub__icon-frame--${HOME_HUB_CARD_TONE.calendars}`}
                aria-hidden="true"
              >
                <AppGlyph name="calendar-check" class="search-home-hub__icon" />
              </span>
            </span>
            <span class="search-home-hub__title">Календари и нормы</span>
            <HubCount count={3} forms={['инструмент', 'инструмента', 'инструментов']} />
            <span class="search-home-hub__desc">
              Прививки · Единицы и нормы · Приказы Минздрава
            </span>
          </button>
        );
    }
  };

  return (
    <section class="search-home-hub" aria-label="Разделы и инструменты приложения">
      <div class="search-home-hub__list">
        <For each={orderedCards()}>{(cardId) => renderCard(cardId)}</For>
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
            afterLayersClosed(() => props.onSelectSection(next));
          }}
        />
      </OverlayDialog>

      <HomeHubGroupDialog
        open={activeGroup() !== null}
        onClose={() => setActiveGroup(null)}
        sheet={displayedSheet()}
        core={props.core}
        specialtyProfiles={props.specialtyProfiles}
      />
    </section>
  );
}

interface GroupDialogProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly core?: MedicalCore | undefined;
  readonly specialtyProfiles: readonly string[];
}

export function SignumDialog(props: GroupDialogProps): JSX.Element {
  return <HomeHubGroupDialog {...props} sheet={SIGNUM_SHEET} />;
}

function HomeHubGroupDialog(
  props: GroupDialogProps & { readonly sheet: HomeHubGroupSheet },
): JSX.Element {
  const [narcology, setNarcology] = createSignal(false);
  const [guideOpen, setGuideOpen] = createSignal(false);
  const [quick, setQuick] = createSignal(false);

  const activateSheetItem = (item: HomeHubSheetItem): void => {
    if (item.id === 'narcology') {
      setNarcology(true);
      return;
    }
    if (item.id === 'pediatric-guide') {
      setGuideOpen(true);
      return;
    }
    if (item.id === 'quick-plan') {
      setQuick(true);
      return;
    }
    props.onClose();
    if (item.href) {
      window.location.hash = item.href;
      return;
    }
    if (item.run) {
      const action = item.run;
      afterLayersClosed(() => action());
    }
  };

  return (
    <OverlayDialog
      open={props.open}
      title={props.sheet.title}
      class="search-home-hub-dialog"
      onClose={props.onClose}
    >
      <OverlayDialog
        open={narcology()}
        title="Наркология"
        class="narco-dialog"
        onClose={() => setNarcology(false)}
      >
        <Show when={narcology()}>
          <NarcologyGuide />
        </Show>
      </OverlayDialog>
      <OverlayDialog
        open={guideOpen()}
        title="Детская психофармакология"
        class="pediatric-guide-dialog"
        onClose={() => setGuideOpen(false)}
      >
        <Show when={guideOpen()}>
          <PediatricGuide />
        </Show>
      </OverlayDialog>
      <Show when={props.sheet.id === 'patients'}>
        <OverlayDialog open={quick()} title="Назначить" onClose={() => setQuick(false)}>
          <Show when={quick()}>
            <QuickPlan
              core={props.core}
              pediatric={props.specialtyProfiles.includes('minimed.clinical.pediatrics-general.ru')}
            />
          </Show>
        </OverlayDialog>
      </Show>
      <p class="search-home-hub-sheet__hint">
        Отметьте звёздочкой, чтобы закрепить в быстрой строке на главной.
      </p>
      <ul class="search-home-hub-sheet__list" data-testid="home-hub-group-sheet-list">
        <For each={props.sheet.items}>
          {(item) => (
            <li class="search-home-hub-sheet__item">
              <button
                type="button"
                class="search-home-hub-sheet__row"
                data-testid={`home-hub-sheet-item-${item.id}`}
                onClick={() => activateSheetItem(item)}
              >
                {item.icon === 'signum' ? (
                  <img
                    class="search-home-hub-sheet__icon-frame search-home-hub__logo"
                    src={`${import.meta.env.BASE_URL}diaries/icon-192.png`}
                    alt=""
                  />
                ) : (
                  <span
                    class={`search-home-hub-sheet__icon-frame search-home-hub__icon-frame--${item.tone ?? HOME_HUB_CARD_TONE[props.sheet.id]}`}
                    aria-hidden="true"
                  >
                    <AppGlyph name={item.icon} class="search-home-hub-sheet__icon" />
                  </span>
                )}
                <span class="search-home-hub-sheet__copy">
                  <span class="search-home-hub-sheet__title">{item.title}</span>
                  <span class="search-home-hub-sheet__desc">{item.description}</span>
                </span>
                <AppGlyph name="caret-right" class="search-home-hub-sheet__caret" />
              </button>
              <Show when={item.toolId}>
                {(toolId) => (
                  <ItemFavoriteButton
                    item={toolItem(toolId(), item.title)}
                    class="search-home-hub-sheet__star"
                  />
                )}
              </Show>
            </li>
          )}
        </For>
      </ul>
    </OverlayDialog>
  );
}
