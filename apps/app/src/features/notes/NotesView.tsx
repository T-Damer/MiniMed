import { TextField } from '@kobalte/core/text-field';
import type { MedicalCore, MedicalDocumentSummary } from '@localmed/contracts';
import {
  createDeferred,
  createEffect,
  createMemo,
  createSignal,
  For,
  type JSX,
  lazy,
  onCleanup,
  onMount,
  Show,
  Suspense,
} from 'solid-js';
import { toast } from 'solid-sonner';
import { PAGE_HEROES } from '@/app/page-heroes';
import { AppBreadcrumbs } from '@/components/AppBreadcrumbs';
import {
  AppContextMenu,
  type AppContextMenuAction,
  requestContextMenu,
} from '@/components/AppContextMenu';
import { AppGlyph, type AppGlyphName } from '@/components/AppGlyph';
import { AudioWaveformPlayer } from '@/components/AudioWaveformPlayer';
import { Button } from '@/components/Button';
import { ConfirmationDialog } from '@/components/ConfirmationDialog';
import { DateField } from '@/components/DateField';
import { lazyKept } from '@/components/lazy-kept';
import { NavBack } from '@/components/NavBack';
import { OverlayDialog } from '@/components/OverlayDialog';
import { Page } from '@/components/Page';
import { PageSkeleton } from '@/components/PageSkeleton';
import { Heading } from '@/components/Text';
import { TextField as UiTextField } from '@/components/TextField';
import { TimeField } from '@/components/TimeField';
import { ItemBookmarkMenu } from '@/features/collections/ItemBookmarkMenu';
import { SavedItemsPage } from '@/features/collections/SavedItemsPage';
import { ConversationInbox } from '@/features/conversations/ConversationInbox';
import { useConversationRecordings } from '@/features/conversations/ConversationRecordingList';
import { type FormsRoute, FormsWorkspace } from '@/features/forms/FormsWorkspace';
import { SafeMarkdown } from '@/features/library/SafeMarkdown';
import { UserDocumentReader } from '@/features/library/UserDocumentReader';
import { USER_LIBRARY_CATALOG_HASH } from '@/features/library/user-library-routing';
import { NoteAttachedResults } from '@/features/notes/NoteAttachedResults';
import {
  AttachmentViewerDialog,
  recordToViewerState,
  type ViewerState,
} from '@/features/notes/NoteAttachmentViewer';
import { NoteDrawingPreview } from '@/features/notes/NoteDrawingEditor';
import { NoteImagePicker } from '@/features/notes/NoteImages';
import {
  type EditorDrawingAttachment,
  type EditorFileAttachment,
  NoteMarkdownEditor,
} from '@/features/notes/NoteMarkdownEditor';
import { NoteRevisionDialog } from '@/features/notes/NoteRevisionDialog';
import { NoteTemplatesCatalog } from '@/features/notes/NoteTemplatesCatalog';
import { noteFileKind } from '@/features/notes/note-attachment-viewer-state';
import { isNoteDrawingFile, isNoteDrawingMime } from '@/features/notes/note-drawing';
import { flushNoteEditors } from '@/features/notes/note-editor-flush';
import {
  extractReminderDirective,
  formatDraftReminderLabel,
  reminderPreset,
} from '@/features/notes/note-reminder-markdown';
import { notesHubSections } from '@/features/notes/notes-hub';
import {
  diariesPath,
  diaryNewPatientPath,
  notesCardEntryPath,
  notesMyNotesPath,
  notesPath,
  notesTemplatesPath,
  notesWorksheetPath,
  notesWorksheetsPath,
  noteTemplatePath,
  withNotesFullscreen,
} from '@/features/notes/notes-routing';
import { type PatientRoute, PatientWorkspace } from '@/features/notes/PatientWorkspace';
import { useNotesRoute } from '@/features/notes/use-notes-route';
import { worksheetsParentHash } from '@/features/worksheets/worksheet-routes';
import { pluralRu } from '@/i18n/labels';
import { CONTENT_CHANGED_EVENT } from '@/state/content-events';
import { openDocumentOverlay } from '@/state/document-navigation';
import { saveBackupBlobAsFile } from '@/state/native-share';
import {
  addNoteFiles,
  deleteNoteFile,
  loadNoteFilesForNotes,
  NOTE_FILES_EVENT,
  type NoteFile,
  noteFileSrc,
  replaceNoteFile,
} from '@/state/note-files';
import {
  addNoteImages,
  loadNoteImages,
  loadNoteImagesForNotes,
  NOTE_IMAGES_EVENT,
  type NoteImage,
} from '@/state/note-images';
import {
  addPatientNote,
  completeNoteReminder,
  createPatientCard,
  enrichPatientNote,
  hydratePatientNotesFromIndexedDb,
  injectColleagueNote,
  isReminderDue,
  loadPatientNoteDraft,
  loadPatientNoteRevisions,
  loadPatientNotes,
  type NoteReminder,
  PATIENT_NOTES_EVENT,
  type PatientCard,
  type PatientNote,
  type PatientNoteRevision,
  type PatientNotesSnapshot,
  removePatientCard,
  removePatientNote,
  removePatientNoteDraft,
  restorePatientNoteRevision,
  savePatientNoteContent,
  savePatientNoteDraft,
  searchPatientNotes,
  setNoteReminder,
  updatePatientCard,
  updatePatientNoteCategories,
} from '@/state/patient-notes';
import {
  deleteAllPersonalNotes,
  exportPersonalNotesBackup,
  exportPersonalNotesCardBackup,
  importPersonalNotesBackup,
  MAX_PERSONAL_NOTES_BACKUP_FILE_BYTES,
  parsePersonalNotesBackup,
} from '@/state/personal-notes-backup';
import { requestReminderNotificationPermission } from '@/state/reminder-notifications';
import { attachmentViewerKind } from '@/state/thumbnails';
import '@/styles/notes-root.css';
import { navigateBack, pushRoute, replaceRoute } from '@/state/app-back';
import { experimentalModulesEnabled } from '@/state/experimental-modules';

type DeleteTarget =
  | {
      readonly kind: 'card';
      readonly id: string;
      readonly title: string;
      readonly returnPath: string | null;
    }
  | {
      readonly kind: 'note';
      readonly id: string;
      readonly title: string;
      readonly returnPath: string;
    };

function safeNotesBackupName(value: string): string {
  return (
    value
      .trim()
      .replace(/[\\/:*?"<>|]+/gu, ' ')
      .replace(/\s+/gu, ' ')
      .slice(0, 80)
      .trim() || 'Карточка'
  );
}

function downloadNotesBackup(value: unknown, fileName: string): Promise<void> {
  const blob = new Blob([JSON.stringify(value)], { type: 'application/json;charset=utf-8' });
  return saveBackupBlobAsFile(blob, fileName);
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('ru-RU', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function formatReminderDate(reminder: NoteReminder): string {
  const date = new Date(reminder.dueAt);
  if (Number.isNaN(date.getTime())) return reminder.dueAt;
  return new Intl.DateTimeFormat(
    'ru-RU',
    reminder.allDay
      ? { day: '2-digit', month: 'short', year: 'numeric' }
      : {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        },
  ).format(date);
}

function parseNoteCategories(value: string): readonly string[] {
  return [
    ...new Set(
      value
        .split(/[\s,;]+/u)
        .map((category) => category.trim())
        .filter(Boolean),
    ),
  ];
}

function NoteCategoryLabel(props: { readonly category: string }): JSX.Element {
  const [overflowDistance, setOverflowDistance] = createSignal(0);
  let label: HTMLSpanElement | undefined;
  let text: HTMLSpanElement | undefined;

  onMount(() => {
    if (!label || !text) return;
    const measure = (): void => {
      setOverflowDistance(Math.max(0, Math.ceil(text.scrollWidth - label.clientWidth)));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(label);
    observer.observe(text);
    const frame = requestAnimationFrame(measure);
    onCleanup(() => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    });
  });

  return (
    <span class="patient-note-form__category-label" title={props.category} ref={label}>
      <span
        class="patient-note-form__category-label-text"
        classList={{ 'patient-note-form__category-label-text--marquee': overflowDistance() > 1 }}
        style={{ '--patient-note-category-shift': `${String(overflowDistance())}px` }}
        ref={text}
      >
        {props.category}
      </span>
    </span>
  );
}

function composeDueAt(
  dateValue: string,
  timeValue: string,
): { dueAt: string; allDay: boolean } | null {
  if (!dateValue) return null;
  const date = new Date(`${dateValue}T${timeValue || '00:00'}`);
  if (Number.isNaN(date.getTime()) || date.getTime() <= Date.now()) return null;
  return { dueAt: date.toISOString(), allDay: !timeValue };
}

function reminderInputValues(reminder?: NoteReminder): {
  readonly date: string;
  readonly time: string;
} {
  if (!reminder) return { date: '', time: '' };
  const value = new Date(reminder.dueAt);
  if (Number.isNaN(value.getTime())) return { date: '', time: '' };
  const pad = (part: number): string => String(part).padStart(2, '0');
  return {
    date: `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`,
    time: reminder.allDay ? '' : `${pad(value.getHours())}:${pad(value.getMinutes())}`,
  };
}

function inlineFileGlyph(mimeType: string): AppGlyphName {
  switch (attachmentViewerKind(mimeType)) {
    case 'image':
      return 'image';
    case 'video':
      return 'film-slate';
    case 'audio':
      return 'music-notes';
    case 'pdf':
    case 'text':
      return 'file-text';
    case 'download':
      return 'file-plus';
  }
}

function TimelineAudio(props: {
  readonly file: NoteFile;
  readonly onOpen: () => void;
}): JSX.Element {
  let row!: HTMLDivElement;
  const [mounted, setMounted] = createSignal(false);
  onMount(() => {
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setMounted(true);
        observer.disconnect();
      }
    });
    observer.observe(row);
    onCleanup(() => observer.disconnect());
  });
  return (
    <div class="note-voice" ref={row}>
      <Show when={mounted()}>
        <AudioWaveformPlayer
          src={noteFileSrc(props.file)}
          label={props.file.name}
          byteLength={props.file.size}
        />
      </Show>
      <Button
        variant="icon"
        aria-label={'Открыть запись «' + props.file.name + '»'}
        title="Открыть запись"
        icon={<AppGlyph name="arrow-square-out" />}
        onClick={() => {
          row.querySelector('audio')?.pause();
          props.onOpen();
        }}
      />
    </div>
  );
}

function NoteInlineFile(props: {
  readonly file: NoteFile;
  readonly onOpen: () => void;
}): JSX.Element {
  const kind = (): string => noteFileKind(props.file);
  if (kind() === 'audio') return <TimelineAudio file={props.file} onOpen={props.onOpen} />;
  const drawing = (): boolean => isNoteDrawingMime(props.file.mimeType);
  const preview = (): string | undefined =>
    props.file.thumbnailDataUrl ?? (kind() === 'image' ? noteFileSrc(props.file) : undefined);

  return (
    <button
      type="button"
      class="patient-note-record-inline-file"
      onClick={props.onOpen}
      aria-label={`Открыть файл «${props.file.name}»`}
    >
      <Show
        when={drawing()}
        fallback={
          <Show
            when={preview()}
            fallback={
              <span class="patient-note-record-inline-file__icon" aria-hidden="true">
                <AppGlyph
                  name={inlineFileGlyph(props.file.mimeType)}
                  class="patient-note-record-inline-file__glyph"
                />
              </span>
            }
          >
            <img
              class="patient-note-record-inline-file__preview"
              src={preview()}
              alt=""
              loading="lazy"
              decoding="async"
            />
          </Show>
        }
      >
        <span class="patient-note-record-inline-file__drawing">
          <NoteDrawingPreview blob={props.file.blob} label={`Схема «${props.file.name}»`} />
        </span>
      </Show>
      <span class="patient-note-record-inline-file__meta">
        <strong class="patient-note-record-inline-file__name">{props.file.name}</strong>
        <small class="patient-note-record-inline-file__hint">Открыть вложение</small>
      </span>
    </button>
  );
}

function NoteInlineImage(props: {
  readonly image: NoteImage;
  readonly onOpen: () => void;
}): JSX.Element {
  return (
    <button
      type="button"
      class="patient-note-record-inline-file patient-note-record-inline-file--image"
      onClick={props.onOpen}
      aria-label={`Открыть изображение «${props.image.name}»`}
    >
      <img
        class="patient-note-record-inline-file__preview"
        src={props.image.dataUrl}
        alt={props.image.name}
        loading="lazy"
        decoding="async"
      />
      <span class="patient-note-record-inline-file__meta">
        <strong class="patient-note-record-inline-file__name">{props.image.name}</strong>
        <small class="patient-note-record-inline-file__hint">Открыть вложение</small>
      </span>
    </button>
  );
}

function NoteTextArea(props: {
  readonly name: string;
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly placeholder?: string;
  readonly disabled?: boolean;
}): JSX.Element {
  return (
    <TextField
      name={props.name}
      value={props.value}
      onChange={props.onChange}
      {...(props.disabled ? { disabled: true } : {})}
    >
      <TextField.Label class="visually-hidden">{props.label}</TextField.Label>
      <TextField.TextArea
        class="patient-note-form__textarea"
        autoResize
        aria-label={props.label}
        disabled={props.disabled}
        placeholder={props.placeholder}
        rows={4}
      />
    </TextField>
  );
}

function ReminderFields(props: {
  readonly date: string;
  readonly time: string;
  readonly notificationMessage: string;
  readonly onDateChange: (value: string) => void;
  readonly onTimeChange: (value: string) => void;
}): JSX.Element {
  return (
    <div class="note-reminder-dialog__fields">
      <div class="note-reminder-fields__inputs">
        <DateField label="Дата напоминания" value={props.date} onChange={props.onDateChange} />
        <TimeField
          label="Время напоминания"
          value={props.time}
          reportIncomplete
          onChange={props.onTimeChange}
        />
      </div>
      <Show when={props.notificationMessage}>
        <small class="note-notification-message">{props.notificationMessage}</small>
      </Show>
    </div>
  );
}

function deferEnrichment(
  noteId: string,
  core: MedicalCore | undefined,
  onSettled?: () => void,
): void {
  if (!core) {
    onSettled?.();
    return;
  }
  window.setTimeout(() => {
    void enrichPatientNote(noteId, core).finally(() => onSettled?.());
  }, 0);
}

const SpectrumWorkspace = lazy(() =>
  import('@/features/antimicrobial-spectrum/SpectrumWorkspace').then((module) => ({
    default: module.SpectrumWorkspace,
  })),
);

/** «Календарь прививок» ships its 100 KB of transcribed tables only when it is opened. */
const DrugComparisonWorkspace = lazy(() =>
  import('@/features/drug-comparison/DrugComparisonWorkspace').then((module) => ({
    default: module.DrugComparisonWorkspace,
  })),
);
const PrescriptionWorkspace = lazy(() =>
  import('@/features/prescription/PrescriptionWorkspace').then((module) => ({
    default: module.PrescriptionWorkspace,
  })),
);
const WorksheetsCatalog = lazy(() =>
  import('@/features/worksheets/WorksheetsCatalog').then((module) => ({
    default: module.WorksheetsCatalog,
  })),
);
const WorksheetPage = lazy(() =>
  import('@/features/worksheets/WorksheetPage').then((module) => ({
    default: module.WorksheetPage,
  })),
);
const WorksheetEditor = lazy(() =>
  import('@/features/worksheets/WorksheetEditor').then((module) => ({
    default: module.WorksheetEditor,
  })),
);
const PsyStatusWorkspace = lazy(() =>
  import('@/features/psy-status/PsyStatusWorkspace').then((module) => ({
    default: module.PsyStatusWorkspace,
  })),
);
const SkinPhotoWorkspace = lazy(() =>
  import('@/features/skin/SkinPhotoWorkspace').then((module) => ({
    default: module.SkinPhotoWorkspace,
  })),
);
const DrugInteractionWorkspace = lazy(() =>
  import('@/features/drug-interactions/DrugInteractionWorkspace').then((module) => ({
    default: module.DrugInteractionWorkspace,
  })),
);
// The dashboard mounts on every return to the diaries: `lazyKept` shows it on the spot after the first.
const DiaryDashboard = lazyKept(() =>
  import('@/features/diary/dashboard/DiaryDashboard').then((module) => ({
    default: module.DiaryDashboard,
  })),
);
const VaccinationWorkspace = lazy(() =>
  import('@/features/vaccination/VaccinationWorkspace').then((module) => ({
    default: module.VaccinationWorkspace,
  })),
);

export function NotesView(props: {
  readonly core: MedicalCore | undefined;
  readonly active: boolean;
  readonly backToFiles?: boolean;
  /** Reconnects the core after instruction modules are installed from a tool. */
  readonly onContentChanged?: () => Promise<void>;
}): JSX.Element {
  const recordings = useConversationRecordings();
  const [snapshot, setSnapshot] = createSignal<PatientNotesSnapshot>({ cards: [], notes: [] });
  const [documents, setDocuments] = createSignal<readonly MedicalDocumentSummary[]>([]);
  let cardTitleValue = '';
  let promotingRecord = false;
  let autosaveTimer: ReturnType<typeof setTimeout> | undefined;
  const enrichmentTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const scheduleEnrichment = (id: string): void => {
    clearTimeout(enrichmentTimers.get(id));
    enrichmentTimers.set(
      id,
      setTimeout(() => {
        enrichmentTimers.delete(id);
        deferEnrichment(id, props.core, () => setRelatedDocumentsLoading(false));
      }, 1500),
    );
  };
  const notesRoute = useNotesRoute({
    onHashChange: () => {
      if (promotingRecord) return;
      // Flush the editor's own debounce before departing.
      flushNoteEditors();
      clearTimeout(autosaveTimer);
      commitEditor(false);
      setEditingCardTitle(false);
      setReminderOpen(false);
      setReminderNoteId(null);
      setPendingImages([]);
      setImageError('');
      setHistoryOpen(false);
      setRelatedDocumentsLoading(false);
    },
  });
  const route = notesRoute.route;
  const [creating, setCreating] = createSignal(false);
  const [backupBusy, setBackupBusy] = createSignal(false);
  let notesBackupInput: HTMLInputElement | undefined;
  const [reminderOpen, setReminderOpen] = createSignal(false);
  const exportNotesBackup = async (): Promise<void> => {
    if (
      !window.confirm(
        'Backup личных заметок — незашифрованный JSON. Он содержит карточки заметок, вложения, ' +
          'изображения и готовые/отредактированные расшифровки. История редакций ' +
          'в формат v1 не входит. Продолжить?',
      )
    ) {
      return;
    }
    setBackupBusy(true);
    try {
      const backup = await exportPersonalNotesBackup();
      const date = new Date().toISOString().slice(0, 10);
      await downloadNotesBackup(backup, `MiniMed — личные заметки — ${date}.json`);
      toast.success('Личные заметки сохранены в незашифрованный JSON.');
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'Не удалось экспортировать заметки.');
    } finally {
      setBackupBusy(false);
    }
  };

  const exportCardBackup = async (card: PatientCard): Promise<void> => {
    if (backupBusy()) return;
    if (
      !window.confirm(
        `Экспортировать карточку «${card.title}» вместе со всеми её записями, файлами, ` +
          'изображениями и расшифровками в незашифрованный JSON?',
      )
    ) {
      return;
    }
    setBackupBusy(true);
    try {
      const backup = await exportPersonalNotesCardBackup(card.id);
      const date = new Date().toISOString().slice(0, 10);
      await downloadNotesBackup(
        backup,
        `MiniMed — ${safeNotesBackupName(card.title)} — заметки — ${date}.json`,
      );
      toast.success(`Карточка «${card.title}» экспортирована.`);
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'Не удалось экспортировать карточку.');
    } finally {
      setBackupBusy(false);
    }
  };

  const importNotesBackupFile = async (file: File): Promise<void> => {
    if (file.size > MAX_PERSONAL_NOTES_BACKUP_FILE_BYTES) {
      toast.error('Backup личных заметок больше 512 МБ.');
      return;
    }
    setBackupBusy(true);
    try {
      const raw = await file.text();
      const backup = parsePersonalNotesBackup(JSON.parse(raw) as unknown);
      const scopeMessage =
        backup.scope.kind === 'card'
          ? `Импорт заменит или добавит только карточку «${backup.snapshot.cards[0]?.title ?? backup.scope.cardId}». Остальные личные заметки останутся без изменений. `
          : 'Импорт полностью заменит текущие личные заметки и их локальные вложения. ';
      const description =
        `В backup: карточек — ${backup.snapshot.cards.length}, записей — ${backup.snapshot.notes.length}, ` +
        `файлов — ${backup.files.length}, изображений — ${backup.images.length}, ` +
        `расшифровок — ${backup.transcripts.length}.\n\n` +
        scopeMessage +
        'Карточки пациентов/осмотры из защищённого patient-vault не изменятся. Продолжить?';
      if (!window.confirm(description)) return;
      await importPersonalNotesBackup(backup);
      navigate(notesPath());
      refresh();
      toast.success('Backup личных заметок восстановлен.');
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'Не удалось импортировать заметки.');
    } finally {
      setBackupBusy(false);
    }
  };

  const requestNotesBackupImport = (): void => {
    if (!notesBackupInput || backupBusy()) return;
    notesBackupInput.value = '';
    notesBackupInput.click();
  };

  const deleteAllNotesData = async (): Promise<void> => {
    if (backupBusy()) return;
    const current = snapshot();
    if (current.cards.length === 0 && current.notes.length === 0) {
      toast('Личных заметок уже нет.');
      return;
    }
    if (
      !window.confirm(
        'Удалить все личные карточки заметок, записи, вложения, изображения, расшифровки, ' +
          'историю редакций на этом устройстве? Защищённые карточки пациентов и ' +
          'осмотры из patient-vault не изменятся. Отменить действие нельзя.',
      )
    ) {
      return;
    }

    setBackupBusy(true);
    try {
      await deleteAllPersonalNotes();
      navigate(notesPath());
      setTimelineViewer(null);
      setPendingImages([]);
      refresh();
      toast.success('Все личные заметки и их локальные данные удалены.');
    } catch (cause) {
      toast.error(
        cause instanceof Error ? cause.message : 'Не удалось удалить все личные заметки.',
      );
    } finally {
      setBackupBusy(false);
    }
  };

  const notesDataActions = (): readonly AppContextMenuAction[] => [
    {
      id: 'export-personal-notes-backup',
      label: backupBusy() ? 'Подготовка backup…' : 'Экспорт backup заметок',
      icon: 'download',
      onSelect: () => void exportNotesBackup(),
    },
    {
      id: 'import-personal-notes-backup',
      label: 'Импорт backup заметок',
      icon: 'file-arrow-down',
      onSelect: requestNotesBackupImport,
    },
    {
      id: 'delete-all-personal-notes',
      label: backupBusy() ? 'Подождите…' : 'Удалить все личные заметки',
      icon: 'trash',
      danger: true,
      onSelect: () => void deleteAllNotesData(),
    },
  ];
  onMount(() => {
    // No automatic lock or privacy curtain (user decision 2026-09-26): the vault stays open
    // until the doctor presses «Заблокировать».
  });
  const [deleteTarget, setDeleteTarget] = createSignal<DeleteTarget | null>(null);
  const [editorFullscreen, setEditorFullscreen] = createSignal(false);
  const [reminderNoteId, setReminderNoteId] = createSignal<string | null>(null);
  const [cardTitleDraft, setCardTitleDraft] = createSignal('');
  const [cardTitleEditInitial, setCardTitleEditInitial] = createSignal('');
  const [editingCardTitle, setEditingCardTitle] = createSignal(false);
  const [notesSearchQuery, setNotesSearchQuery] = createSignal('');
  const [recordTitleDraft, setRecordTitleDraft] = createSignal('');
  const [noteDraft, setNoteDraft] = createSignal('');
  const [noteCategories, setNoteCategories] = createSignal<readonly string[]>([]);
  const [noteCategoryInput, setNoteCategoryInput] = createSignal('');
  const [reminderDate, setReminderDate] = createSignal('');
  const [reminderTime, setReminderTime] = createSignal('');
  const [reminderNoteText, setReminderNoteText] = createSignal('');
  const [reminderNotificationGranted, setReminderNotificationGranted] = createSignal(false);
  const [modalReminderDate, setModalReminderDate] = createSignal('');
  const [modalReminderTime, setModalReminderTime] = createSignal('');
  const [modalReminderNote, setModalReminderNote] = createSignal('');
  const [notificationMessage, setNotificationMessage] = createSignal('');
  const [noteImages, setNoteImages] = createSignal<readonly NoteImage[]>([]);
  const [recordImages, setRecordImages] = createSignal<ReadonlyMap<string, readonly NoteImage[]>>(
    new Map(),
  );
  const [recordFiles, setRecordFiles] = createSignal<ReadonlyMap<string, readonly NoteFile[]>>(
    new Map(),
  );
  const [timelineViewer, setTimelineViewer] = createSignal<ViewerState | null>(null);
  const [imagesTick, setImagesTick] = createSignal(0);
  const [pendingImages, setPendingImages] = createSignal<readonly File[]>([]);
  const [imageError, setImageError] = createSignal('');
  const [historyOpen, setHistoryOpen] = createSignal(false);
  const [noteBookmarkOpen, setNoteBookmarkOpen] = createSignal(false);
  const [revisions, setRevisions] = createSignal<readonly PatientNoteRevision[]>([]);
  const [saveStatus, setSaveStatus] = createSignal('Сохранено');
  const [relatedDocumentsLoading, setRelatedDocumentsLoading] = createSignal(false);
  const [completionDraft, setCompletionDraft] = createSignal('');
  const [clock, setClock] = createSignal(Date.now());
  let editorKey = '';
  let editorReadyKey = '';

  const setNoteCategoriesDraft = (value: string): void => {
    setNoteCategories(parseNoteCategories(value));
    setNoteCategoryInput('');
  };
  const noteCategoriesValue = (): readonly string[] =>
    parseNoteCategories([...noteCategories(), noteCategoryInput()].join(' '));
  const noteCategoriesDraftValue = (): string => noteCategoriesValue().join(', ');
  const handleNoteCategoriesInput = (value: string): string => {
    const parts = value.split(/[\s,;]+/u);
    const input = parts.pop() ?? '';
    setNoteCategories((current) => parseNoteCategories([...current, ...parts].join(' ')));
    setNoteCategoryInput(input);
    return input;
  };

  const refresh = (): void => {
    setSnapshot(loadPatientNotes());
  };
  const refreshDocuments = (): void => {
    const core = props.core;
    if (!core) return;
    // The navigation listing: names and light metadata. The full one carries every drug
    // substance's product tree and froze the patient card for seconds (performance log 0.6.109).
    void (core.listNavigationDocuments?.() ?? core.listDocuments()).then((result) => {
      if (result.ok) setDocuments(result.value);
    });
  };
  createEffect(refreshDocuments);
  const refreshImages = (): void => {
    setImagesTick((tick) => tick + 1);
    const note = activeNote();
    if (!note) {
      setNoteImages([]);
      return;
    }
    void loadNoteImages(note.id)
      .then(setNoteImages)
      .catch(() => setImageError('Не удалось загрузить изображения.'));
  };
  let clockTimer: ReturnType<typeof setInterval> | undefined;
  onMount(() => {
    refresh();
    const initialDataFrame = requestAnimationFrame(() => {
      void hydratePatientNotesFromIndexedDb()
        .catch(() => console.warn('Не удалось восстановить заметки из IndexedDB.'))
        .finally(() => {
          injectColleagueNote();
          refresh();
        });
    });
    window.addEventListener(PATIENT_NOTES_EVENT, refresh);
    window.addEventListener(CONTENT_CHANGED_EVENT, refreshDocuments);
    window.addEventListener(NOTE_IMAGES_EVENT, refreshImages);
    window.addEventListener(NOTE_FILES_EVENT, refreshImages);
    clockTimer = setInterval(() => setClock(Date.now()), 30_000);
    onCleanup(() => cancelAnimationFrame(initialDataFrame));
  });
  onCleanup(() => {
    window.removeEventListener(PATIENT_NOTES_EVENT, refresh);
    window.removeEventListener(CONTENT_CHANGED_EVENT, refreshDocuments);
    window.removeEventListener(NOTE_IMAGES_EVENT, refreshImages);
    window.removeEventListener(NOTE_FILES_EVENT, refreshImages);
    if (clockTimer) clearInterval(clockTimer);
  });

  const routeCardId = (): string | null => {
    const current = route();
    return current.kind === 'card' || current.kind === 'new-record' || current.kind === 'record'
      ? current.cardId
      : null;
  };
  const activeCard = (): PatientCard | null =>
    snapshot().cards.find((card) => card.id === routeCardId()) ?? null;
  const activeNote = (): PatientNote | null => {
    const current = route();
    if (current.kind !== 'record') return null;
    return (
      snapshot().notes.find(
        (note) => note.id === current.noteId && note.cardId === current.cardId,
      ) ?? null
    );
  };
  const editorCard = (): PatientCard | null => {
    const card = activeCard();
    if (!card) return null;
    return route().kind === 'new-record' || activeNote() ? card : null;
  };
  const reminderNote = (): PatientNote | null =>
    snapshot().notes.find((note) => note.id === reminderNoteId()) ?? null;
  const notesByCard = createMemo(() => {
    const grouped = new Map<string, PatientNote[]>();
    for (const note of snapshot().notes) {
      const notes = grouped.get(note.cardId);
      if (notes) notes.push(note);
      else grouped.set(note.cardId, [note]);
    }
    for (const notes of grouped.values()) {
      notes.sort((left, right) => right.createdAt.localeCompare(left.createdAt));
    }
    return grouped;
  });
  const documentsById = createMemo(
    () => new Map(documents().map((document) => [document.id, document] as const)),
  );
  const notesForCard = (cardId: string): readonly PatientNote[] => notesByCard().get(cardId) ?? [];
  const recordFilesForActive = (): readonly NoteFile[] => {
    const id = activeNote()?.id;
    return id ? (recordFiles().get(id) ?? []) : [];
  };

  const pendingFileUrlCache = new Map<File, string>();
  createEffect(() => {
    const activeFiles = new Set(pendingImages());
    for (const [file, url] of pendingFileUrlCache) {
      if (activeFiles.has(file)) continue;
      URL.revokeObjectURL(url);
      pendingFileUrlCache.delete(file);
    }
  });
  onCleanup(() => {
    for (const url of pendingFileUrlCache.values()) URL.revokeObjectURL(url);
    pendingFileUrlCache.clear();
  });
  const pendingFileUrl = (file: File): string => {
    let url = pendingFileUrlCache.get(file);
    if (!url) {
      url = URL.createObjectURL(file);
      pendingFileUrlCache.set(file, url);
    }
    return url;
  };

  /** Files shown as inline blocks inside the note editor (saved + pending). */
  const editorFileAttachments = createMemo<readonly EditorFileAttachment[]>(() => {
    const noteId = activeNote()?.id;
    const dateFormat = new Intl.DateTimeFormat('ru-RU', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
    const fmt = (value: string): string => {
      try {
        return dateFormat.format(new Date(value));
      } catch {
        return '';
      }
    };
    const saved: readonly EditorFileAttachment[] =
      (noteId ? recordFiles().get(noteId) : [])?.map((record) => {
        const drawing = isNoteDrawingMime(record.mimeType)
          ? ({
              id: record.id,
              name: record.name,
              blob: record.blob,
            } satisfies EditorDrawingAttachment)
          : undefined;
        const kind = drawing ? 'drawing' : noteFileKind(record);
        return {
          key: `file:${record.id}`,
          name: record.name,
          kind,
          ...((kind !== 'audio' && record.thumbnailDataUrl) || kind === 'image'
            ? { src: record.thumbnailDataUrl ?? noteFileSrc(record) }
            : {}),
          sizeBytes: record.size,
          datesLabel: `добавлен ${fmt(record.createdAt)}`,
          viewer: recordToViewerState(record),
          ...(drawing ? { drawing } : {}),
        };
      }) ?? [];
    const pending: readonly EditorFileAttachment[] = pendingImages()
      .filter((file) => noteId !== undefined || isNoteDrawingFile(file))
      .map((file, index) => {
        const drawing = isNoteDrawingFile(file)
          ? ({ name: file.name, blob: file, pendingFile: file } satisfies EditorDrawingAttachment)
          : undefined;
        const kind = drawing ? 'drawing' : attachmentViewerKind(file.type || '');
        const url = pendingFileUrl(file);
        return {
          key: `pending:${index}`,
          name: file.name,
          kind,
          ...(kind === 'image' ? { src: url } : {}),
          sizeBytes: file.size,
          datesLabel: `создан ${fmt(new Date(file.lastModified).toISOString())}`,
          viewer:
            kind === 'image'
              ? { kind: 'image', name: file.name, src: url }
              : kind === 'video'
                ? { kind: 'video', name: file.name, src: url }
                : kind === 'audio'
                  ? { kind: 'audio', name: file.name, src: url }
                  : kind === 'pdf'
                    ? { kind: 'pdf', name: file.name, blob: file }
                    : { kind: 'text', name: file.name, blob: file },
          ...(drawing ? { drawing } : {}),
        };
      });
    return [...saved, ...pending];
  });

  const openTimelineFile = (record: NoteFile): void => {
    setTimelineViewer(recordToViewerState(record));
  };
  createEffect(() => {
    imagesTick();
    const cardId = routeCardId();
    const ids = cardId ? notesForCard(cardId).map((note) => note.id) : [];
    if (ids.length === 0) {
      setRecordImages(new Map());
      setRecordFiles(new Map());
      return;
    }
    void loadNoteImagesForNotes(ids).then(setRecordImages);
    void loadNoteFilesForNotes(ids).then(setRecordFiles);
  });
  const documentTitle = (documentId: string): string | null =>
    documentsById().get(documentId)?.title ?? null;
  const relatedDocuments = (
    note: PatientNote,
  ): readonly { readonly id: string; readonly title: string }[] =>
    note.relatedDocumentIds.flatMap((id) => {
      const title = documentTitle(id);
      return title ? [{ id, title }] : [];
    });

  const sortedCards = (): readonly PatientCard[] => {
    clock();
    const dueCardIds = new Set<string>();
    for (const [cardId, notes] of notesByCard()) {
      if (notes.some((note) => note.reminder && isReminderDue(note.reminder))) {
        dueCardIds.add(cardId);
      }
    }
    return snapshot().cards.toSorted((left, right) => {
      const leftDue = dueCardIds.has(left.id);
      const rightDue = dueCardIds.has(right.id);
      if (leftDue !== rightDue) return leftDue ? -1 : 1;
      return right.updatedAt.localeCompare(left.updatedAt);
    });
  };
  const deferredNotesSearchQuery = createDeferred(notesSearchQuery, { timeoutMs: 120 });
  const visibleCards = createMemo(() => {
    const cards = sortedCards();
    const query = deferredNotesSearchQuery().trim();
    if (!query) return cards;
    const matchingCardIds = new Set(
      searchPatientNotes(query, Number.MAX_SAFE_INTEGER).map((match) => match.card.id),
    );
    return cards.filter((card) => matchingCardIds.has(card.id));
  });

  const navigate = (path: string): void => {
    notesRoute.navigate(
      props.backToFiles && path === notesPath() ? USER_LIBRARY_CATALOG_HASH : path,
    );
  };
  const patientRoute = createMemo<PatientRoute | null>(() => {
    const current = route();
    return current.kind === 'patients' ||
      current.kind === 'new-patient' ||
      current.kind === 'patient' ||
      current.kind === 'patient-dynamics'
      ? current
      : null;
  });
  const formsRoute = createMemo<FormsRoute | null>(() => {
    const current = route();
    return current.kind === 'forms' || current.kind === 'form' ? current : null;
  });
  const diariesRoute = createMemo(() => {
    const current = route();
    return current.kind === 'diaries' ? current : null;
  });
  const diaryChatOpen = () => {
    const current = diariesRoute();
    return Boolean(
      current?.patientId &&
        current.patientId !== 'new' &&
        current.patientId !== 'service' &&
        !current.view,
    );
  };
  const vaccinationRoute = createMemo(() => {
    const current = route();
    return current.kind === 'vaccination' ? current : null;
  });
  const spectrumRoute = createMemo(() => {
    const current = route();
    return current.kind === 'antimicrobial-spectrum' ? current : null;
  });
  const drugComparisonRoute = createMemo(() => {
    const current = route();
    return current.kind === 'drug-comparison' ? current : null;
  });
  const prescriptionRoute = createMemo(() => {
    const current = route();
    return current.kind === 'prescription' ? current : null;
  });
  const psyStatusRoute = createMemo(() => {
    const current = route();
    return current.kind === 'psy-status' ? current : null;
  });
  /** An experimental tool: without the setting its address leads back to the files. */
  const skinPhotoRoute = createMemo(() => {
    const current = route();
    return current.kind === 'skin-photo' && experimentalModulesEnabled() ? current : null;
  });
  createEffect(() => {
    if (props.active && route().kind === 'skin-photo' && !experimentalModulesEnabled()) {
      navigateBack(notesPath());
    }
  });
  const drugInteractionsRoute = createMemo(() => {
    const current = route();
    return current.kind === 'drug-interactions' ? current : null;
  });
  const worksheetRoute = createMemo(() => {
    const current = route();
    return current.kind === 'worksheet' ? current : null;
  });
  const activeTemplateId = (): string | null => {
    const current = route();
    return current.kind === 'template' ? current.documentId : null;
  };
  const shouldCreateTemplate = (): boolean => {
    const current = route();
    return current.kind === 'templates' && current.create === true;
  };
  const confirmDelete = (): void => {
    const target = deleteTarget();
    if (!target) return;
    if (target.kind === 'card') removePatientCard(target.id);
    else removePatientNote(target.id);
    if (target.returnPath) navigate(target.returnPath);
    setDeleteTarget(null);
  };
  const startCardTitleEdit = (card: PatientCard): void => {
    setCardTitleDraft(card.title);
    setCardTitleEditInitial(card.title);
    cardTitleValue = card.title;
    setEditingCardTitle(true);
  };
  const cancelCardTitleEdit = (): void => {
    setCardTitleDraft(cardTitleEditInitial());
    cardTitleValue = cardTitleEditInitial();
    setEditingCardTitle(false);
  };
  const saveCardTitle = (): void => {
    const card = activeCard();
    const title = cardTitleValue.trim();
    if (card && title) updatePatientCard(card.id, { title });
    setCardTitleDraft(title || card?.title || '');
    setEditingCardTitle(false);
  };
  const handleCardTitleKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Enter') {
      event.preventDefault();
      saveCardTitle();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      cancelCardTitleEdit();
    }
  };
  const commitRecordTitle = (): void => {
    setRecordTitleDraft(recordTitleDraft().trim());
  };
  const openReminder = (note: PatientNote): void => {
    setReminderNoteId(note.id);
    setCompletionDraft('');
  };
  const enableReminderNotification = async (): Promise<boolean> => {
    try {
      const result = await requestReminderNotificationPermission();
      setNotificationMessage(result.message);
      return result.granted;
    } catch {
      setNotificationMessage('Не удалось запросить разрешение на уведомления.');
      return false;
    }
  };
  const evaluateReminder = (
    dateValue: string,
    timeValue: string,
  ): {
    readonly value: { readonly dueAt: string; readonly allDay: boolean } | null;
    readonly error: string | null;
  } => {
    if (!dateValue) return { value: null, error: null };
    const composed = composeDueAt(dateValue, timeValue);
    if (!composed) {
      return {
        value: null,
        error: 'Выберите будущую дату или укажите время позже текущего.',
      };
    }
    const existing = activeNote()?.reminder;
    if (
      existing &&
      existing.completedAt === null &&
      new Date(composed.dueAt).getTime() < new Date(existing.dueAt).getTime()
    ) {
      return {
        value: null,
        error: 'Активное напоминание можно перенести только на более поздний срок.',
      };
    }
    return { value: composed, error: null };
  };
  const reminderValue = (): { readonly dueAt: string; readonly allDay: boolean } | null =>
    evaluateReminder(reminderDate(), reminderTime()).value;
  const modalReminderEvaluation = createMemo(() =>
    evaluateReminder(modalReminderDate(), modalReminderTime()),
  );
  const hasActiveReminder = (): boolean => {
    const persisted = activeNote()?.reminder;
    return Boolean(
      (persisted && persisted.completedAt === null) ||
        (persisted && persisted.completedAt !== null) ||
        reminderDate(),
    );
  };
  const openReminderModal = (): void => {
    setModalReminderDate(reminderDate());
    setModalReminderTime(reminderTime());
    setModalReminderNote(reminderNoteText());
    setNotificationMessage('');
    setReminderOpen(true);
  };
  const removeEditorReminder = (): void => {
    const currentNote = activeNote();
    if (currentNote?.reminder && currentNote.reminder.completedAt === null) {
      completeNoteReminder(currentNote.id, '');
    }
    setReminderDate('');
    setReminderTime('');
    setReminderNoteText('');
    setReminderNotificationGranted(false);
    setModalReminderDate('');
    setModalReminderTime('');
    setModalReminderNote('');
    setReminderOpen(false);
  };
  const handleNoteDraftChange = (markdown: string): void => {
    const extracted = extractReminderDirective(markdown);
    if (extracted.reminder) {
      const { date, time, note: directiveNote } = extracted.reminder;
      setReminderDate(date);
      setReminderTime(time);
      if (directiveNote) setReminderNoteText(directiveNote);
      const currentNote = activeNote();
      const evaluated = evaluateReminder(date, time).value;
      if (currentNote && evaluated) {
        setNoteReminder(
          currentNote.id,
          evaluated.dueAt,
          evaluated.allDay,
          currentNote.reminder?.notificationEnabled,
        );
      }
      setNoteDraft(extracted.cleanedMarkdown);
      return;
    }
    setNoteDraft(markdown);
  };

  const persistEditorImages = (noteId: string, files: readonly File[]): void => {
    if (files.length === 0) return;
    const images = files.filter((file) => file.type.startsWith('image/'));
    const others = files.filter((file) => !file.type.startsWith('image/'));
    if (images.length > 0) {
      void addNoteImages(noteId, images)
        .then(() => {
          if (activeNote()?.id === noteId) refreshImages();
        })
        .catch((cause) => {
          setImageError(
            cause instanceof Error ? cause.message : 'Не удалось сохранить изображения.',
          );
        });
    }
    if (others.length > 0) {
      void addNoteFiles(noteId, others).catch((cause) => {
        setImageError(cause instanceof Error ? cause.message : 'Не удалось сохранить файлы.');
      });
    }
  };

  function commitEditor(promote = true, forceCreate = false): void {
    const current = route();
    if (current.kind !== 'new-record' && current.kind !== 'record') return;
    const key = current.kind === 'record' ? current.noteId : `new:${current.cardId}`;
    if (editorReadyKey !== key) return;
    const card = activeCard();
    const title = recordTitleDraft().trim();
    const text = noteDraft();
    const reminder = reminderValue();
    const files = pendingImages();
    if (!card || (current.kind === 'record' && !activeNote())) return;
    try {
      // The recovery record remains if durable storage cannot be written.
      savePatientNoteDraft({
        noteId: key,
        title,
        text,
        categories: noteCategoriesDraftValue(),
        reminderDate: reminderDate(),
        reminderTime: reminderTime(),
        savedAt: new Date().toISOString(),
      });
      if (current.kind === 'record') {
        const note = activeNote();
        if (!note) return;
        if (note.text !== text || note.title !== title) {
          savePatientNoteContent(note.id, { title, text });
          scheduleEnrichment(note.id);
        }
        const categories = noteCategoriesValue();
        if (note.categories.join('\u0000') !== categories.join('\u0000'))
          updatePatientNoteCategories(note.id, categories);
        if (
          reminder &&
          (!note.reminder ||
            note.reminder.dueAt !== reminder.dueAt ||
            note.reminder.allDay !== reminder.allDay)
        ) {
          setNoteReminder(
            note.id,
            reminder.dueAt,
            reminder.allDay,
            note.reminder?.notificationEnabled,
          );
        }
        removePatientNoteDraft(note.id);
        if (files.length) {
          setPendingImages([]);
          persistEditorImages(note.id, files);
        }
      } else {
        const categories = noteCategoriesValue();
        if (
          !forceCreate &&
          !title &&
          !text.trim() &&
          !reminder &&
          !files.length &&
          !categories.length
        ) {
          removePatientNoteDraft(key);
          setSaveStatus('Сохранено');
          return;
        }
        const next = addPatientNote(card.id, text, null, {
          title,
          categories,
          allowEmpty: true,
        });
        const created = next.notes.at(-1);
        if (!created) return;
        if (reminder)
          setNoteReminder(
            created.id,
            reminder.dueAt,
            reminder.allDay,
            reminderNotificationGranted(),
          );
        removePatientNoteDraft(key);
        setPendingImages([]);
        persistEditorImages(created.id, files);
        scheduleEnrichment(created.id);
        if (promote) {
          editorKey = created.id;
          editorReadyKey = created.id;
          promotingRecord = true;
          try {
            replaceRoute(withNotesFullscreen(notesPath(card.id, created.id), true));
          } finally {
            promotingRecord = false;
          }
          refreshImages();
        }
      }
      setSaveStatus('Сохранено');
    } catch {
      setSaveStatus('Не удалось сохранить');
    }
  }

  const openRevisionHistory = (): void => {
    flushNoteEditors();
    clearTimeout(autosaveTimer);
    commitEditor();
    const note = activeNote();
    if (!note) return;
    setRevisions(loadPatientNoteRevisions(note.id));
    setHistoryOpen(true);
  };
  const restoreRevision = (revision: PatientNoteRevision): void => {
    const note = activeNote();
    if (!note) return;
    flushNoteEditors();
    clearTimeout(autosaveTimer);
    commitEditor();
    if (saveStatus() !== 'Сохранено') return;
    try {
      const restored = restorePatientNoteRevision(note.id, revision).notes.find(
        (entry) => entry.id === note.id,
      );
      if (!restored) return;
      setRecordTitleDraft(restored.title);
      setNoteDraft(restored.text);
      setRevisions(loadPatientNoteRevisions(note.id));
      setHistoryOpen(false);
      scheduleEnrichment(note.id);
      setSaveStatus('Сохранено');
    } catch {
      toast.error('Не удалось восстановить редакцию.');
    }
  };

  createEffect(() => {
    const current = route();
    if (current.kind === 'new-record') {
      const key = `new:${current.cardId}`;
      if (editorKey === key) return;
      editorKey = key;
      const draft = loadPatientNoteDraft(key);
      const useDraft = Boolean(
        draft &&
          ((draft.title ?? '').trim() ||
            draft.text.trim() ||
            (draft.categories ?? '').trim() ||
            draft.reminderDate ||
            draft.reminderTime),
      );
      if (draft && !useDraft) removePatientNoteDraft(key);
      setRecordTitleDraft(useDraft && draft ? (draft.title ?? '') : '');
      setNoteDraft(useDraft && draft ? draft.text : '');
      setNoteCategoriesDraft(useDraft && draft ? (draft.categories ?? '') : '');
      setReminderDate(useDraft && draft ? draft.reminderDate : '');
      setReminderTime(useDraft && draft ? draft.reminderTime : '');
      setReminderNoteText('');
      setReminderNotificationGranted(false);
      setNotificationMessage('');
      setNoteImages([]);
      setPendingImages([]);
      setHistoryOpen(false);
      setSaveStatus('Сохранено');
      setRelatedDocumentsLoading(false);
      editorReadyKey = key;
      return;
    }
    if (current.kind === 'record') {
      const note = activeNote();
      if (!note || editorKey === note.id) return;
      editorKey = note.id;
      const draft = loadPatientNoteDraft(note.id);
      const reminder = reminderInputValues(note.reminder);
      const currentCategories = note.categories.join(', ');
      const useDraft = Boolean(
        draft &&
          ((draft.title ?? '') !== note.title ||
            draft.text !== note.text ||
            (draft.categories ?? currentCategories) !== currentCategories ||
            draft.reminderDate !== reminder.date ||
            draft.reminderTime !== reminder.time),
      );
      if (draft && !useDraft) removePatientNoteDraft(note.id);
      setRecordTitleDraft(useDraft && draft ? (draft.title ?? '') : note.title);
      setNoteDraft(useDraft && draft ? draft.text : note.text);
      setNoteCategoriesDraft(
        useDraft && draft ? (draft.categories ?? currentCategories) : currentCategories,
      );
      setReminderDate(useDraft && draft ? draft.reminderDate : reminder.date);
      setReminderTime(useDraft && draft ? draft.reminderTime : reminder.time);
      setReminderNoteText('');
      setReminderNotificationGranted(Boolean(note.reminder?.notificationEnabled));
      setNotificationMessage('');
      setPendingImages([]);
      setHistoryOpen(false);
      setSaveStatus('Сохранено');
      setRelatedDocumentsLoading(false);
      refreshImages();
      editorReadyKey = note.id;
      return;
    }
    editorKey = '';
    editorReadyKey = '';
    setNoteImages([]);
  });

  // Debounce writes, not the editor. Leaving the route flushes immediately.
  createEffect(() => {
    const current = route();
    const key =
      current.kind === 'record'
        ? current.noteId
        : current.kind === 'new-record'
          ? `new:${current.cardId}`
          : null;
    recordTitleDraft();
    noteDraft();
    noteCategoriesDraftValue();
    reminderDate();
    reminderTime();
    pendingImages();
    if (!key || editorReadyKey !== key) return;
    clearTimeout(autosaveTimer);
    setSaveStatus('Сохранение…');
    autosaveTimer = setTimeout(() => {
      commitEditor();
    }, 450);
  });
  const flushOnPageHide = (): void => {
    flushNoteEditors();
    clearTimeout(autosaveTimer);
    commitEditor();
  };
  onMount(() => {
    window.addEventListener('pagehide', flushOnPageHide);
    window.addEventListener('beforeunload', flushOnPageHide);
    document.addEventListener('visibilitychange', onVisibility);
  });
  function onVisibility(): void {
    if (document.visibilityState === 'hidden') {
      flushNoteEditors();
      clearTimeout(autosaveTimer);
      commitEditor();
    }
  }
  onCleanup(() => {
    clearTimeout(autosaveTimer);
    for (const [id, timer] of enrichmentTimers) {
      clearTimeout(timer);
      deferEnrichment(id, props.core);
    }
    enrichmentTimers.clear();
    window.removeEventListener('pagehide', flushOnPageHide);
    window.removeEventListener('beforeunload', flushOnPageHide);
    document.removeEventListener('visibilitychange', onVisibility);
  });

  return (
    <section
      class="patient-notes-view page-surface page-grain"
      classList={{
        'patient-notes-view--document-reader': activeTemplateId() !== null,
        'patient-notes-view--diary-chat': diaryChatOpen(),
      }}
      aria-label="Личные заметки"
      inert={editorFullscreen()}
    >
      <input
        ref={(element) => {
          notesBackupInput = element;
        }}
        class="visually-hidden"
        type="file"
        accept="application/json,.json"
        aria-label="Импорт backup личных заметок"
        disabled={backupBusy()}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          if (file) void importNotesBackupFile(file);
        }}
      />
      <Show when={props.active && patientRoute()}>
        {(current) => (
          <PatientWorkspace
            route={current()}
            onNavigate={navigate}
            backLabel={props.backToFiles ? 'К файлам' : 'Назад к заметкам'}
          />
        )}
      </Show>
      <Show when={props.active && formsRoute()}>
        {(current) => (
          <FormsWorkspace
            route={current()}
            onNavigate={navigate}
            backLabel={props.backToFiles ? 'К файлам' : 'Назад к заметкам'}
          />
        )}
      </Show>
      <Show when={props.active && route().kind === 'saved'}>
        <SavedItemsPage
          backLabel={props.backToFiles ? 'К файлам' : 'Назад к заметкам'}
          onBack={() => navigateBack(notesPath())}
        />
      </Show>
      <Show when={props.active && diariesRoute()}>
        {(current) => (
          <Suspense fallback={<PageSkeleton fallbackHash={notesPath()} />}>
            <DiaryDashboard
              section={current().section}
              patientId={current().patientId}
              view={current().view}
              day={current().day}
              chart={current().chart}
              task={current().task}
              draft={current().draft}
              onBack={() => navigateBack(notesPath())}
              onList={() => navigateBack(diariesPath())}
              onOpenPatient={(id, sub) => pushRoute(diariesPath(id, sub))}
              onReplacePatient={(id) => replaceRoute(diariesPath(id))}
              onDraft={(id) => replaceRoute(diaryNewPatientPath(id))}
              onOpenDraft={(id) => pushRoute(diaryNewPatientPath(id))}
            />
          </Suspense>
        )}
      </Show>
      <Show when={props.active && vaccinationRoute()}>
        {(current) => (
          <Suspense fallback={<PageSkeleton fallbackHash={notesPath()} />}>
            <VaccinationWorkspace
              initialPart={current().part}
              onBack={() => navigateBack(notesPath())}
            />
          </Suspense>
        )}
      </Show>
      <Show when={props.active && spectrumRoute()} keyed>
        {(current) => (
          <Suspense fallback={<PageSkeleton fallbackHash="#/search" />}>
            <SpectrumWorkspace query={current.query} />
          </Suspense>
        )}
      </Show>
      <Show when={props.active && drugComparisonRoute()}>
        {(current) => (
          <Suspense fallback={<PageSkeleton fallbackHash={notesPath()} />}>
            <DrugComparisonWorkspace
              core={props.core}
              {...(props.onContentChanged ? { onContentChanged: props.onContentChanged } : {})}
              initialNames={current().names}
              initialDrugs={current().drugs}
              onBack={() => navigateBack(notesPath())}
            />
          </Suspense>
        )}
      </Show>
      <Show when={props.active && psyStatusRoute()}>
        {(current) => (
          <Suspense fallback={<PageSkeleton fallbackHash={notesPath()} />}>
            <PsyStatusWorkspace
              recordingId={current().recordingId}
              onBack={() => navigateBack(notesPath())}
            />
          </Suspense>
        )}
      </Show>
      <Show when={props.active && skinPhotoRoute()}>
        <Suspense fallback={<PageSkeleton fallbackHash={notesPath()} />}>
          <SkinPhotoWorkspace core={props.core} onBack={() => navigateBack(notesPath())} />
        </Suspense>
      </Show>
      <Show when={props.active && prescriptionRoute()}>
        {(current) => (
          <Suspense fallback={<PageSkeleton fallbackHash={notesPath()} />}>
            <PrescriptionWorkspace
              core={props.core}
              {...(props.onContentChanged ? { onContentChanged: props.onContentChanged } : {})}
              initialPatientId={current().patientId}
              seed={{
                cards: current().cards,
                ...(current().ageDays === undefined
                  ? {}
                  : { ageDays: current().ageDays as number }),
                ...(current().weightKg === undefined
                  ? {}
                  : { weightKg: current().weightKg as number }),
                ...(current().days === undefined ? {} : { days: current().days as number }),
                ...(current().group === undefined
                  ? {}
                  : { group: current().group as 'adult' | 'child' }),
              }}
              onNavigate={navigate}
              onBack={() => navigateBack(notesPath())}
            />
          </Suspense>
        )}
      </Show>
      <Show when={props.active && drugInteractionsRoute()}>
        {(current) => (
          <Suspense fallback={<PageSkeleton fallbackHash={notesPath()} />}>
            <DrugInteractionWorkspace
              core={props.core}
              {...(props.onContentChanged ? { onContentChanged: props.onContentChanged } : {})}
              initialNames={current().names}
              initialCards={current().cards}
              onBack={() => navigateBack(notesPath())}
            />
          </Suspense>
        )}
      </Show>
      <Show when={props.active && route().kind === 'index'}>
        <Page
          hero={PAGE_HEROES.notes}
          class="patient-notes-heading"
          icon={<AppGlyph name="notes" class="page__icon-glyph" />}
          title={<Heading depth={1}>Заметки</Heading>}
          navigation={
            <Show when={props.backToFiles}>
              <NavBack
                class="patient-notes-heading__back knowledge-back-button"
                aria-label="К файлам"
                onClick={() => navigateBack(USER_LIBRARY_CATALOG_HASH)}
              />
            </Show>
          }
        />
        <div class="patient-card-list">
          <For each={notesHubSections(recordings().length)}>
            {(section) => (
              <article class={`${section.class} paper-card`}>
                <button
                  type="button"
                  class="patient-card-open notes-section-card"
                  onClick={() => navigate(section.path)}
                >
                  <AppGlyph name={section.icon} class="notes-section-card__icon" />
                  <span class="notes-section-card__text">
                    <span class="patient-card-title">{section.title}</span>
                    <span class="notes-section-card__description">{section.description}</span>
                  </span>
                  <AppGlyph name="caret-right" class="notes-section-card__chevron" />
                </button>
              </article>
            )}
          </For>
        </div>
      </Show>
      <Show when={props.active && route().kind === 'conversations'}>
        <ConversationInbox />
      </Show>
      <Show when={props.active && route().kind === 'my'}>
        <Page
          hero={PAGE_HEROES.notes}
          title={<Heading depth={1}>Ваши заметки</Heading>}
          headerSearch={{
            value: notesSearchQuery(),
            onInput: setNotesSearchQuery,
            onClear: () => setNotesSearchQuery(''),
            placeholder: 'Ваши заметки',
            ariaLabel: 'Поиск по заметкам',
            testId: 'notes-search',
          }}
          navigation={
            <NavBack aria-label="Назад к заметкам" onClick={() => navigateBack(notesPath())} />
          }
          actions={
            <>
              <AppContextMenu
                class="patient-notes-data-menu"
                actions={notesDataActions()}
                hideButton
              >
                <Button
                  variant="icon"
                  aria-label="Данные личных заметок"
                  onClick={requestContextMenu}
                  icon={<AppGlyph name="menu" />}
                />
              </AppContextMenu>
              <Button
                variant="icon"
                aria-label="Новая заметка"
                onClick={() => setCreating(true)}
                icon={<AppGlyph name="plus" />}
              />
            </>
          }
        />

        <div class="patient-card-list">
          <For each={visibleCards()}>
            {(card) => {
              const notes = () => notesForCard(card.id);
              const due = () =>
                notes().some((note) => note.reminder && isReminderDue(note.reminder));
              return (
                <article class="patient-card paper-card" classList={{ 'has-due-reminder': due() }}>
                  <button
                    type="button"
                    class="patient-card-open"
                    onClick={() =>
                      navigate(
                        notesCardEntryPath(
                          card.id,
                          notes().map((note) => note.id),
                        ),
                      )
                    }
                  >
                    <span class="patient-card-title">{card.title}</span>
                    <Show when={card.summary}>
                      <p>{card.summary}</p>
                    </Show>
                    <small>
                      {notes().length} {pluralRu(notes().length, 'запись', 'записи', 'записей')}
                      <br />
                      {formatDate(card.updatedAt)}
                    </small>
                  </button>
                  <div class="patient-card-corner-actions">
                    <AppContextMenu
                      actions={[
                        {
                          id: 'collection',
                          label: 'Открыть коллекцию',
                          icon: 'folder-open',
                          onSelect: () => navigate(notesPath(card.id)),
                        },
                        {
                          id: 'export',
                          label: 'Экспортировать карточку',
                          icon: 'share',
                          onSelect: () => void exportCardBackup(card),
                        },
                        {
                          id: 'delete',
                          label: 'Удалить карточку',
                          icon: 'trash',
                          danger: true,
                          onSelect: () =>
                            setDeleteTarget({
                              kind: 'card',
                              id: card.id,
                              title: card.title,
                              returnPath: null,
                            }),
                        },
                      ]}
                      hideButton
                    >
                      <button
                        class="patient-card-icon-action"
                        type="button"
                        aria-label={`Действия карточки «${card.title}»`}
                        onClick={requestContextMenu}
                      >
                        <AppGlyph name="menu" class="patient-card-icon-action__icon" />
                      </button>
                    </AppContextMenu>
                  </div>
                </article>
              );
            }}
          </For>
        </div>
        <Show when={visibleCards().length === 0}>
          <p class="patient-notes-empty paper-card">
            {notesSearchQuery().trim()
              ? 'По запросу ничего не найдено.'
              : 'Пока нет карточек. Создайте первую заметку.'}
          </p>
        </Show>
      </Show>

      <Show when={props.active && route().kind === 'worksheets'}>
        <Suspense fallback={<PageSkeleton fallbackHash={worksheetsParentHash()} />}>
          <WorksheetsCatalog
            materials={(() => {
              const current = route();
              return current.kind === 'worksheets' && current.materials === true;
            })()}
            onBack={() => navigateBack(worksheetsParentHash())}
            onOpen={(id) => navigate(notesWorksheetPath(id))}
            onEdit={(fileId) => navigate(notesWorksheetPath(fileId, true))}
          />
        </Suspense>
      </Show>
      <Show when={props.active && worksheetRoute()} keyed>
        {(current) => (
          <Suspense fallback={<PageSkeleton fallbackHash={notesWorksheetsPath()} />}>
            <Show
              when={current.edit}
              fallback={
                <WorksheetPage
                  id={current.id}
                  onBack={() => navigateBack(notesWorksheetsPath())}
                  onOpen={(id) => navigate(notesWorksheetPath(id))}
                  onEdit={(fileId) => navigate(notesWorksheetPath(fileId, true))}
                />
              }
            >
              <WorksheetEditor
                fileId={current.id}
                onBack={() => navigateBack(notesWorksheetPath(current.id))}
              />
            </Show>
          </Suspense>
        )}
      </Show>

      <Show when={route().kind === 'templates'}>
        <NoteTemplatesCatalog
          onBack={() => navigateBack(props.backToFiles ? USER_LIBRARY_CATALOG_HASH : notesPath())}
          onOpenTemplate={(documentId) => navigate(noteTemplatePath(documentId))}
          createOnMount={shouldCreateTemplate()}
        />
      </Show>

      <Show when={activeTemplateId()} keyed>
        {(documentId) => (
          <UserDocumentReader
            documentId={documentId}
            onNavigate={navigate}
            origin={{
              catalogLabel: 'Ваши шаблоны',
              catalogHref: notesTemplatesPath(),
            }}
          />
        )}
      </Show>

      <Show when={route().kind === 'card'}>
        <Show
          when={activeCard()}
          fallback={
            <div class="notes-route-missing paper-card">
              <p>Карточка не найдена.</p>
              <button type="button" onClick={() => navigateBack(notesMyNotesPath())}>
                Вернуться к заметкам
              </button>
            </div>
          }
        >
          {(card) => (
            <>
              <Page
                hero={PAGE_HEROES.notes}
                class="notes-route-heading"
                navigation={
                  <button
                    class="knowledge-back-button"
                    type="button"
                    aria-label="Назад к заметкам"
                    onClick={() => navigateBack(notesMyNotesPath())}
                  >
                    <AppGlyph name="arrow-left" />
                  </button>
                }
                breadcrumbs={
                  <AppBreadcrumbs
                    items={[
                      {
                        label: 'Ваши заметки',
                        href: notesMyNotesPath(),
                      },
                      {
                        label: card().title,
                        ...(editingCardTitle()
                          ? {
                              currentContent: (
                                // biome-ignore lint/a11y/useSemanticElements: contenteditable keeps the breadcrumb title inline.
                                <span
                                  class="notes-route-heading__breadcrumb-editor"
                                  contentEditable
                                  role="textbox"
                                  aria-label="Название карточки"
                                  aria-multiline="false"
                                  tabIndex={0}
                                  data-placeholder="Название карточки"
                                  ref={(element) => {
                                    queueMicrotask(() => element.focus());
                                  }}
                                  onInput={(event) => {
                                    cardTitleValue = event.currentTarget.textContent ?? '';
                                  }}
                                  onBlur={saveCardTitle}
                                  onKeyDown={handleCardTitleKeyDown}
                                >
                                  {cardTitleDraft()}
                                </span>
                              ),
                            }
                          : {
                              onCurrentClick: () => startCardTitleEdit(card()),
                              currentAriaLabel: `Изменить название карточки «${card().title}»`,
                            }),
                      },
                    ]}
                    onNavigate={(href) => {
                      window.location.hash = href;
                    }}
                  />
                }
                actions={
                  <>
                    <button
                      type="button"
                      class="patient-card-icon-action"
                      aria-label="Изменить название карточки"
                      title="Изменить название карточки"
                      disabled={editingCardTitle()}
                      onClick={() => startCardTitleEdit(card())}
                    >
                      <AppGlyph name="edit" class="patient-card-icon-action__icon" />
                    </button>
                    <button
                      type="button"
                      class="patient-card-icon-action danger"
                      aria-label="Удалить карточку"
                      title="Удалить карточку"
                      onClick={() =>
                        setDeleteTarget({
                          kind: 'card',
                          id: card().id,
                          title: card().title,
                          returnPath: notesMyNotesPath(),
                        })
                      }
                    >
                      <AppGlyph name="trash" class="patient-card-icon-action__icon" />
                    </button>
                  </>
                }
              />
              <div class="patient-records-toolbar">
                <h2>Записи</h2>
                <Button
                  type="button"
                  variant="primary"
                  onClick={() => navigate(withNotesFullscreen(notesPath(card().id, 'new'), true))}
                >
                  Добавить запись
                </Button>
              </div>
              <Show
                when={notesForCard(card().id).length > 0}
                fallback={<p class="patient-notes-empty paper-card">Записей пока нет.</p>}
              >
                <div class="patient-note-timeline">
                  <For each={notesForCard(card().id)}>
                    {(note) => (
                      <article class="patient-note-record">
                        <button
                          type="button"
                          class="patient-note-record__open"
                          aria-label={`Открыть запись${note.title ? ` «${note.title}»` : ''} от ${formatDate(note.createdAt)}`}
                          onClick={() =>
                            navigate(withNotesFullscreen(notesPath(card().id, note.id), true))
                          }
                        />
                        <div class="patient-note-record__content">
                          <small class="patient-note-record__date">
                            {formatDate(note.createdAt)}
                          </small>
                          <Show when={note.title}>
                            <strong class="patient-note-record__title">{note.title}</strong>
                          </Show>
                          <NoteAttachedResults
                            results={note.attachedResults ?? []}
                            variant="list"
                          />
                          <Show when={note.text.trim()}>
                            <SafeMarkdown
                              class="patient-note-record__markdown"
                              markdown={note.text}
                            />
                          </Show>
                          <Show
                            when={
                              (recordImages().get(note.id)?.length ?? 0) > 0 ||
                              (recordFiles().get(note.id)?.length ?? 0) > 0
                            }
                          >
                            <div class="patient-note-record-inline-files">
                              <For each={recordImages().get(note.id)}>
                                {(image) => (
                                  <NoteInlineImage
                                    image={image}
                                    onOpen={() =>
                                      setTimelineViewer({
                                        kind: 'image',
                                        name: image.name,
                                        src: image.dataUrl,
                                      })
                                    }
                                  />
                                )}
                              </For>
                              <For each={recordFiles().get(note.id)}>
                                {(file) => (
                                  <NoteInlineFile
                                    file={file}
                                    onOpen={() => openTimelineFile(file)}
                                  />
                                )}
                              </For>
                            </div>
                          </Show>
                        </div>
                        <Show when={note.reminder}>
                          {(reminder) => (
                            <button
                              type="button"
                              class="note-reminder-link"
                              classList={{
                                due: isReminderDue(reminder()),
                                done: reminder().completedAt !== null,
                              }}
                              onClick={() => openReminder(note)}
                            >
                              {formatReminderDate(reminder())}
                              <Show when={reminder().notificationEnabled}> · уведомление</Show>
                              <Show when={reminder().completedAt !== null}> · выполнено</Show>
                            </button>
                          )}
                        </Show>
                      </article>
                    )}
                  </For>
                </div>
              </Show>
            </>
          )}
        </Show>
      </Show>

      <Show when={route().kind === 'new-record' || route().kind === 'record'}>
        <Show
          when={editorCard()}
          fallback={
            <div class="notes-route-missing paper-card">
              <p>Карточка или запись не найдена.</p>
              <button type="button" onClick={() => navigateBack(notesMyNotesPath())}>
                Вернуться к заметкам
              </button>
            </div>
          }
        >
          {(card) => {
            const editing = () => route().kind === 'record';
            const note = activeNote;
            const recordActions = (): JSX.Element => (
              <Show when={note()}>
                {(currentNote) => {
                  const noteTitle = () =>
                    currentNote().title || currentNote().text.slice(0, 80) || 'Без названия';
                  const menuActions: readonly AppContextMenuAction[] = [
                    {
                      id: 'history',
                      label: 'История редакций',
                      icon: 'history',
                      onSelect: openRevisionHistory,
                    },
                    {
                      id: 'bookmark',
                      label: 'В избранное и коллекции',
                      icon: 'bookmark',
                      onSelect: () => setNoteBookmarkOpen(true),
                    },
                    {
                      id: 'delete',
                      label: 'Удалить запись',
                      icon: 'trash',
                      danger: true,
                      onSelect: () =>
                        setDeleteTarget({
                          kind: 'note',
                          id: currentNote().id,
                          title: noteTitle(),
                          returnPath: notesPath(card().id),
                        }),
                    },
                  ];
                  return (
                    <>
                      <AppContextMenu
                        actions={menuActions}
                        buttonLabel="Действия с записью"
                        buttonIcon="dots-three"
                        buttonClass="reader-actions__button"
                      >
                        <span class="sr-only">Действия с записью</span>
                      </AppContextMenu>
                      <ItemBookmarkMenu
                        hiddenTrigger
                        open={noteBookmarkOpen()}
                        onOpenChange={setNoteBookmarkOpen}
                        item={{
                          kind: 'note',
                          id: currentNote().id,
                          parentId: card().id,
                          title: noteTitle(),
                        }}
                      />
                    </>
                  );
                }}
              </Show>
            );
            const recordHeading = (): JSX.Element => (
              <Page
                hero={PAGE_HEROES.notes}
                class="notes-route-heading"
                navigation={
                  <button
                    class="notes-route-heading__back knowledge-back-button"
                    type="button"
                    aria-label="Назад к записям"
                    onClick={() => navigateBack(notesPath(card().id))}
                  >
                    <AppGlyph name="arrow-left" />
                  </button>
                }
                parent={{ label: card().title, href: notesPath(card().id) }}
                title={
                  <input
                    type="text"
                    class="notes-route-heading__title-input"
                    value={recordTitleDraft()}
                    placeholder="Новая запись"
                    aria-label="Название записи"
                    onInput={(event) => setRecordTitleDraft(event.currentTarget.value)}
                    onBlur={commitRecordTitle}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        commitRecordTitle();
                        event.currentTarget.blur();
                      }
                    }}
                  />
                }
                titleFill
                actions={recordActions()}
              />
            );
            // Tags, reminder chip and attachments belong to the record, not to one editor mode.
            const recordTags = (): JSX.Element => (
              <div class="patient-note-form__categories">
                <div class="patient-note-form__categories-control">
                  <For each={noteCategories()}>
                    {(category, index) => (
                      <span class="patient-note-form__category">
                        <NoteCategoryLabel category={category} />
                        <button
                          type="button"
                          class="patient-note-form__category-remove"
                          data-no-press=""
                          aria-label={`Удалить тег «${category}»`}
                          title={`Удалить тег «${category}»`}
                          onClick={() =>
                            setNoteCategories((current) =>
                              current.filter((_, categoryIndex) => categoryIndex !== index()),
                            )
                          }
                        >
                          <AppGlyph name="close" class="patient-note-form__category-remove-icon" />
                        </button>
                      </span>
                    )}
                  </For>
                  <input
                    id="patient-note-categories"
                    class="patient-note-form__categories-input"
                    type="text"
                    aria-label="Теги записи"
                    value={noteCategoryInput()}
                    placeholder={noteCategories().length > 0 ? '+ тег' : '# добавить тег'}
                    onInput={(event) => {
                      event.currentTarget.value = handleNoteCategoriesInput(
                        event.currentTarget.value,
                      );
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && noteCategoryInput().trim()) {
                        event.preventDefault();
                        event.currentTarget.value = handleNoteCategoriesInput(
                          `${noteCategoryInput()} `,
                        );
                      }
                    }}
                  />
                </div>
              </div>
            );
            const recordReminderChip = (): JSX.Element => {
              const persisted = () => activeNote()?.reminder;
              const chipDateLabel = (): string => {
                const draftLabel = formatDraftReminderLabel(reminderDate(), reminderTime());
                if (draftLabel) return draftLabel;
                const saved = persisted();
                return saved ? formatReminderDate(saved) : '';
              };
              const due = (): boolean => {
                const saved = persisted();
                return Boolean(saved && isReminderDue(saved));
              };
              const done = (): boolean => {
                const saved = persisted();
                return Boolean(saved && saved.completedAt !== null && !reminderDate());
              };
              const visible = (): boolean => Boolean(chipDateLabel());
              return (
                <Show when={visible()}>
                  <div
                    class="note-reminder-chip"
                    classList={{
                      'note-reminder-chip--due': due(),
                      'note-reminder-chip--done': done(),
                    }}
                  >
                    <button
                      type="button"
                      class="note-reminder-chip__main"
                      aria-label={`Изменить напоминание: ${chipDateLabel()}`}
                      onClick={openReminderModal}
                    >
                      <AppGlyph name="clock" class="note-reminder-chip__icon" />
                      <span class="note-reminder-chip__text">
                        Напоминание: {chipDateLabel()}
                        <Show when={reminderNoteText().trim()}>
                          {' · '}
                          {reminderNoteText().trim()}
                        </Show>
                        <Show when={done()}> · выполнено</Show>
                      </span>
                    </button>
                    <Show when={!done()}>
                      <button
                        type="button"
                        class="note-reminder-chip__remove"
                        aria-label="Убрать напоминание"
                        title="Убрать напоминание"
                        onClick={removeEditorReminder}
                      >
                        <AppGlyph name="close" class="note-reminder-chip__remove-icon" />
                      </button>
                    </Show>
                  </div>
                </Show>
              );
            };
            const recordExtras = (): JSX.Element => (
              <NoteImagePicker
                files={pendingImages()}
                images={noteImages()}
                savedFiles={recordFilesForActive()}
                error={imageError()}
                onFilesChange={setPendingImages}
                onError={setImageError}
              />
            );
            const recordResults = (): JSX.Element => (
              <Show when={note()}>
                {(currentNote) => (
                  <NoteAttachedResults
                    results={currentNote().attachedResults ?? []}
                    variant="editor"
                  />
                )}
              </Show>
            );
            const recordRelatedDocuments = (): JSX.Element => (
              <Show when={note()}>
                {(currentNote) => (
                  <div class="patient-record-editor-aside">
                    <Show
                      when={relatedDocumentsLoading() || relatedDocuments(currentNote()).length > 0}
                    >
                      <div class="patient-note-related paper-card">
                        <span>По теме:</span>
                        <Show
                          when={!relatedDocumentsLoading()}
                          fallback={
                            <span class="patient-note-related__loading" role="status">
                              Подбираем документы по теме…
                            </span>
                          }
                        >
                          <For each={relatedDocuments(currentNote())}>
                            {(document) => (
                              <button
                                type="button"
                                onClick={() => openDocumentOverlay(document.id)}
                              >
                                {document.title}
                              </button>
                            )}
                          </For>
                        </Show>
                      </div>
                    </Show>
                  </div>
                )}
              </Show>
            );
            return (
              <>
                <Show when={!editorFullscreen()}>{recordHeading()}</Show>
                <div class="patient-note-form patient-record-editor">
                  <Show when={!editorFullscreen()}>
                    {recordTags()}
                    {recordReminderChip()}
                    {recordResults()}
                  </Show>
                  <NoteMarkdownEditor
                    onExitFullscreen={() => navigateBack(notesPath(card().id))}
                    onFullscreenChange={setEditorFullscreen}
                    titleValue={recordTitleDraft()}
                    titlePlaceholder="Новая запись"
                    onTitleChange={setRecordTitleDraft}
                    onTitleCommit={commitRecordTitle}
                    fullscreenChromeActions={recordActions}
                    fullscreenHeader={() => (
                      <>
                        {recordTags()}
                        {recordReminderChip()}
                        {recordResults()}
                      </>
                    )}
                    fullscreenFooter={() => (
                      <>
                        {recordExtras()}
                        {recordRelatedDocuments()}
                      </>
                    )}
                    exitFullscreenLabel="Назад к записям"
                    autofocus={!editing()}
                    label={editing() ? 'Текст записи' : `Новая заметка для ${card().title}`}
                    printTitle={recordTitleDraft()}
                    printDate={(() => {
                      const current = note();
                      return formatDate(current?.createdAt ?? new Date().toISOString());
                    })()}
                    recordingOwnerId={(() => {
                      const current = note();
                      return current ? `note:${current.id}` : `new:${card().id}`;
                    })()}
                    value={noteDraft()}
                    onChange={handleNoteDraftChange}
                    documents={documents()}
                    priorityDocumentIds={note()?.relatedDocumentIds ?? []}
                    onSaveDrawing={(file, previous) => {
                      const noteId = activeNote()?.id;
                      if (noteId) {
                        const save = previous?.id
                          ? replaceNoteFile(previous.id, file).then(() => undefined)
                          : addNoteFiles(noteId, [file]).then(() => undefined);
                        return save.then(() => refreshImages());
                      }
                      setPendingImages((current) => {
                        const previousFile = previous?.pendingFile;
                        if (!previousFile) return [...current, file];
                        const index = current.indexOf(previousFile);
                        if (index < 0) return [...current, file];
                        return current.map((item, currentIndex) =>
                          currentIndex === index ? file : item,
                        );
                      });
                      return;
                    }}
                    onOpenLink={(target) => {
                      window.location.hash = target;
                    }}
                    onOpenImages={() =>
                      document
                        .querySelector<HTMLInputElement>('[data-note-image-picker-input="true"]')
                        ?.click()
                    }
                    fileAttachments={editorFileAttachments()}
                    hasReminder={hasActiveReminder()}
                    onOpenReminders={openReminderModal}
                    onRecordAudio={(file, ownerId) => {
                      let noteId = ownerId.startsWith('note:') ? ownerId.slice('note:'.length) : '';
                      if (!noteId && ownerId === `new:${card().id}`) {
                        // A voice recording may be the first content of a note. Materialize its id
                        // before persisting so the editor can remove/transcribe that exact file.
                        flushNoteEditors();
                        clearTimeout(autosaveTimer);
                        commitEditor(true, true);
                        noteId = activeNote()?.id ?? '';
                      }
                      if (noteId) {
                        return addNoteFiles(noteId, [file])
                          .then((records) => {
                            refreshImages();
                            return records[0]?.id;
                          })
                          .catch((cause) => {
                            setImageError(
                              cause instanceof Error
                                ? cause.message
                                : 'Не удалось сохранить запись.',
                            );
                            return undefined;
                          });
                      }
                      setPendingImages((current) => [...current, file]);
                      return undefined;
                    }}
                    onRemoveRecording={(file, ownerId, persistedFileId) => {
                      if (persistedFileId) {
                        void deleteNoteFile(persistedFileId)
                          .then(() => refreshImages())
                          .catch((cause) => {
                            setImageError(
                              cause instanceof Error ? cause.message : 'Не удалось удалить запись.',
                            );
                          });
                        return;
                      }
                      if (ownerId.startsWith('new:')) {
                        setPendingImages((current) => current.filter((item) => item !== file));
                      }
                    }}
                  />
                  <Show when={!editorFullscreen()}>
                    {recordExtras()}
                    {recordRelatedDocuments()}
                  </Show>
                </div>

                <NoteRevisionDialog
                  open={historyOpen()}
                  revisions={revisions()}
                  onRestore={restoreRevision}
                  onClose={() => setHistoryOpen(false)}
                />

                <OverlayDialog
                  open={reminderOpen()}
                  title="Напоминание"
                  subtitle="Запись появится в списке дел заметок"
                  class="note-reminder-dialog"
                  onClose={() => setReminderOpen(false)}
                >
                  <div class="note-reminder-dialog__body">
                    <Show when={note()?.reminder}>
                      {(reminder) => {
                        const currentNote = note();
                        return (
                          <Show when={currentNote}>
                            {(savedNote) => (
                              <button
                                type="button"
                                class="note-reminder-link"
                                classList={{
                                  due: isReminderDue(reminder()),
                                  done: reminder().completedAt !== null,
                                }}
                                onClick={() => {
                                  setReminderOpen(false);
                                  openReminder(savedNote());
                                }}
                              >
                                {formatReminderDate(reminder())}
                                <Show when={reminder().notificationEnabled}> · уведомление</Show>
                                <Show when={reminder().completedAt !== null}> · выполнено</Show>
                              </button>
                            )}
                          </Show>
                        );
                      }}
                    </Show>
                    <fieldset class="note-reminder-dialog__presets" aria-label="Быстрый выбор даты">
                      <For
                        each={
                          [
                            { label: 'Через 1 день', days: 1 },
                            { label: 'Через 3 дня', days: 3 },
                            { label: 'Через 1 неделю', days: 7 },
                          ] as const
                        }
                      >
                        {(preset) => (
                          <button
                            type="button"
                            class="note-reminder-dialog__preset"
                            onClick={() => {
                              const next = reminderPreset(preset.days);
                              setModalReminderDate(next.date);
                              setModalReminderTime(next.time);
                            }}
                          >
                            {preset.label}
                          </button>
                        )}
                      </For>
                    </fieldset>
                    <ReminderFields
                      date={modalReminderDate()}
                      time={modalReminderTime()}
                      notificationMessage={notificationMessage()}
                      onDateChange={setModalReminderDate}
                      onTimeChange={setModalReminderTime}
                    />
                    <UiTextField
                      name="reminder-note"
                      label="Комментарий к напоминанию"
                      placeholder="Например: контроль анализов"
                      value={modalReminderNote()}
                      onInput={(event) => setModalReminderNote(event.currentTarget.value)}
                    />
                    <Show when={modalReminderEvaluation().error}>
                      {(message) => (
                        <p class="note-reminder-dialog__error" role="alert">
                          {message()}
                        </p>
                      )}
                    </Show>
                    <div class="note-reminder-dialog__actions">
                      <Show
                        when={
                          Boolean(reminderDate()) ||
                          Boolean(note()?.reminder && note()?.reminder?.completedAt === null)
                        }
                      >
                        <Button
                          class="note-reminder-dialog__remove"
                          type="button"
                          variant="danger"
                          onClick={removeEditorReminder}
                        >
                          Удалить
                        </Button>
                      </Show>
                      <Button
                        class="patient-note-action patient-note-action--primary"
                        type="button"
                        variant="primary"
                        disabled={modalReminderEvaluation().value === null}
                        onClick={() => {
                          const evaluated = modalReminderEvaluation().value;
                          if (!evaluated) return;
                          const nextDate = modalReminderDate();
                          const nextTime = modalReminderTime();
                          const nextNote = modalReminderNote().trim();
                          setReminderDate(nextDate);
                          setReminderTime(nextTime);
                          setReminderNoteText(nextNote);
                          const currentNote = note();
                          void enableReminderNotification().then((notificationGranted) => {
                            setReminderNotificationGranted(notificationGranted);
                            if (currentNote) {
                              setNoteReminder(
                                currentNote.id,
                                evaluated.dueAt,
                                evaluated.allDay,
                                notificationGranted,
                              );
                            }
                            setReminderOpen(false);
                          });
                        }}
                      >
                        {note()?.reminder || reminderDate() ? 'Сохранить' : 'Установить'}
                      </Button>
                    </div>
                  </div>
                </OverlayDialog>
              </>
            );
          }}
        </Show>
      </Show>

      <AttachmentViewerDialog state={timelineViewer()} onClose={() => setTimelineViewer(null)} />

      <OverlayDialog
        open={creating()}
        title="Новая заметка"
        subtitle="Название поможет найти её потом"
        class="patient-card-dialog"
        onClose={() => setCreating(false)}
      >
        {' '}
        <form
          class="patient-note-form patient-card-create-form"
          onSubmit={(event) => {
            event.preventDefault();
            const title = event.currentTarget.elements.namedItem('title');
            setCreating(false);
            if (!(title instanceof HTMLInputElement)) return;
            // Open the first record straight away: a new note exists to be written in.
            const created = createPatientCard(title.value).cards[0];
            if (created) navigate(withNotesFullscreen(notesPath(created.id, 'new'), true));
          }}
        >
          <UiTextField
            name="title"
            label="Название заметки"
            hideLabel
            placeholder="Например: Разбор случая, план на неделю"
            required
          />
          <div class="patient-note-form-actions">
            <Button type="submit" variant="primary">
              Создать
            </Button>
          </div>
        </form>
      </OverlayDialog>

      <ConfirmationDialog
        open={deleteTarget() !== null}
        title={deleteTarget()?.kind === 'card' ? 'Удалить карточку?' : 'Удалить запись?'}
        description={
          deleteTarget()?.kind === 'card'
            ? `Карточка «${deleteTarget()?.title}», все её записи, файлы, изображения и расшифровки будут удалены с этого устройства. Перед удалением карточку можно экспортировать отдельной кнопкой. Отменить это действие нельзя.`
            : `Запись «${deleteTarget()?.title}» и её локальные файлы, изображения и расшифровки будут удалены с этого устройства. Отменить это действие нельзя.`
        }
        confirmLabel="Удалить"
        danger
        onConfirm={confirmDelete}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      />

      <OverlayDialog
        open={reminderNote() !== null}
        title="Напоминание"
        subtitle={reminderNote()?.title || reminderNote()?.text.slice(0, 80) || ''}
        class="reminder-dialog"
        onClose={() => setReminderNoteId(null)}
      >
        <Show when={reminderNote()?.reminder}>
          {(reminder) => (
            <div class="reminder-dialog-body">
              <Show
                when={reminder().completedAt === null}
                fallback={
                  <p>
                    Выполнено {formatDate(reminder().completedAt ?? '')}
                    <Show when={reminder().completionNote}> — {reminder().completionNote}</Show>
                  </p>
                }
              >
                <p class="reminder-dialog-due" classList={{ due: isReminderDue(reminder()) }}>
                  Срок: {formatReminderDate(reminder())}
                  <Show when={reminder().notificationEnabled}> · системное уведомление</Show>
                </p>
                <form
                  class="patient-note-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const note = reminderNote();
                    if (note) completeNoteReminder(note.id, completionDraft());
                    setCompletionDraft('');
                    setReminderNoteId(null);
                  }}
                >
                  <NoteTextArea
                    name="completion"
                    label="Чем закрыто напоминание"
                    value={completionDraft()}
                    onChange={setCompletionDraft}
                    placeholder="Состояние, результат, условие завершения"
                  />
                  <div class="patient-note-form-actions">
                    <Button type="submit" variant="primary">
                      Выполнено
                    </Button>
                  </div>
                </form>
              </Show>
            </div>
          )}
        </Show>
      </OverlayDialog>
    </section>
  );
}
