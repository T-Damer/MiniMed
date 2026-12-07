import type { MedicalDocumentSummary } from '@localmed/contracts';
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  type JSX,
  onCleanup,
  onMount,
  Show,
} from 'solid-js';
import { Portal } from 'solid-js/web';
import { toast } from 'solid-sonner';

import { AppBreadcrumbs } from '@/components/AppBreadcrumbs';
import { AppGlyph, type AppGlyphName } from '@/components/AppGlyph';
import { AudioWaveformPlayer } from '@/components/AudioWaveformPlayer';
import { ConfirmationDialog } from '@/components/ConfirmationDialog';
import { DictationButton } from '@/components/DictationButton';
import { OverlayDialog } from '@/components/OverlayDialog';
import { ScrollStripArrows } from '@/components/ScrollStripArrows';
import { AsrModelCard } from '@/features/asr/AsrModelCard';
import { asrInstall } from '@/features/asr/asr-model-install';
import { isAsrReady, transcribeBlob } from '@/features/asr/asr-models';
import { toastMicrophoneError } from '@/features/conversations/microphone-toast';
import { documentSectionHeadingTag } from '@/features/library/document-display';
import {
  DocumentReaderChromeShell,
  useDocumentReaderChrome,
} from '@/features/library/document-reader-chrome';
import { SafeMarkdown } from '@/features/library/SafeMarkdown';
import { AttachmentViewerDialog, type ViewerState } from '@/features/notes/NoteAttachmentViewer';
import { NoteDrawingEditor, NoteDrawingPreview } from '@/features/notes/NoteDrawingEditor';
import { NoteSearchToggle, NoteTextSearch } from '@/features/notes/NoteTextSearch';
import {
  createDrawingFile,
  createEmptyDrawing,
  type DrawingDocument,
  parseDrawingBlob,
} from '@/features/notes/note-drawing';
import { registerNoteEditorFlush } from '@/features/notes/note-editor-flush';
import {
  findNoteLinkTargets,
  loadNoteLinkSources,
  NOTE_LINK_KIND_LABEL,
  type NoteLinkTarget,
  normalizeRu,
  noteLinkMarkdown,
} from '@/features/notes/note-link-targets';
import { buildNotePrintHtml } from '@/features/notes/note-print';
import { markdownOpensWithTitle } from '@/features/notes/note-title-heading';
import type { NoteWysiwyg } from '@/features/notes/note-wysiwyg';
import {
  createNoteWysiwyg,
  EMPTY_NOTE_MARKS,
  type NoteWysiwygMarks,
} from '@/features/notes/note-wysiwyg';
import { isNotesFullscreenRoute, withNotesFullscreen } from '@/features/notes/notes-routing';
import { VoiceRecordingButton } from '@/features/notes/VoiceRecordingButton';
import { PrintManager } from '@/features/printing/print-manager';
import { formatByteSize } from '@/i18n/format-number';
import { openDocumentOverlay } from '@/state/document-navigation';
import { parseDocumentReadRoute } from '@/state/document-route';
import '@/styles/note-markdown-editor.css';

export interface EditorFileAttachment {
  readonly key: string;
  readonly name: string;
  readonly kind: 'image' | 'video' | 'audio' | 'pdf' | 'text' | 'download' | 'drawing';
  readonly src?: string;
  readonly sizeBytes: number;
  readonly datesLabel: string;
  readonly viewer: ViewerState;
  readonly drawing?: EditorDrawingAttachment;
}

export interface EditorDrawingAttachment {
  readonly id?: string;
  readonly name: string;
  readonly blob: Blob;
  readonly pendingFile?: File;
}

interface NoteMarkdownEditorProps {
  readonly label: string;
  readonly printTitle?: string;
  readonly printDate?: string;
  /** Uses A4 with 1 cm margins and exposes print next to the embedded template editor. */
  readonly templatePrint?: boolean;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly documents: readonly MedicalDocumentSummary[];
  readonly priorityDocumentIds?: readonly string[];
  readonly onOpenImages?: () => void;
  readonly onOpenFiles?: () => void;
  readonly fileAttachments?: readonly EditorFileAttachment[];
  readonly onSaveDrawing?: (file: File, previous?: EditorDrawingAttachment) => void | Promise<void>;
  /** Opens a route pinned on a drawing after it was saved; defaults to plain navigation. */
  readonly onOpenLink?: (route: string) => void;
  readonly recordingOwnerId?: string;
  readonly onRecordAudio?: (
    file: File,
    ownerId: string,
  ) => string | undefined | Promise<string | undefined>;
  readonly onRemoveRecording?: (file: File, ownerId: string, persistedFileId?: string) => void;
  readonly onOpenReminders?: () => void;
  readonly hasReminder?: boolean;
  /** Editable note title rendered directly in the fullscreen header bar. */
  readonly titleValue?: string;
  readonly titlePlaceholder?: string;
  readonly onTitleChange?: (value: string) => void;
  readonly onTitleCommit?: () => void;
  /** Extra icon actions rendered beside search in the fullscreen header bar. */
  readonly fullscreenChromeActions?: () => JSX.Element;
  /** Where «Назад» leads from the full-screen editor; without it, back only leaves full screen. */
  readonly onExitFullscreen?: () => void;
  /**
   * Asked before «Назад» or Escape leaves full screen; `false` keeps the editor open (the host
   * asks about unsaved text first and closes the editor itself).
   */
  readonly confirmExitFullscreen?: () => boolean;
  /**
   * Opens straight into the full-page editor (a document edited as a page, not as a note). The
   * host owns that state, so the address carries no full-screen flag for it.
   */
  readonly startFullscreen?: boolean;
  readonly exitFullscreenLabel?: string;
  /** Lets the host hide what lies under the full-screen editor from focus and assistive tech. */
  readonly onFullscreenChange?: (fullscreen: boolean) => void;
  /** Record metadata shown above and below the text while editing full screen. */
  readonly fullscreenHeader?: () => JSX.Element;
  /** Put the caret into the text as soon as the editor opens (a brand-new record). */
  readonly autofocus?: boolean;
  readonly fullscreenFooter?: () => JSX.Element;
  readonly disabled?: boolean;
}

const HEADING_TAGS = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'] as const;

const MAX_MENTIONS = 5;
const MAX_DRAWING_LINK_TARGETS = 12;

interface MentionSuggestion extends NoteLinkTarget {
  readonly markdown: string;
}

type SlashCommandId = 'reminder' | 'voice' | 'attachment' | 'file' | 'drawing';

interface SlashCommand {
  readonly id: SlashCommandId;
  readonly label: string;
  readonly hint: string;
  readonly aliases: readonly string[];
  readonly icon: AppGlyphName;
}

const SLASH_COMMANDS: readonly SlashCommand[] = [
  {
    id: 'reminder',
    label: 'Напоминание',
    hint: 'Добавить задачу или напоминание',
    aliases: ['reminder', 'задача', 'напомнить'],
    icon: 'clock',
  },
  {
    id: 'voice',
    label: 'Голос',
    hint: 'Записать голосовую заметку',
    aliases: ['voice', 'голос', 'аудио'],
    icon: 'waveform',
  },
  {
    id: 'attachment',
    label: 'Вложение',
    hint: 'Добавить изображение или вложение',
    aliases: ['attachment', 'вложение', 'изображение', 'картинка'],
    icon: 'file-plus',
  },
  {
    id: 'file',
    label: 'Файл',
    hint: 'Добавить файл из устройства',
    aliases: ['file', 'файл', 'документ'],
    icon: 'file-text',
  },
  {
    id: 'drawing',
    label: 'Схема',
    hint: 'Нарисовать и сохранить редактируемую схему',
    aliases: ['drawing', 'draw', 'схема', 'рисунок', 'чертёж', 'чертеж'],
    icon: 'paint-brush',
  },
];

interface PendingRecording {
  readonly file: File;
  readonly url: string;
  readonly ownerId: string;
  readonly persistedFileId?: string;
}

const FILE_BLOCK_GLYPHS: Record<EditorFileAttachment['kind'], AppGlyphName> = {
  image: 'image',
  video: 'film-slate',
  audio: 'music-notes',
  pdf: 'file-text',
  text: 'file-text',
  download: 'file-plus',
  drawing: 'paint-brush',
};

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`;
  return formatByteSize(bytes);
}

interface TocEntry {
  readonly anchor: string;
  readonly label: string;
  readonly depth: number;
}

interface WysiwygFieldProps {
  readonly label: string;
  readonly initialValue: string;
  readonly latest: () => string;
  readonly disabled: boolean;
  readonly onChange: (markdown: string) => void;
  readonly onReady: (instance: NoteWysiwyg | null) => void;
  readonly onInput?: () => void;
  readonly onKeyDown?: (event: KeyboardEvent) => void;
  readonly autofocus?: boolean;
}

function WysiwygField(props: WysiwygFieldProps): JSX.Element {
  let host!: HTMLDivElement;
  const instanceRef: { current: NoteWysiwyg | null } = { current: null };

  const handleKeyDown = (event: KeyboardEvent): void => {
    props.onKeyDown?.(event);
    if (event.defaultPrevented) return;
    if (event.key !== 'Enter' || event.shiftKey) return;
    if (instanceRef.current?.escapeQuoteOnEnter()) event.preventDefault();
  };

  const handleInput = (): void => props.onInput?.();

  const handleLinkClick = (event: MouseEvent): void => {
    const anchor = (event.target as HTMLElement | null)?.closest('a');
    if (!anchor) return;
    const href = anchor.getAttribute('href');
    if (!href?.startsWith('#')) return;
    event.preventDefault();
    event.stopPropagation();
    const route = parseDocumentReadRoute(href);
    if (route && route.kind === 'official') {
      openDocumentOverlay(route.documentId, route.section ?? null);
      return;
    }
    window.location.hash = href;
  };

  // The editor reports its text after a short pause; this reports it now (reload, tab hidden,
  // route change) so the draft written from it is never one pause behind.
  // How the editor writes the text it was opened with. The serializer spells some Markdown its own
  // way («________» becomes «\_\_\_…»): text nobody has touched is no change either.
  let untouched: { readonly source: string; readonly serialized: string } | undefined;
  const flush = (): void => {
    const markdown = instanceRef.current?.getMarkdown();
    if (markdown === undefined) return;
    if (untouched && untouched.source === props.latest() && untouched.serialized === markdown)
      return;
    // The serializer ends a document with a newline the stored text lacks: that alone is no change.
    if (markdown.trimEnd() !== props.latest().trimEnd()) props.onChange(markdown);
  };

  onMount(() => {
    onCleanup(registerNoteEditorFlush(flush));
    host.addEventListener('click', handleLinkClick);
    host.addEventListener('keydown', handleKeyDown, true);
    host.addEventListener('input', handleInput);
    onCleanup(() => {
      host.removeEventListener('click', handleLinkClick);
      host.removeEventListener('keydown', handleKeyDown, true);
      host.removeEventListener('input', handleInput);
    });
    let disposed = false;
    void createNoteWysiwyg({
      root: host,
      label: props.label,
      initialValue: props.initialValue,
      editable: () => !props.disabled,
      onChange: (markdown) => props.onChange(markdown),
      ...(props.autofocus ? { autofocus: true } : {}),
    })
      .then((created) => {
        if (disposed) {
          created.destroy();
          return;
        }
        const freshest = props.latest();
        if (freshest !== props.initialValue) created.setMarkdown(freshest);
        untouched = { source: freshest, serialized: created.getMarkdown() };
        instanceRef.current = created;
        props.onReady(created);
      })
      .catch((cause: unknown) => {
        if (disposed) return;
        toast.error(
          cause instanceof Error ? cause.message : 'Не удалось открыть редактор заметки.',
        );
      });
    onCleanup(() => {
      disposed = true;
      flush();
      instanceRef.current?.destroy();
      props.onReady(null);
    });
  });

  return <div ref={host} class="note-markdown-wysiwyg" />;
}

export function NoteMarkdownEditor(props: NoteMarkdownEditorProps): JSX.Element {
  const [fullscreen, setFullscreenState] = createSignal(
    Boolean(props.startFullscreen) || isNotesFullscreenRoute(),
  );
  const [mentionOpen, setMentionOpen] = createSignal(false);
  const [mentionQuery, setMentionQuery] = createSignal('');
  const [slashOpen, setSlashOpen] = createSignal(false);
  const [slashQuery, setSlashQuery] = createSignal('');
  const [slashActive, setSlashActive] = createSignal(0);
  const [toc, setToc] = createSignal<readonly TocEntry[]>([]);
  const [selectionMenu, setSelectionMenu] = createSignal<{ x: number; y: number } | null>(null);
  const [activeState, setActiveState] = createSignal({
    heading: false,
    strong: false,
    em: false,
    strike: false,
    highlight: false,
  });
  const [historyState, setHistoryState] = createSignal({ canUndo: false, canRedo: false });
  const [selectionMarks, setSelectionMarks] = createSignal<NoteWysiwygMarks>({
    ...EMPTY_NOTE_MARKS,
  });
  const [pendingRecordings, setPendingRecordings] = createSignal<readonly PendingRecording[]>([]);
  const [searchOpen, setSearchOpen] = createSignal(false);
  const [deleteTarget, setDeleteTarget] = createSignal<PendingRecording | null>(null);
  const [asrTarget, setAsrTarget] = createSignal<{
    readonly key: string;
    readonly blob: Blob;
  } | null>(null);
  const [transcribingKey, setTranscribingKey] = createSignal<string | null>(null);
  const [mentionActive, setMentionActive] = createSignal(0);
  const [fileViewer, setFileViewer] = createSignal<ViewerState | null>(null);
  const [drawingEditor, setDrawingEditor] = createSignal<{
    readonly document: DrawingDocument;
    readonly attachment?: EditorDrawingAttachment;
  } | null>(null);

  let wysiwyg: NoteWysiwyg | null = null;
  let editorSurfaceRoot: HTMLElement | undefined;
  let lastEmitted = props.value;
  let tocRefreshTimer: ReturnType<typeof setTimeout> | undefined;
  const [text, setText] = createSignal(props.value);
  const [recordingOwnerId, setRecordingOwnerId] = createSignal('');

  const setFullscreen = (enabled: boolean): void => {
    setFullscreenState(enabled);
    const currentHash = window.location.hash;
    const nextHash = withNotesFullscreen(currentHash, enabled);
    if (nextHash === currentHash) return;
    const currentHistoryState = window.history.state;
    const nextHistoryState =
      currentHistoryState && typeof currentHistoryState === 'object' ? currentHistoryState : {};
    window.history.replaceState({ ...nextHistoryState, noteFullscreen: enabled }, '', nextHash);
  };

  /** «Назад» / Escape: the host may keep the editor open (unsaved text) or close it itself. */
  const exitFullscreen = (): void => {
    if (props.confirmExitFullscreen && !props.confirmExitFullscreen()) return;
    setFullscreen(false);
    props.onExitFullscreen?.();
  };

  createEffect(() => props.onFullscreenChange?.(fullscreen()));
  onCleanup(() => props.onFullscreenChange?.(false));

  const chrome = useDocumentReaderChrome({
    sectionSelector:
      '.note-markdown-wysiwyg__surface h1, .note-markdown-wysiwyg__surface h2, .note-markdown-wysiwyg__surface h3, .note-markdown-wysiwyg__surface h4, .note-markdown-wysiwyg__surface h5, .note-markdown-wysiwyg__surface h6',
    outlineItemAttr: 'data-section-anchor',
    scrollSpyWhen: fullscreen,
  });

  const emit = (value: string): void => {
    lastEmitted = value;
    setText(value);
    props.onChange(value);
    scheduleTocRefresh();
  };

  const openNewDrawing = (): void => {
    if (!props.onSaveDrawing || props.disabled) return;
    setDrawingEditor({ document: createEmptyDrawing() });
  };

  const openExistingDrawing = async (attachment: EditorDrawingAttachment): Promise<void> => {
    if (!props.onSaveDrawing || props.disabled) return;
    const document = await parseDrawingBlob(attachment.blob);
    if (!document) {
      toast.error(`Не удалось открыть схему «${attachment.name}».`);
      return;
    }
    setDrawingEditor({ document, attachment });
  };

  const saveDrawing = async (
    document: DrawingDocument,
    attachment?: EditorDrawingAttachment,
  ): Promise<void> => {
    if (!props.onSaveDrawing) return;
    const name =
      attachment?.name ?? `Схема-${new Date().toISOString().slice(0, 10)}.excalidraw.json`;
    await props.onSaveDrawing(createDrawingFile(document, name), attachment);
    setDrawingEditor(null);
  };

  createEffect(() => {
    const incoming = props.value;
    if (incoming === lastEmitted) return;
    lastEmitted = incoming;
    setText(incoming);
    if (wysiwyg && wysiwyg.getMarkdown() !== incoming) wysiwyg.setMarkdown(incoming);
    scheduleTocRefresh();
  });

  createEffect(() => {
    if (!fullscreen()) return;
    document.documentElement.classList.add('note-editor-fullscreen');
    onCleanup(() => document.documentElement.classList.remove('note-editor-fullscreen'));
    scheduleTocRefresh();
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      event.preventDefault();
      setMentionOpen(false);
      setSlashOpen(false);
      setSlashQuery('');
      setSlashActive(0);
      setSelectionMenu(null);
      exitFullscreen();
    };
    document.addEventListener('keydown', onKeyDown);
    onCleanup(() => document.removeEventListener('keydown', onKeyDown));
  });

  onMount(() => {
    const stateTimer = window.setInterval(() => {
      setActiveState(
        wysiwyg?.activeState() ?? {
          heading: false,
          strong: false,
          em: false,
          strike: false,
          highlight: false,
        },
      );
      setHistoryState(
        wysiwyg
          ? { canUndo: wysiwyg.canUndo(), canRedo: wysiwyg.canRedo() }
          : { canUndo: false, canRedo: false },
      );
      if (selectionMenu()) {
        setSelectionMarks(wysiwyg?.marksForRange() ?? { ...EMPTY_NOTE_MARKS });
      }
    }, 400);
    onCleanup(() => window.clearInterval(stateTimer));
    const refreshSelectionMenu = (): void => {
      const selection = document.getSelection();
      if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
        setSelectionMenu(null);
        return;
      }
      const range = selection.getRangeAt(0);
      const surface = editorSurfaceRoot?.querySelector('.note-markdown-wysiwyg__surface');
      if (surface?.contains(range.commonAncestorContainer) !== true || props.disabled) {
        setSelectionMenu(null);
        return;
      }
      const rect = range.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) {
        setSelectionMenu(null);
        return;
      }
      setSelectionMenu({ x: rect.left + rect.width / 2, y: rect.top });
    };
    document.addEventListener('selectionchange', refreshSelectionMenu);
    const dismissSelectionMenuOnScroll = (): void => {
      setSelectionMenu(null);
    };
    window.addEventListener('scroll', dismissSelectionMenuOnScroll, {
      capture: true,
      passive: true,
    });
    onCleanup(() => {
      document.removeEventListener('selectionchange', refreshSelectionMenu);
      window.removeEventListener('scroll', dismissSelectionMenuOnScroll, { capture: true });
    });
    scheduleTocRefresh();
  });

  onCleanup(() => {
    if (tocRefreshTimer !== undefined) clearTimeout(tocRefreshTimer);
  });

  const refreshToc = (attempt = 0): void => {
    const surface = editorSurfaceRoot?.querySelector<HTMLElement>(
      '.note-markdown-wysiwyg__surface',
    );
    if (!surface && attempt < 10) {
      setTimeout(() => refreshToc(attempt + 1), 120);
      return;
    }
    const headings = surface
      ? Array.from(surface.querySelectorAll<HTMLElement>(HEADING_TAGS.join(',')))
      : [];
    const usedIds = new Set<string>();
    setToc(
      headings.map((heading, index) => {
        let anchor = heading.id;
        if (!anchor || usedIds.has(anchor)) {
          anchor = `note-heading-${index + 1}`;
          heading.id = anchor;
        }
        usedIds.add(anchor);
        return {
          anchor,
          label: (heading.textContent ?? '').trim() || 'Без названия',
          depth: Number(heading.tagName.slice(1)) || 1,
        };
      }),
    );
  };

  const scheduleTocRefresh = (): void => {
    if (tocRefreshTimer !== undefined) clearTimeout(tocRefreshTimer);
    tocRefreshTimer = setTimeout(() => {
      tocRefreshTimer = undefined;
      refreshToc();
    }, 300);
  };

  const suggestions = createMemo<readonly MentionSuggestion[]>(() => {
    if (!mentionOpen()) return [];
    return findNoteLinkTargets(
      loadNoteLinkSources(props.documents, props.priorityDocumentIds),
      mentionQuery(),
      MAX_MENTIONS,
    ).map((target) => ({ ...target, markdown: noteLinkMarkdown(target) }));
  });

  const insertSuggestion = (suggestion: MentionSuggestion): void => {
    wysiwyg?.deleteBeforeCursor();
    wysiwyg?.insert(`${suggestion.markdown} `);
    setMentionOpen(false);
    setMentionQuery('');
    setMentionActive(0);
    wysiwyg?.focus();
  };

  const slashSuggestions = createMemo(() => {
    const needle = normalizeRu(slashQuery().trim());
    return SLASH_COMMANDS.filter(
      (command) =>
        needle.length === 0 ||
        [command.label, ...command.aliases].some((field) => normalizeRu(field).includes(needle)),
    );
  });

  const closeSlashMenu = (focus = true): void => {
    setSlashOpen(false);
    setSlashQuery('');
    setSlashActive(0);
    if (focus) wysiwyg?.focus();
  };

  const syncSlashMenu = (): void => {
    if (props.disabled) return;
    const match = /(?:^|\s)\/([\p{L}\p{N}_-]*)$/u.exec(wysiwyg?.textBeforeCursor() ?? '');
    if (!match) {
      if (slashOpen()) closeSlashMenu(false);
      return;
    }
    setSlashQuery(match[1] ?? '');
    setSlashOpen(true);
  };

  const moveSlashActive = (delta: number): void => {
    const total = slashSuggestions().length;
    if (total === 0) return;
    setSlashActive((current) => Math.min(total - 1, Math.max(0, current + delta)));
  };

  const activateSlashCommand = (command: SlashCommand): void => {
    wysiwyg?.deleteBeforeCursor('/');
    closeSlashMenu(false);
    if (command.id === 'drawing') {
      openNewDrawing();
      return;
    }
    if (command.id === 'reminder') {
      if (props.onOpenReminders) {
        props.onOpenReminders();
      } else {
        wysiwyg?.insert('- [ ] Напоминание: ');
        wysiwyg?.focus();
      }
      return;
    }
    if (command.id === 'voice') {
      const scope = editorSurfaceRoot?.closest<HTMLElement>('.note-markdown-editor');
      const voiceButton = scope?.querySelector<HTMLButtonElement>(
        '[data-note-voice-button="true"]',
      );
      if (voiceButton) {
        voiceButton.click();
        return;
      }
      toast.info('Голосовая запись недоступна в этом редакторе.');
      return;
    }
    const openFiles =
      command.id === 'attachment'
        ? (props.onOpenImages ?? props.onOpenFiles)
        : (props.onOpenFiles ?? props.onOpenImages);
    if (openFiles) {
      openFiles();
      return;
    }
    toast.info('Добавление файлов недоступно в этом редакторе.');
  };

  const handleEditorKeyDown = (event: KeyboardEvent): void => {
    if (!slashOpen()) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      moveSlashActive(1);
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      moveSlashActive(-1);
      return;
    }
    if (event.key === 'Enter') {
      const command = slashSuggestions()[slashActive()];
      if (!command) return;
      event.preventDefault();
      activateSlashCommand(command);
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeSlashMenu();
    }
  };

  createEffect(() => {
    if (!slashOpen()) return;
    const total = slashSuggestions().length;
    setSlashActive((current) => Math.min(total - 1, Math.max(0, current)));
  });

  createEffect(() => {
    if (!mentionOpen()) return;
    suggestions();
    setMentionActive(0);
  });

  createEffect(() => {
    if (!mentionOpen()) return;
    const active = document.querySelector('.note-markdown-editor__mention--active');
    active?.scrollIntoView({ block: 'nearest' });
  });

  // Clicks outside the popup (and its toolbar trigger) dismiss it.
  createEffect(() => {
    if (!mentionOpen()) return;
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (target.closest('.note-markdown-editor__mentions')) return;
      if (target.closest('.note-editor-mention-button')) return;
      setMentionOpen(false);
      setMentionQuery('');
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    onCleanup(() => document.removeEventListener('pointerdown', onPointerDown, true));
  });

  createEffect(() => {
    if (!slashOpen()) return;
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (target.closest('.note-markdown-editor__slash-menu')) return;
      if (target.closest('.note-markdown-wysiwyg__surface')) return;
      closeSlashMenu(false);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    onCleanup(() => document.removeEventListener('pointerdown', onPointerDown, true));
  });

  const openMentionMenu = (): void => {
    setMentionQuery('');
    setMentionActive(0);
    setMentionOpen(true);
  };

  const closeMentionMenu = (): void => {
    setMentionOpen(false);
    setMentionQuery('');
    setMentionActive(0);
    wysiwyg?.focus();
  };

  const moveMentionActive = (delta: number): void => {
    const total = suggestions().length;
    if (total === 0) return;
    setMentionActive((current) => Math.min(total - 1, Math.max(0, current + delta)));
  };

  const handleMentionSearchKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      moveMentionActive(1);
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      moveMentionActive(-1);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      const suggestion = suggestions()[mentionActive()];
      if (suggestion) insertSuggestion(suggestion);
      return;
    }
    if (event.key === 'Escape') {
      event.stopPropagation();
      closeMentionMenu();
    }
  };

  /** Attachments shown inline under the text; fresh recordings are already bubbles. */
  const visibleFileAttachments = createMemo(() => {
    const attachments = props.fileAttachments ?? [];
    if (attachments.length === 0) return [];
    const pendingIds = new Set(
      pendingRecordings()
        .map((recording) => recording.persistedFileId)
        .filter((id): id is string => Boolean(id)),
    );
    return attachments.filter((file) => !pendingIds.has(file.key.replace(/^file:/u, '')));
  });

  const handleRecordingComplete = (file: File): void => {
    const ownerId = recordingOwnerId();
    setRecordingOwnerId('');
    const recording: PendingRecording = { file, ownerId, url: URL.createObjectURL(file) };
    setPendingRecordings((current) => [...current, recording]);
    wysiwyg?.ensureTrailingParagraph();
    void Promise.resolve(props.onRecordAudio?.(file, ownerId))
      .then((persistedFileId) => {
        if (!persistedFileId) return;
        setPendingRecordings((current) =>
          current.map((item) => (item === recording ? { ...item, persistedFileId } : item)),
        );
      })
      .catch((cause: unknown) => {
        toast.error(cause instanceof Error ? cause.message : 'Не удалось сохранить запись.');
      });
  };

  const removeRecording = (recording: PendingRecording): void => {
    URL.revokeObjectURL(recording.url);
    setPendingRecordings((current) => current.filter((item) => item !== recording));
    props.onRemoveRecording?.(recording.file, recording.ownerId, recording.persistedFileId);
  };

  const handleTranscribe = async (key: string, blob: Blob): Promise<void> => {
    if (transcribingKey() !== null) return;
    if (!isAsrReady()) {
      setAsrTarget({ key, blob });
      return;
    }
    setTranscribingKey(key);
    try {
      const output = await transcribeBlob(blob, { singleSpeaker: true });
      const text = output.text.trim();
      if (!text) {
        toast.error('Речь не распознана.');
        return;
      }
      wysiwyg?.insert(`${text} `);
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'Не удалось расшифровать запись.');
    } finally {
      setTranscribingKey(null);
    }
  };

  createEffect(() => {
    const target = asrTarget();
    if (!target || asrInstall.phase() !== 'ready' || !isAsrReady()) return;
    setAsrTarget(null);
    void handleTranscribe(target.key, target.blob);
  });

  onCleanup(() => {
    for (const recording of pendingRecordings()) URL.revokeObjectURL(recording.url);
  });

  const transcribeButton = (key: string, name: string, blob: Blob): JSX.Element => (
    <button
      type="button"
      class="note-voice-bubble__transcribe"
      aria-label={`Расшифровать запись «${name}»`}
      title="Расшифровать речь"
      disabled={Boolean(props.disabled) || transcribingKey() !== null}
      aria-busy={transcribingKey() === key}
      onClick={() => void handleTranscribe(key, blob)}
    >
      <AppGlyph name="text-aa" class="note-voice-bubble__transcribe-icon" />
    </button>
  );

  const renderFileAttachment = (file: EditorFileAttachment): JSX.Element => {
    const viewer = file.viewer;
    if (file.kind === 'audio' && viewer.kind === 'audio') {
      return (
        <div class="note-voice-bubble">
          <AudioWaveformPlayer src={viewer.src} label={file.name} compact />
          <Show when={viewer.record?.blob}>
            {(blob) => transcribeButton(file.key, file.name, blob())}
          </Show>
          <button
            type="button"
            class="note-voice-bubble__details"
            aria-label={`Открыть «${file.name}»`}
            title={file.name}
            onClick={() => setFileViewer(viewer)}
          >
            <AppGlyph name="dots-three" class="note-voice-bubble__details-icon" />
          </button>
        </div>
      );
    }
    const drawing = file.drawing;
    if (file.kind === 'drawing' && drawing) {
      return (
        <button
          type="button"
          class="note-drawing-attachment"
          aria-label={`Открыть схему «${file.name}»`}
          title={file.name}
          disabled={props.disabled}
          onClick={() => void openExistingDrawing(drawing)}
        >
          <span class="note-drawing-attachment__preview">
            <NoteDrawingPreview blob={drawing.blob} label={file.name} />
          </span>
          <span class="note-drawing-attachment__info">
            <strong class="note-drawing-attachment__name">{file.name}</strong>
            <small class="note-drawing-attachment__hint">Открыть и изменить схему</small>
            <small class="note-drawing-attachment__hint">{file.datesLabel}</small>
          </span>
        </button>
      );
    }
    return (
      <button
        type="button"
        class="note-file-block paper-card"
        aria-label={`Открыть «${file.name}»`}
        title={file.name}
        onClick={() => setFileViewer(file.viewer)}
      >
        <span class={`note-file-block__thumb note-file-kind--${file.kind}`} aria-hidden="true">
          <Show
            when={file.kind === 'image' && file.src}
            fallback={
              <AppGlyph name={FILE_BLOCK_GLYPHS[file.kind]} class="note-file-block__glyph" />
            }
          >
            {(src) => <img class="note-file-block__image" src={src()} alt="" loading="lazy" />}
          </Show>
        </span>
        <span class="note-file-block__info">
          <strong class="note-file-block__name">{file.name}</strong>
          <small class="note-file-block__meta">{file.datesLabel}</small>
          <small class="note-file-block__meta">{formatFileSize(file.sizeBytes)}</small>
        </span>
      </button>
    );
  };

  const scrollToHeading = (index: number): void => {
    const entry = toc()[index];
    if (!entry) return;
    chrome.scrollTo(entry.anchor);
  };

  const handlePrint = (): void => {
    const surface = editorSurfaceRoot?.querySelector<HTMLElement>(
      '.note-markdown-wysiwyg__surface',
    );
    if (!surface) {
      toast.error('Не удалось открыть окно печати.');
      return;
    }
    const clone = surface.cloneNode(true) as HTMLElement;
    for (const node of Array.from(clone.querySelectorAll('.ProseMirror-trailingBreak')))
      node.remove();
    for (const [selector, className] of [
      ['h1, h2, h3, h4, h5, h6', 'note-print__heading'],
      ['blockquote', 'note-print__blockquote'],
      ['pre', 'note-print__pre'],
      ['code', 'note-print__code'],
      ['table', 'note-print__table'],
      ['th, td', 'note-print__table-cell'],
      ['img', 'note-print__image'],
      ['hr', 'note-print__rule'],
    ] as const) {
      for (const node of Array.from(clone.querySelectorAll<HTMLElement>(selector))) {
        node.classList.add(className);
      }
    }
    const printTitle = props.printTitle === undefined ? props.label : props.printTitle;
    const printed = PrintManager.html(
      buildNotePrintHtml(printTitle, props.printDate, clone.innerHTML, props.templatePrint),
      printTitle.trim() || 'Заметка',
    );
    if (!printed) toast.error('Не удалось открыть окно печати.');
  };

  const fullscreenTitle = (): string | null => {
    const title = props.printTitle === undefined ? props.label : props.printTitle.trim();
    return title || null;
  };
  /** The page title, unless the text already opens with it as its first heading. */
  const fullscreenPageTitle = (): string | null => {
    const title = fullscreenTitle();
    return title && !markdownOpensWithTitle(text(), title) ? title : null;
  };

  const [toolbarStrip, setToolbarStrip] = createSignal<HTMLDivElement>();

  const formattingToolbar = (
    variant: 'embedded' | 'fullscreen',
    stripRef?: (element: HTMLDivElement) => void,
  ): JSX.Element => {
    const toolGroupClass =
      variant === 'fullscreen'
        ? 'note-markdown-editor__tool-group note-markdown-editor__tool-group--fullscreen'
        : 'note-markdown-editor__tool-group note-markdown-editor__tool-group--embedded';

    return (
      <div
        ref={stripRef}
        class="note-markdown-editor__toolbar"
        classList={{
          'note-markdown-editor__toolbar--embedded': variant === 'embedded',
          'note-markdown-editor__toolbar--fullscreen': variant === 'fullscreen',
        }}
        role="toolbar"
        aria-orientation={variant === 'fullscreen' ? 'horizontal' : 'vertical'}
        aria-label="Форматирование заметки"
      >
        <Show when={variant === 'embedded'}>
          <button
            class="note-markdown-editor__tool note-markdown-editor__tool--expand"
            type="button"
            aria-label="Развернуть редактор"
            title="На весь экран"
            onClick={() => setFullscreen(true)}
          >
            <AppGlyph name="arrows-out" class="note-markdown-editor__tool-icon" />
          </button>
        </Show>
        <fieldset class={toolGroupClass} aria-label="История изменений">
          <button
            class="note-markdown-editor__tool"
            type="button"
            aria-label="Отменить (Ctrl+Z)"
            title="Отменить"
            disabled={props.disabled || !historyState().canUndo}
            onClick={() => wysiwyg?.undo()}
          >
            <AppGlyph name="arrow-u-up-left" class="note-markdown-editor__tool-icon" />
          </button>
          <button
            class="note-markdown-editor__tool"
            type="button"
            aria-label="Вернуть (Ctrl+Shift+Z)"
            title="Вернуть"
            disabled={props.disabled || !historyState().canRedo}
            onClick={() => wysiwyg?.redo()}
          >
            <AppGlyph name="arrow-u-up-right" class="note-markdown-editor__tool-icon" />
          </button>
        </fieldset>
        <fieldset class={toolGroupClass} aria-label="Форматирование текста">
          <button
            class="note-markdown-editor__tool"
            classList={{ 'note-markdown-editor__tool--active': activeState().heading }}
            type="button"
            aria-label="Заголовок"
            title="Заголовок"
            disabled={props.disabled}
            onClick={() => wysiwyg?.toggleHeading(2)}
          >
            <AppGlyph name="text-h-two" class="note-markdown-editor__tool-icon" />
          </button>
          <button
            class="note-markdown-editor__tool"
            classList={{ 'note-markdown-editor__tool--active': activeState().strong }}
            type="button"
            aria-label="Жирный текст"
            title="Жирный текст"
            disabled={props.disabled}
            onClick={() => wysiwyg?.toggleBold()}
          >
            <AppGlyph name="text-b" class="note-markdown-editor__tool-icon" />
          </button>
          <button
            class="note-markdown-editor__tool"
            classList={{ 'note-markdown-editor__tool--active': activeState().em }}
            type="button"
            aria-label="Курсив"
            title="Курсив"
            disabled={props.disabled}
            onClick={() => wysiwyg?.toggleItalic()}
          >
            <AppGlyph name="text-italic" class="note-markdown-editor__tool-icon" />
          </button>
          <button
            class="note-markdown-editor__tool"
            classList={{ 'note-markdown-editor__tool--active': activeState().highlight }}
            type="button"
            aria-label="Выделить текст"
            title="Выделение"
            disabled={props.disabled}
            onClick={() => wysiwyg?.toggleHighlight()}
          >
            <AppGlyph name="highlighter" class="note-markdown-editor__tool-icon" />
          </button>
        </fieldset>
        <fieldset class={toolGroupClass} aria-label="Списки">
          <button
            class="note-markdown-editor__tool"
            type="button"
            aria-label="Маркированный список"
            title="Маркированный список"
            disabled={props.disabled}
            onClick={() => wysiwyg?.toggleBulletList()}
          >
            <AppGlyph name="list-bullets" class="note-markdown-editor__tool-icon" />
          </button>
          <button
            class="note-markdown-editor__tool"
            type="button"
            aria-label="Нумерованный список"
            title="Нумерованный список"
            disabled={props.disabled}
            onClick={() => wysiwyg?.toggleOrderedList()}
          >
            <AppGlyph name="list-numbers" class="note-markdown-editor__tool-icon" />
          </button>
        </fieldset>
        <fieldset class={toolGroupClass} aria-label="Вставка">
          <button
            class="note-markdown-editor__tool"
            type="button"
            aria-label="Формула LaTeX"
            title="LaTeX"
            disabled={props.disabled}
            onClick={() => wysiwyg?.insert('$x = y$')}
          >
            <AppGlyph name="math-operations" class="note-markdown-editor__tool-icon" />
          </button>
          <Show when={props.onSaveDrawing}>
            <button
              class="note-markdown-editor__tool"
              type="button"
              aria-label="Добавить схему"
              title="Холст и схема"
              disabled={props.disabled}
              onClick={openNewDrawing}
            >
              <AppGlyph name="paint-brush" class="note-markdown-editor__tool-icon" />
            </button>
          </Show>
        </fieldset>
        <fieldset class={toolGroupClass} aria-label="Дополнительные действия">
          <Show when={props.onOpenReminders}>
            <button
              class="note-markdown-editor__tool"
              classList={{ 'note-markdown-editor__tool--active': Boolean(props.hasReminder) }}
              type="button"
              aria-label="Напоминание"
              title="Напоминание"
              disabled={props.disabled}
              onClick={() => props.onOpenReminders?.()}
            >
              <AppGlyph name="clock" class="note-markdown-editor__tool-icon" />
            </button>
          </Show>
          <Show
            when={props.onRecordAudio}
            fallback={
              <DictationButton
                compact
                class="note-markdown-editor__tool"
                label="Надиктовать в заметку"
                disabled={Boolean(props.disabled)}
                onText={(spoken) => {
                  const text = spoken.trim();
                  if (!text) return;
                  wysiwyg?.insert(`${text} `);
                }}
                onError={(message) => toast.error(message)}
              />
            }
          >
            <VoiceRecordingButton
              disabled={Boolean(props.disabled)}
              onComplete={handleRecordingComplete}
              onStart={() => setRecordingOwnerId(props.recordingOwnerId ?? '')}
              onError={(message, openSettings) => {
                setRecordingOwnerId('');
                toastMicrophoneError(message, openSettings ?? false);
              }}
            />
          </Show>
          <button
            class="note-markdown-editor__tool note-editor-mention-button"
            type="button"
            classList={{ 'note-markdown-editor__tool--active': mentionOpen() }}
            aria-label="Упомянуть документ"
            aria-expanded={mentionOpen()}
            title="Упоминание (@)"
            disabled={props.disabled}
            onClick={() => (mentionOpen() ? closeMentionMenu() : openMentionMenu())}
          >
            <AppGlyph name="at" class="note-markdown-editor__tool-icon" />
          </button>
          <Show when={props.onOpenImages}>
            <button
              class="note-markdown-editor__tool"
              type="button"
              aria-label="Добавить изображение"
              title="Изображения"
              disabled={props.disabled}
              onClick={() => props.onOpenImages?.()}
            >
              <AppGlyph name="file-plus" class="note-markdown-editor__tool-icon" />
            </button>
          </Show>
          <Show when={props.onOpenFiles && !props.onOpenImages}>
            <button
              class="note-markdown-editor__tool"
              type="button"
              aria-label="Добавить файл"
              title="Файл"
              disabled={props.disabled}
              onClick={() => props.onOpenFiles?.()}
            >
              <AppGlyph name="file-text" class="note-markdown-editor__tool-icon" />
            </button>
          </Show>
        </fieldset>
        <Show when={variant === 'fullscreen' || props.templatePrint}>
          <button
            type="button"
            class="note-markdown-editor__print-button"
            classList={{
              'note-markdown-editor__print-button--fullscreen': variant === 'fullscreen',
            }}
            aria-label="Распечатать заметку"
            title="Печать"
            onClick={handlePrint}
          >
            <AppGlyph name="printer" class="note-markdown-editor__print-icon" />
          </button>
        </Show>
      </div>
    );
  };

  const mentionPopup = (): JSX.Element => (
    <Show when={mentionOpen()}>
      <div class="note-markdown-editor__mentions" role="listbox" aria-label="Упоминания">
        <div class="note-markdown-editor__mentions-head">
          <input
            class="note-markdown-editor__mentions-search"
            type="text"
            placeholder="Поиск документа, калькулятора, теста, заметки"
            aria-label="Поиск того, что нужно вставить в заметку"
            aria-activedescendant={`mention-option-${mentionActive()}`}
            value={mentionQuery()}
            ref={(element) => {
              queueMicrotask(() => {
                element.focus();
                element.select();
              });
            }}
            onInput={(event) => setMentionQuery(event.currentTarget.value)}
            onKeyDown={handleMentionSearchKeyDown}
          />
          <button
            type="button"
            class="note-markdown-editor__mentions-close"
            aria-label="Закрыть меню упоминаний"
            title="Закрыть"
            onMouseDown={(event) => event.preventDefault()}
            onClick={closeMentionMenu}
          >
            <AppGlyph name="close" class="note-markdown-editor__mentions-close-icon" />
          </button>
        </div>
        <For each={suggestions()}>
          {(suggestion, index) => (
            <button
              class="note-markdown-editor__mention"
              classList={{
                'note-markdown-editor__mention--active': mentionActive() === index(),
              }}
              id={`mention-option-${index()}`}
              type="button"
              role="option"
              aria-selected={mentionActive() === index()}
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setMentionActive(index())}
              onClick={() => insertSuggestion(suggestion)}
            >
              <span class="note-markdown-editor__mention-title">
                {suggestion.detail
                  ? `${suggestion.title} · ${suggestion.detail}`
                  : suggestion.title}
              </span>
              <Show
                when={suggestion.priority}
                fallback={
                  <small class="note-markdown-editor__mention-kind">
                    {NOTE_LINK_KIND_LABEL[suggestion.kind]}
                  </small>
                }
              >
                <small class="note-markdown-editor__mention-priority">из заметки</small>
              </Show>
            </button>
          )}
        </For>
        <Show when={suggestions().length === 0}>
          <p class="note-markdown-editor__mentions-empty">Ничего не найдено.</p>
        </Show>
      </div>
    </Show>
  );

  const slashPopup = (): JSX.Element => (
    <Show when={slashOpen()}>
      <div class="note-markdown-editor__slash-menu" role="listbox" aria-label="Команды вставки">
        <div class="note-markdown-editor__slash-head">
          <strong class="note-markdown-editor__slash-title">Добавить</strong>
          <kbd class="note-markdown-editor__slash-key">/</kbd>
        </div>
        <For each={slashSuggestions()}>
          {(command, index) => (
            <button
              id={`slash-option-${index()}`}
              class="note-markdown-editor__slash-command"
              classList={{
                'note-markdown-editor__slash-command--active': slashActive() === index(),
              }}
              type="button"
              role="option"
              aria-selected={slashActive() === index()}
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setSlashActive(index())}
              onClick={() => activateSlashCommand(command)}
            >
              <span class="note-markdown-editor__slash-icon" aria-hidden="true">
                <AppGlyph name={command.icon} class="note-markdown-editor__slash-icon-glyph" />
              </span>
              <span class="note-markdown-editor__slash-copy">
                <strong class="note-markdown-editor__slash-label">{command.label}</strong>
                <small class="note-markdown-editor__slash-hint">{command.hint}</small>
              </span>
            </button>
          )}
        </For>
        <Show when={slashSuggestions().length === 0}>
          <p class="note-markdown-editor__slash-empty">Команда не найдена.</p>
        </Show>
      </div>
    </Show>
  );

  const wysiwygEditor = (variant: 'embedded' | 'fullscreen'): JSX.Element => (
    <div
      ref={(element) => {
        editorSurfaceRoot = element;
      }}
      class={`note-markdown-editor__wysiwyg-host note-markdown-editor__wysiwyg-host--${variant}`}
      classList={{ 'note-markdown-editor__wysiwyg-host--slash-open': slashOpen() }}
    >
      <Show
        when={!props.disabled}
        fallback={<SafeMarkdown class="note-markdown-editor__readonly-preview" markdown={text()} />}
      >
        <WysiwygField
          autofocus={Boolean(props.autofocus) && variant === 'fullscreen'}
          label={props.label}
          initialValue={text()}
          latest={() => text()}
          disabled={Boolean(props.disabled)}
          onChange={(markdown) => {
            emit(markdown);
            syncSlashMenu();
          }}
          onInput={syncSlashMenu}
          onKeyDown={handleEditorKeyDown}
          onReady={(instance) => {
            wysiwyg = instance;
            scheduleTocRefresh();
          }}
        />
      </Show>
      {slashPopup()}
      {mentionPopup()}
      <Show when={pendingRecordings().length > 0}>
        <div class="note-voice-bubbles">
          <For each={pendingRecordings()}>
            {(recording) => (
              <div class="note-voice-bubble">
                <AudioWaveformPlayer src={recording.url} label={recording.file.name} compact />
                {transcribeButton(recording.url, recording.file.name, recording.file)}
                <button
                  type="button"
                  class="note-voice-bubble__remove"
                  aria-label={`Удалить запись «${recording.file.name}»`}
                  title="Удалить запись"
                  onClick={() => setDeleteTarget(recording)}
                >
                  <AppGlyph name="trash" class="note-voice-bubble__remove-icon" />
                </button>
              </div>
            )}
          </For>
        </div>
      </Show>
      <Show when={visibleFileAttachments().length > 0}>
        <div class="note-file-blocks">
          <For each={visibleFileAttachments()}>{(file) => renderFileAttachment(file)}</For>
        </div>
      </Show>
      <AttachmentViewerDialog
        state={fileViewer()}
        onClose={() => setFileViewer(null)}
        onInsertTranscript={(value) => {
          wysiwyg?.insert(`${value} `);
          setFileViewer(null);
        }}
      />
      <ConfirmationDialog
        open={Boolean(deleteTarget())}
        title="Удалить запись?"
        description={`«${deleteTarget()?.file.name ?? ''}» будет удалена безвозвратно.`}
        confirmLabel="Удалить"
        danger
        onConfirm={() => {
          const target = deleteTarget();
          setDeleteTarget(null);
          if (target) removeRecording(target);
        }}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      />
      <OverlayDialog
        open={asrTarget() !== null}
        title="Нужна модель расшифровки"
        onClose={() => setAsrTarget(null)}
      >
        <AsrModelCard compact />
      </OverlayDialog>
    </div>
  );

  const embeddedEditor = (): JSX.Element => (
    <section class="note-markdown-editor">
      <div class="note-markdown-editor__workspace">
        {wysiwygEditor('embedded')}
        {formattingToolbar('embedded')}
      </div>
    </section>
  );

  const fullscreenEditor = (): JSX.Element => (
    <DocumentReaderChromeShell
      class="note-markdown-editor note-markdown-editor--fullscreen document-page page-surface page-grain"
      ariaLabel="Полноэкранный редактор заметки"
      chrome={chrome}
      searchOpen={searchOpen}
      chromeClassList={{ 'note-markdown-editor__chrome': true }}
      onBack={exitFullscreen}
      {...(props.exitFullscreenLabel ? { backLabel: props.exitFullscreenLabel } : {})}
      onBackIntercept={() => {
        if (!searchOpen()) return false;
        setSearchOpen(false);
        return true;
      }}
      breadcrumbs={
        props.onTitleChange ? (
          <input
            type="text"
            class="note-markdown-editor__title-input"
            value={props.titleValue ?? ''}
            placeholder={props.titlePlaceholder ?? 'Новая запись'}
            aria-label="Название записи"
            disabled={props.disabled}
            onInput={(event) => props.onTitleChange?.(event.currentTarget.value)}
            onBlur={() => props.onTitleCommit?.()}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                props.onTitleCommit?.();
                wysiwyg?.focus();
              }
            }}
          />
        ) : (
          <AppBreadcrumbs items={[{ label: fullscreenTitle() ?? 'Новая запись' }]} />
        )
      }
      headerSearchSlot={
        <div class="note-markdown-editor__header-actions">
          <Show
            when={searchOpen()}
            fallback={
              <>
                <NoteSearchToggle onToggle={() => setSearchOpen(true)} />
                {props.fullscreenChromeActions?.()}
              </>
            }
          >
            <NoteTextSearch
              surface={() =>
                editorSurfaceRoot?.querySelector<HTMLElement>('.note-markdown-wysiwyg__surface') ??
                undefined
              }
              onClose={() => setSearchOpen(false)}
            />
          </Show>
        </div>
      }
      bodyPrefix={
        <div class="note-markdown-editor__chrome-tools">
          <div class="scroll-strip">
            {formattingToolbar('fullscreen', setToolbarStrip)}
            <ScrollStripArrows target={toolbarStrip} label="инструменты" />
          </div>
        </div>
      }
      showLayout
      outlineNav={
        <Show
          when={toc().length > 0}
          fallback={
            <p class="document-overlay-outline-empty">
              Добавьте заголовок — он появится в оглавлении.
            </p>
          }
        >
          <For each={toc()}>
            {(item, index) => {
              const headingTag = documentSectionHeadingTag(item.depth - 1);
              return (
                <button
                  type="button"
                  data-section-anchor={item.anchor}
                  class={`document-overlay-outline-section-button document-overlay-outline-section-button--${headingTag}`}
                  classList={{
                    'document-overlay-outline-section-button--active':
                      chrome.activeAnchor() === item.anchor,
                  }}
                  aria-current={chrome.activeAnchor() === item.anchor ? 'location' : undefined}
                  onClick={() => scrollToHeading(index())}
                >
                  <span class="document-overlay-outline-section-number">
                    {String(index() + 1).padStart(2, '0')}
                  </span>
                  <span class="document-overlay-outline-section-button__label">{item.label}</span>
                </button>
              );
            }}
          </For>
        </Show>
      }
      content={
        <article ref={chrome.setPaper} class="document-overlay-paper">
          <Show when={!props.onTitleChange ? fullscreenPageTitle() : null}>
            {(title) => <h1 class="document-overlay-paper__title">{title()}</h1>}
          </Show>
          {props.fullscreenHeader?.()}
          <div class="note-markdown-editor__fullscreen-content">{wysiwygEditor('fullscreen')}</div>
          {props.fullscreenFooter?.()}
        </article>
      }
    />
  );

  return (
    <>
      <Show when={fullscreen()} fallback={embeddedEditor()}>
        <Portal>{fullscreenEditor()}</Portal>
      </Show>
      <Show when={selectionMenu()}>
        {(position) => (
          <Portal>
            <div
              class="note-selection-menu"
              role="toolbar"
              aria-label="Форматирование выделенного текста"
              style={{ left: `${position().x}px`, top: `${position().y}px` }}
            >
              <button
                type="button"
                class="note-selection-menu__button"
                classList={{ 'note-selection-menu__button--active': selectionMarks().strong }}
                aria-label="Жирный текст"
                title="Жирный текст"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  wysiwyg?.toggleBold();
                  setSelectionMarks(wysiwyg?.marksForRange() ?? { ...EMPTY_NOTE_MARKS });
                }}
              >
                B
              </button>
              <button
                type="button"
                class="note-selection-menu__button note-selection-menu__button--italic"
                classList={{ 'note-selection-menu__button--active': selectionMarks().em }}
                aria-label="Курсив"
                title="Курсив"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  wysiwyg?.toggleItalic();
                  setSelectionMarks(wysiwyg?.marksForRange() ?? { ...EMPTY_NOTE_MARKS });
                }}
              >
                I
              </button>
              <button
                type="button"
                class="note-selection-menu__button"
                classList={{ 'note-selection-menu__button--active': selectionMarks().highlight }}
                aria-label="Выделить цветом"
                title="Выделение"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  wysiwyg?.toggleHighlight();
                  setSelectionMarks(wysiwyg?.marksForRange() ?? { ...EMPTY_NOTE_MARKS });
                }}
              >
                <AppGlyph name="highlighter" class="note-selection-menu__icon" />
              </button>
              <button
                type="button"
                class="note-selection-menu__button note-selection-menu__button--strike"
                classList={{ 'note-selection-menu__button--active': selectionMarks().strike }}
                aria-label="Зачёркнутый текст"
                title="Зачёркнутый"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  wysiwyg?.toggleStrikethrough();
                  setSelectionMarks(wysiwyg?.marksForRange() ?? { ...EMPTY_NOTE_MARKS });
                }}
              >
                S
              </button>
            </div>
          </Portal>
        )}
      </Show>
      <Show when={drawingEditor()} keyed>
        {(current) => (
          <NoteDrawingEditor
            initial={current.document}
            title={current.attachment?.name ?? 'Новая схема'}
            onSave={(document) => saveDrawing(document, current.attachment)}
            onCancel={() => setDrawingEditor(null)}
            findLinkTargets={(query) =>
              findNoteLinkTargets(
                loadNoteLinkSources(props.documents, props.priorityDocumentIds),
                query,
                MAX_DRAWING_LINK_TARGETS,
              )
            }
            onOpenLink={(route) => {
              if (props.onOpenLink) props.onOpenLink(route);
              else window.location.hash = route;
            }}
          />
        )}
      </Show>
    </>
  );
}
