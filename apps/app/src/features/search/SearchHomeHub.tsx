import { createSignal, For, type JSX, onCleanup, onMount, Show } from 'solid-js';

import { AppGlyph } from '@/components/AppGlyph';
import { OverlayDialog } from '@/components/OverlayDialog';
import { readStoredUnreadCount } from '@/features/news/news-storage';
import {
  diariesPath,
  notesFormsPath,
  notesPatientsPath,
  notesTemplatesPath,
  notesWorksheetsPath,
} from '@/features/notes/notes-routing';
import {
  knowledgeBaseCountBadge,
  newsUnreadBadge,
  toolsCountBadge,
} from '@/features/search/home-hub';
import type { SearchScope } from '@/features/search/ScopedMedicalCore';
import { SearchSectionsOverview } from '@/features/search/SearchSectionsOverview';
import type { SectionWaitMark } from '@/features/search/search-section-gate';
import type { SectionOverviewRow, SectionShortcutRow } from '@/features/search/sections-overview';

import './search-home-hub.css';

interface PatientHubAction {
  readonly id: string;
  readonly icon: 'users' | 'heartbeat' | 'notepad' | 'file-text';
  readonly title: string;
  readonly description: string;
  readonly href: string;
}

const PATIENT_HUB_ACTIONS: readonly PatientHubAction[] = [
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

/**
 * 2×2 logical hub on the idle Home screen: gives immediate overview of every area of MiniMed
 * (Knowledge Base, Patients & Forms, Tools, News) without dumping a 10-row list onto the first screen.
 * Hides automatically whenever the doctor starts searching or opens a specific section.
 */
export function SearchHomeHub(props: {
  readonly totalDocuments: number;
  readonly totalTools: number;
  readonly sectionRows: readonly SectionOverviewRow[];
  readonly sectionShortcuts: readonly SectionShortcutRow[];
  readonly sectionLocked: (scope: SearchScope) => boolean;
  readonly sectionWaitMark: SectionWaitMark;
  readonly onSelectSection: (scope: SearchScope) => void;
  readonly onOpenTools: () => void;
}): JSX.Element {
  const [knowledgeOpen, setKnowledgeOpen] = createSignal(false);
  const [patientsOpen, setPatientsOpen] = createSignal(false);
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

  const navigateHash = (href: string): void => {
    setPatientsOpen(false);
    window.location.hash = href;
  };

  const unreadBadge = () => newsUnreadBadge(unreadNews());

  return (
    <section class="search-home-hub" aria-label="Разделы приложения">
      <div class="search-home-hub__grid">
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
          <span class="search-home-hub__desc">
            КР Минздрава, препараты, МКБ-10/11, травник, приказы
          </span>
        </button>

        <button
          type="button"
          class="search-home-hub__card"
          data-testid="home-hub-patients"
          onClick={() => setPatientsOpen(true)}
        >
          <span class="search-home-hub__top">
            <span class="search-home-hub__icon-frame" aria-hidden="true">
              <AppGlyph name="users" class="search-home-hub__icon" />
            </span>
            <span class="search-home-hub__badge">Офлайн</span>
          </span>
          <span class="search-home-hub__title">Пациенты и формы</span>
          <span class="search-home-hub__desc">
            Карточки, дневники, свои опросники, шаблоны и бланки
          </span>
        </button>

        <button
          type="button"
          class="search-home-hub__card"
          data-testid="home-hub-tools"
          onClick={() => props.onOpenTools()}
        >
          <span class="search-home-hub__top">
            <span class="search-home-hub__icon-frame" aria-hidden="true">
              <AppGlyph name="squares-four" class="search-home-hub__icon" />
            </span>
            <span class="search-home-hub__badge">{toolsCountBadge(props.totalTools)}</span>
          </span>
          <span class="search-home-hub__title">Инструментарий</span>
          <span class="search-home-hub__desc">
            Калькуляторы, шкалы, ЭКГ по фото, DICOM-снимки, ЛС
          </span>
        </button>

        <a
          class="search-home-hub__card search-home-hub__card--link"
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
          <span class="search-home-hub__desc">
            Свежие обновления КР, медицинские новости и новинки
          </span>
        </a>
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
        open={patientsOpen()}
        title="Пациенты и формы"
        class="search-home-hub-dialog"
        onClose={() => setPatientsOpen(false)}
      >
        <ul class="search-home-hub-sheet__list">
          <For each={PATIENT_HUB_ACTIONS}>
            {(action) => (
              <li class="search-home-hub-sheet__item">
                <button
                  type="button"
                  class="search-home-hub-sheet__row"
                  onClick={() => navigateHash(action.href)}
                >
                  <span class="search-home-hub-sheet__icon-frame" aria-hidden="true">
                    <AppGlyph name={action.icon} class="search-home-hub-sheet__icon" />
                  </span>
                  <span class="search-home-hub-sheet__copy">
                    <span class="search-home-hub-sheet__title">{action.title}</span>
                    <span class="search-home-hub-sheet__desc">{action.description}</span>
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
