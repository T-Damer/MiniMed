import type { TextRange } from '@localmed/contracts';
import {
  batch,
  createEffect,
  createMemo,
  createSignal,
  For,
  type JSX,
  lazy,
  on,
  onCleanup,
  onMount,
  Show,
  Suspense,
} from 'solid-js';
import { toast } from 'solid-sonner';
import { AppBreadcrumbs } from '@/components/AppBreadcrumbs';
import type { AppContextMenuAction } from '@/components/AppContextMenu';
import { AppGlyph } from '@/components/AppGlyph';
import { compactBreadcrumbItems } from '@/components/app-breadcrumb-items';
import { Button } from '@/components/Button';
import { DocumentCrumbs } from '@/components/DocumentCrumbs';
import { QueryHighlightedText } from '@/components/HighlightedText';
import { notifyWithOpen } from '@/components/notify';
import { OverlayDialog } from '@/components/OverlayDialog';
import {
  createReaderBookmark,
  ReaderActionsMenu,
  ReaderTitleRow,
} from '@/features/collections/ReaderItemActions';
import { DocumentFindBar, type DocumentFindResultState } from '@/features/library/DocumentFindBar';
import { DocumentHighlightsSheet } from '@/features/library/DocumentHighlightsSheet';
import { type DocumentFindUnit, rangesForFindUnit } from '@/features/library/document-find';
import { navigateDocumentReaderBack } from '@/features/library/document-reader-back';
import {
  DocumentReaderChromeShell,
  useDocumentReaderChrome,
} from '@/features/library/document-reader-chrome';
import { isDesktopReaderLayout } from '@/features/library/document-reader-outline';
import { uniformReaderPageModel } from '@/features/library/document-reader-position';
import {
  DEFAULT_DOCUMENT_TEXT_SCALE,
  DOCUMENT_TEXT_SCALE_LEVELS,
  markMedicalImageViewerActive,
  markUserDocumentPdf,
  setTwoPageMode,
  useDocumentBookReadingMode,
} from '@/features/library/document-reading-mode';
import { MediaViewer } from '@/features/library/document-rich-block';
import { MedicalImageViewerSkeleton } from '@/features/library/MedicalImageViewerSkeleton';
import { PaginatedTextEditor } from '@/features/library/PaginatedTextEditor';
import { PinchZoomSurface } from '@/features/library/PinchZoomSurface';
import { ReaderSectionPath } from '@/features/library/ReaderSectionPath';
import { isRichDocumentMime, RichDocumentRenderer } from '@/features/library/RichDocumentRenderer';
import {
  type ParsedMarkdownDocument,
  parseMarkdownDocument,
  parseMarkdownDocumentAsync,
  SafeMarkdown,
} from '@/features/library/SafeMarkdown';
import { sheetAnchorId } from '@/features/library/SpreadsheetRenderer';
import { UserDocumentHighlights } from '@/features/library/UserDocumentHighlights';
import {
  buildUserDocumentOutlineItems,
  buildUserDocumentPrintHtml,
  escapePrintHtml,
  pageAnchorId,
  pageCanvasId,
  type UserDocumentOutlineItem,
  userDocumentMetaLine,
} from '@/features/library/user-document-reader-helpers';
import {
  openUserLibraryDocument,
  USER_LIBRARY_CATALOG_HASH,
} from '@/features/library/user-library-routing';
import { NoteMarkdownEditor } from '@/features/notes/NoteMarkdownEditor';
import { flushNoteEditors } from '@/features/notes/note-editor-flush';
import { buildNotePrintHtml } from '@/features/notes/note-print';
import { markdownOpensWithTitle } from '@/features/notes/note-title-heading';
import { PdfThumbnails } from '@/features/pdf-viewer/PdfThumbnails';
import { PdfViewer } from '@/features/pdf-viewer/PdfViewer';
import { openPdfInSystem } from '@/features/pdf-viewer/pdf-actions';
import { pdfPageIndexFromUnitId } from '@/features/pdf-viewer/pdf-find-state';
import { createPdfViewerModel } from '@/features/pdf-viewer/pdf-viewer-model';
import { PrintManager } from '@/features/printing/print-manager';
import { navigateBack, visitRoute } from '@/state/app-back';
import { createDebouncedSaver } from '@/state/debounced-saver';
import type { DocumentTrail } from '@/state/document-trail';
import { saveBlobAsFile, shareSystemFile } from '@/state/native-share';
import { setMedicalImageStatusBar } from '@/state/native-system-ui';
import { onPageLeave } from '@/state/page-leave-flush';
import {
  addUserLibraryFile,
  getUserLibraryDocument,
  getUserLibraryFile,
  isUserLibraryDicomFile,
  isUserLibraryImageMime,
  isUserLibraryPdfMime,
  isUserLibraryTextLikeMime,
  isUserLibraryVolumeFile,
  listUserLibraryPages,
  peekUserLibraryDocument,
  renameUserLibraryDocument,
  saveUserLibraryDraft,
  USER_LIBRARY_EVENT,
  USER_LIBRARY_TEMPLATES_FOLDER_ID,
  type UserLibraryDocument,
  type UserLibraryPage,
  type UserLibraryWordBox,
  userLibraryFileAccept,
  userLibraryFileCapability,
  userLibraryProgressFraction,
} from '@/state/user-library';
import type { UserLibraryReaderAction } from '@/state/user-library-capabilities';
import { extractUserLibraryText, isEditableUserLibraryFile } from '@/state/user-library-formats';
import type { UserDocumentHighlight } from '@/state/user-library-highlights';
import { normalizeUserLibraryName } from '@/state/user-library-name';
import { joinUserLibraryTextPages } from '@/state/user-library-text-pages';

const DicomViewer = lazy(() => import('@/features/library/DicomViewer'));
const VolumeViewer = lazy(() => import('@/features/library/VolumeViewer'));

interface UserDocumentReaderProps {
  readonly documentId: string;
  readonly initialPageIndex?: number;
  readonly trail?: DocumentTrail | null;
  readonly origin?: {
    readonly catalogLabel: string;
    readonly catalogHref: string;
  };
  readonly onNavigate?: (href: string) => void;
  readonly onTitle?: (title: string) => void;
}

const emptyFindState: DocumentFindResultState = {
  query: '',
  mode: 'exact',
  matches: [],
  activeIndex: 0,
  loading: false,
};

function statusBanner(libraryDocument: UserLibraryDocument): string {
  if (libraryDocument.status === 'inspecting') {
    return 'Читаем файл… Страницы и текст появятся после первичного разбора.';
  }
  if (libraryDocument.status === 'ocr') {
    const done = libraryDocument.nativeTextPages + libraryDocument.ocrDonePages;
    return (
      'Распознаём текст: ' +
      done +
      ' из ' +
      libraryDocument.pageCount +
      ' страниц. Документ можно читать уже сейчас.'
    );
  }
  return '';
}

function navigateHref(props: UserDocumentReaderProps, href: string): void {
  if (props.onNavigate) {
    props.onNavigate(href);
    return;
  }
  window.location.hash = href;
}

function wordUnitId(pageAnchor: string, wordIndex: number): string {
  return `${pageAnchor}:${wordIndex}`;
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === 'string'
        ? resolve(reader.result)
        : reject(new Error('Не удалось подготовить изображение к печати.'));
    reader.onerror = () => reject(new Error('Не удалось подготовить изображение к печати.'));
    reader.readAsDataURL(blob);
  });
}

function WordOverlay(props: {
  readonly pageAnchor: string;
  readonly words: readonly UserLibraryWordBox[];
  readonly interactive: boolean;
  readonly hitUnitIds: () => ReadonlySet<string>;
  readonly activeUnitId: () => string | undefined;
}): JSX.Element {
  return (
    <div
      class="user-document-reader__word-layer"
      classList={{ 'user-document-reader__word-layer--selection-disabled': !props.interactive }}
    >
      <For each={props.words}>
        {(word, index) => {
          const unitId = () => wordUnitId(props.pageAnchor, index());
          return (
            <span
              class="user-document-reader__word"
              classList={{
                'user-document-reader__word--hit': props.hitUnitIds().has(unitId()),
                'user-document-reader__word--current': props.activeUnitId() === unitId(),
                'user-document-reader__word--selection-disabled': !props.interactive,
              }}
              style={{
                left: `${String(word.x * 100)}%`,
                top: `${String(word.y * 100)}%`,
                width: `${String(word.w * 100)}%`,
                height: `${String(word.h * 100)}%`,
              }}
            >
              {word.text}
            </span>
          );
        }}
      </For>
    </div>
  );
}

export function UserDocumentReader(props: UserDocumentReaderProps): JSX.Element {
  const origin = props.origin;
  const [libraryDocument, setLibraryDocument] = createSignal<UserLibraryDocument | null>(
    peekUserLibraryDocument(props.documentId),
  );
  const [pages, setPages] = createSignal<readonly UserLibraryPage[]>([]);
  const [imageUrl, setImageUrl] = createSignal<string | null>(null);
  const [loadError, setLoadError] = createSignal<string | null>(null);
  const [findState, setFindState] = createSignal<DocumentFindResultState>(emptyFindState);
  const [findOpen, setFindOpen] = createSignal(false);
  const [highlightsOpen, setHighlightsOpen] = createSignal(false);
  const [fullscreen, setFullscreen] = createSignal(false);
  const [draftOpen, setDraftOpen] = createSignal(false);
  const [draftText, setDraftText] = createSignal('');
  const [draftTitle, setDraftTitle] = createSignal('');
  let savedText = '';
  let savedTitle = '';
  let disposed = false;
  const [draftDirty, setDraftDirty] = createSignal(false);
  const [draftSaving, setDraftSaving] = createSignal(false);
  const [draftError, setDraftError] = createSignal<string | null>(null);
  const [discardOpen, setDiscardOpen] = createSignal(false);
  const [leaveAction, setLeaveAction] = createSignal<'close' | 'navigate' | null>(null);
  const [pendingNavigation, setPendingNavigation] = createSignal<string | null>(null);
  const [imageLightboxOpen, setImageLightboxOpen] = createSignal(false);
  const [presentationPreviewSlide, setPresentationPreviewSlide] = createSignal<HTMLElement | null>(
    null,
  );
  const [sheetNames, setSheetNames] = createSignal<readonly string[]>([]);
  const [activeSheetName, setActiveSheetName] = createSignal('');
  const [epubOutlineItems, setEpubOutlineItems] = createSignal<readonly UserDocumentOutlineItem[]>(
    [],
  );
  let navigateEpub: ((href: string) => void) | null = null;
  const [parsedMarkdown, setParsedMarkdown] = createSignal<ParsedMarkdownDocument | null>(null);
  let markdownParseGeneration = 0;
  let draftFileInput: HTMLInputElement | undefined;
  const pdfModel = createPdfViewerModel({
    resumeKey: () => `user:${props.documentId}`,
    initialPage: () =>
      props.initialPageIndex === undefined ? undefined : props.initialPageIndex + 1,
  });

  const meta = (): UserLibraryDocument | null => libraryDocument();
  const readerCapability = createMemo(() => {
    const current = meta();
    return userLibraryFileCapability(current?.mimeType ?? '', current?.fileName ?? '');
  });
  const hasReaderAction = (action: UserLibraryReaderAction): boolean =>
    readerCapability().reader.actions.includes(action);
  const isTemplateDocument = (): boolean => meta()?.folderId === USER_LIBRARY_TEMPLATES_FOLDER_ID;
  const isMarkdown = (): boolean => readerCapability().reader.renderer === 'markdown';
  const isPaperPage = (): boolean => isMarkdown() || readerCapability().reader.renderer === 'text';
  const isSheet = (): boolean => readerCapability().reader.renderer === 'sheet';
  const isDicom = (): boolean => {
    const current = meta();
    return current ? isUserLibraryDicomFile(current.mimeType, current.fileName) : false;
  };
  const isVolume = (): boolean => {
    const current = meta();
    return current ? isUserLibraryVolumeFile(current.mimeType, current.fileName) : false;
  };
  const isMedicalImage = (): boolean => isDicom() || isVolume();
  const markdownText = createMemo(() =>
    pages()
      .map((page) => page.text)
      .join('\n'),
  );
  /** The text opens with the title as its own first heading: the page does not repeat it. */
  const titleInText = createMemo(() => {
    const current = meta();
    return Boolean(
      current && isMarkdown() && markdownOpensWithTitle(markdownText(), current.title),
    );
  });
  const draftSourceText = createMemo(() => {
    const pageTexts = pages().map((page) => page.text);
    return readerCapability().reader.renderer === 'docx'
      ? joinUserLibraryTextPages(pageTexts)
      : pageTexts.join('\n');
  });
  const markdownAnchor = createMemo(() => {
    const firstPage = pages()[0];
    return firstPage ? pageAnchorId(props.documentId, firstPage.pageIndex) : undefined;
  });
  createEffect(() => {
    const source = isMarkdown() ? markdownText() : '';
    const generation = ++markdownParseGeneration;
    setParsedMarkdown(null);
    void parseMarkdownDocumentAsync(source)
      .then((parsed) => {
        if (generation === markdownParseGeneration) setParsedMarkdown(parsed);
      })
      .catch(() => {
        if (generation === markdownParseGeneration)
          setParsedMarkdown(parseMarkdownDocument(source));
      });
    onCleanup(() => {
      if (generation === markdownParseGeneration) markdownParseGeneration += 1;
    });
  });
  const editableSource = createMemo(() => {
    const current = meta();
    return current ? isEditableUserLibraryFile(current.fileName, current.mimeType) : false;
  });
  // RTF also uses the text renderer, but editing it loses formatting: keep explicit saving there.
  const autosaveNote = (): boolean =>
    editableSource() && isPaperPage() && readerCapability().textExtraction === 'plain';
  const draftFormatHint = (): string => {
    const current = meta();
    if (!current) return '';
    if (/\.docx$/iu.test(current.fileName)) {
      return 'Разрывы страниц сохранены. Сложное форматирование исходного файла не переносится: сохранится текстовый черновик в том же формате.';
    }
    if (/\.rtf$/iu.test(current.fileName)) {
      return 'Сложное форматирование исходного файла не переносится: сохранится текстовый черновик в том же формате.';
    }
    return 'Изменения остаются черновиком и попадут в файл только после явного сохранения.';
  };

  const openDraftFiles = (): void => draftFileInput?.click();

  const handleDraftFiles = (files: FileList | null): void => {
    const folderId = meta()?.folderId ?? null;
    for (const file of Array.from(files ?? [])) {
      void addUserLibraryFile(file, folderId)
        .then((saved) =>
          notifyWithOpen(`Файл «${file.name}» добавлен.`, () =>
            openUserLibraryDocument({ documentId: saved.id, title: saved.title }),
          ),
        )
        .catch((cause: unknown) => {
          toast.error(cause instanceof Error ? cause.message : 'Не удалось добавить файл.');
        });
    }
  };

  const outlineItems = createMemo(() => {
    const current = meta();
    if (!current) return [];
    if (isMarkdown()) return parsedMarkdown()?.outline ?? [];
    if (readerCapability().reader.renderer === 'epub') return epubOutlineItems();
    if (isSheet()) {
      return sheetNames().map((sheetName) => ({
        anchor: sheetAnchorId(current.id, sheetName),
        label: sheetName,
        depth: 1,
        searchTexts: [sheetName],
      }));
    }
    return buildUserDocumentOutlineItems(
      current.mimeType,
      pages(),
      isUserLibraryPdfMime(current.mimeType)
        ? { documentId: current.id, visualPageCount: pdfModel.pageCount() }
        : { documentId: current.id },
    );
  });

  const findUnits = createMemo((): readonly DocumentFindUnit[] => {
    const current = meta();
    if (!current) return [];
    const titleUnit: DocumentFindUnit = { id: current.id, text: current.title };
    if (isUserLibraryTextLikeMime(current.mimeType, current.fileName)) {
      return [
        titleUnit,
        ...pages().map((page) => ({
          id: pageAnchorId(page.documentId, page.pageIndex),
          text: page.text,
        })),
      ];
    }
    if (isUserLibraryPdfMime(current.mimeType)) {
      // Whole pages of the PDF's own text (phrases match across lines); scanned pages without a
      // text layer fall back to the recognised words, which the OCR overlay highlights.
      const units: DocumentFindUnit[] = [titleUnit, ...pdfModel.findUnits()];
      const textless = pdfModel.textlessPages();
      for (const page of pages()) {
        if (!textless.has(page.pageIndex)) continue;
        const anchor = pageAnchorId(current.id, page.pageIndex);
        (page.words ?? []).forEach((word, wordIndex) => {
          units.push({ id: wordUnitId(anchor, wordIndex), text: word.text });
        });
      }
      return units;
    }
    if (isUserLibraryImageMime(current.mimeType)) {
      const units: DocumentFindUnit[] = [titleUnit];
      const words = pages().find((page) => page.pageIndex === 0)?.words ?? [];
      const anchor = pageAnchorId(current.id, 0);
      words.forEach((word, wordIndex) => {
        units.push({ id: wordUnitId(anchor, wordIndex), text: word.text });
      });
      return units;
    }
    return [titleUnit];
  });

  const findSearchable = createMemo(() => {
    const current = meta();
    if (!current) return false;
    const searchKind = readerCapability().reader.search;
    if (searchKind === 'none') return false;
    if (isUserLibraryPdfMime(current.mimeType)) return pdfModel.pageCount() > 0;
    if (searchKind === 'text') {
      return pages().some((page) => page.text.trim().length > 0);
    }
    return pages().some(
      (page) =>
        page.text.trim().length > 0 ||
        (page.words?.some((word) => word.text.trim().length > 0) ?? false),
    );
  });
  createEffect(() => {
    const medicalImageActive = isMedicalImage();
    markMedicalImageViewerActive(medicalImageActive);
    setMedicalImageStatusBar(medicalImageActive);
  });
  onCleanup(() => {
    markMedicalImageViewerActive(false);
    setMedicalImageStatusBar(false);
  });
  const readingMode = useDocumentBookReadingMode();
  const bookReadingMode = createMemo(
    () => readingMode.bookMode() && hasReaderAction('reading-mode'),
  );

  createEffect(() => {
    if (!fullscreen()) return;
    const closeOnEscape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setFullscreen(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    onCleanup(() => window.removeEventListener('keydown', closeOnEscape));
  });

  const bookmark = createReaderBookmark();
  const chrome = useDocumentReaderChrome({
    sectionSelector: '[data-user-doc-anchor]',
    outlineItemAttr: 'data-outline-anchor',
    scrollSpyWhen: () =>
      Boolean(meta()) &&
      !isPdf() &&
      readerCapability().reader.renderer !== 'epub' &&
      outlineItems().length > 0,
  });

  const handleSheetNamesChange = (names: readonly string[]): void => {
    setSheetNames(names);
    const next = names.includes(activeSheetName()) ? activeSheetName() : (names[0] ?? '');
    setActiveSheetName(next);
    if (next) chrome.setActiveAnchor(sheetAnchorId(props.documentId, next));
  };

  const handleActiveSheetChange = (name: string): void => {
    setActiveSheetName(name);
    chrome.setActiveAnchor(sheetAnchorId(props.documentId, name));
  };

  const findMatches = createMemo(() => findState().matches);
  const rangesByUnit = createMemo(() => {
    const map = new Map<string, TextRange[]>();
    for (const match of findMatches()) {
      const existing = map.get(match.unitId) ?? [];
      existing.push({ start: match.start, end: match.end });
      map.set(match.unitId, existing);
    }
    return map;
  });

  const hitUnitIds = createMemo(() => new Set(findMatches().map((match) => match.unitId)));

  const activeMatch = createMemo(() => {
    const matches = findMatches();
    const state = findState();
    return matches[state.activeIndex];
  });
  let lastScrolledMatchKey = '';

  createEffect(() => {
    const match = activeMatch();
    const state = findState();
    if (!match || state.loading) {
      if (state.loading) lastScrolledMatchKey = '';
      return;
    }
    const key = `${match.unitId}:${String(match.start)}:${String(state.activeIndex)}`;
    if (key === lastScrolledMatchKey) return;
    lastScrolledMatchKey = key;
    requestAnimationFrame(() => {
      const current = meta();
      if (!current) return;
      if (isUserLibraryTextLikeMime(current.mimeType, current.fileName)) {
        const paper = globalThis.document.querySelector<HTMLElement>(
          '.user-document-reader__paper',
        );
        const mark = paper?.querySelector<HTMLElement>(
          `[data-document-find-unit="${CSS.escape(match.unitId)}"][data-document-find-start="${String(match.start)}"]`,
        );
        if (mark) {
          mark.scrollIntoView({ behavior: 'auto', block: 'center' });
          return;
        }
        globalThis.document.getElementById(match.unitId)?.scrollIntoView({
          behavior: 'auto',
          block: 'center',
        });
        return;
      }
      // Matches on a PDF's own text are placed by the viewer; only recognised words scroll here.
      if (pdfPageIndexFromUnitId(match.unitId) !== undefined) return;
      const word = globalThis.document.querySelector<HTMLElement>(
        '.user-document-reader__word--current',
      );
      word?.scrollIntoView({ behavior: 'auto', block: 'center' });
    });
  });

  const refresh = async (reloadFile = false): Promise<void> => {
    const loadedMeta = await getUserLibraryDocument(props.documentId);
    if (disposed || (draftOpen() && autosaveNote())) return;
    if (!loadedMeta) {
      setLibraryDocument(null);
      setLoadError('Личный документ больше недоступен.');
      return;
    }
    const capability = userLibraryFileCapability(loadedMeta.mimeType, loadedMeta.fileName);
    if (
      isEditableUserLibraryFile(loadedMeta.fileName, loadedMeta.mimeType) &&
      capability.textExtraction === 'plain'
    ) {
      // The original file is authoritative, even while its searchable pages are being indexed.
      const blob = await getUserLibraryFile(loadedMeta.id);
      if (!blob) throw new Error('Файл личного документа недоступен.');
      const text = await extractUserLibraryText(
        loadedMeta.fileName,
        loadedMeta.mimeType,
        await blob.arrayBuffer(),
      );
      if (disposed || (draftOpen() && autosaveNote())) return;
      savedText = text;
      savedTitle = loadedMeta.title;
      batch(() => {
        setDraftText(text);
        setDraftTitle(loadedMeta.title);
        setLibraryDocument(loadedMeta);
        setDraftOpen(true);
      });
      props.onTitle?.(loadedMeta.title);
      return;
    }
    setLibraryDocument(loadedMeta);
    props.onTitle?.(loadedMeta.title);
    setPages(await listUserLibraryPages(props.documentId));

    if (isUserLibraryImageMime(loadedMeta.mimeType)) {
      if (!reloadFile && imageUrl()) return;
      const blob = await getUserLibraryFile(props.documentId);
      if (!blob) {
        setLoadError('Файл личного документа недоступен.');
        return;
      }
      const previousUrl = imageUrl();
      if (previousUrl) URL.revokeObjectURL(previousUrl);
      setImageUrl(URL.createObjectURL(blob));
      return;
    }

    if (!isUserLibraryPdfMime(loadedMeta.mimeType)) return;
    if (!reloadFile && (pdfModel.pdf() || pdfModel.loading())) return;

    const blob = await getUserLibraryFile(props.documentId);
    if (!blob) {
      setLoadError('Файл личного документа недоступен.');
      return;
    }
    await pdfModel.load(blob);
  };

  onMount(() => {
    void refresh(true).catch((cause) => {
      setLoadError(cause instanceof Error ? cause.message : 'Не удалось открыть документ.');
    });
    const handleChange = (): void => {
      if (autosaveNote() && draftOpen()) return;
      void refresh().catch((cause) => {
        setLoadError(cause instanceof Error ? cause.message : 'Не удалось обновить документ.');
      });
    };
    window.addEventListener(USER_LIBRARY_EVENT, handleChange);
    onCleanup(() => {
      window.removeEventListener(USER_LIBRARY_EVENT, handleChange);
      const url = imageUrl();
      if (url) URL.revokeObjectURL(url);
    });
  });

  createEffect(() => {
    const message = pdfModel.error();
    if (message) setLoadError(message);
  });

  createEffect(() => {
    if (autosaveNote() || !draftOpen() || !draftDirty()) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent): void => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    onCleanup(() => window.removeEventListener('beforeunload', handleBeforeUnload));
  });

  const autosave = createDebouncedSaver<{ text: string; title: string }>({
    delayMs: 450,
    save: async ({ text, title }) => {
      const current = meta();
      if (!current) throw new Error('Документ больше недоступен.');
      let titleError: unknown;
      if (title !== savedTitle) {
        try {
          await renameUserLibraryDocument(current.id, normalizeUserLibraryName(title, 'file'));
          const renamed = await getUserLibraryDocument(current.id);
          if (!renamed) throw new Error('Документ больше недоступен.');
          savedTitle = renamed.title;
          if (!disposed) {
            setLibraryDocument(renamed);
            props.onTitle?.(renamed.title);
          }
        } catch (cause) {
          // A temporarily invalid title must not stop the body from being saved.
          titleError = cause;
        }
      }
      if (text !== savedText) {
        const saved = await saveUserLibraryDraft(current.id, text);
        if (!saved) throw new Error('Документ больше недоступен.');
        savedText = text;
        if (!disposed) setLibraryDocument(saved);
      }
      if (titleError) throw titleError;
      if (!disposed) setDraftError(null);
    },
    onError: (cause) => {
      const message = cause instanceof Error ? cause.message : 'Не удалось сохранить заметку.';
      if (!disposed) setDraftError(message);
      toast.error(message);
    },
  });

  const flushAutosave = (): Promise<boolean> => {
    if (!autosaveNote() || !draftOpen()) return Promise.resolve(true);
    flushNoteEditors();
    return autosave.flush();
  };

  const scheduleAutosave = (): void => {
    autosave.schedule({ text: draftText(), title: draftTitle().trim() || savedTitle });
  };

  const changeDraftText = (value: string): void => {
    setDraftText(value);
    setDraftError(null);
    if (autosaveNote()) scheduleAutosave();
    else setDraftDirty(true);
  };

  const changeDraftTitle = (value: string): void => {
    setDraftTitle(value);
    setDraftError(null);
    scheduleAutosave();
  };

  const commitDraftTitle = (): void => {
    if (!draftTitle().trim()) setDraftTitle(savedTitle);
    void flushAutosave();
  };

  // The Markdown editor owns its print button and prints the live surface. Flush its pending
  // text and start persistence before its click handler opens the print window.
  const flushBeforeEditorPrint = (event: MouseEvent): void => {
    if (
      autosaveNote() &&
      event.target instanceof Element &&
      event.target.closest('.note-markdown-editor__print-button')
    ) {
      void flushAutosave();
    }
  };
  onMount(() => {
    onCleanup(onPageLeave(() => void flushAutosave()));
    document.addEventListener('click', flushBeforeEditorPrint, true);
  });
  onCleanup(() => {
    void flushAutosave();
    disposed = true;
    autosave.dispose();
    document.removeEventListener('click', flushBeforeEditorPrint, true);
  });

  const shareNote = async (): Promise<void> => {
    if (!(await flushAutosave())) return;
    const current = meta();
    if (!current) return;
    try {
      const blob = await getUserLibraryFile(current.id);
      if (!blob) throw new Error('Файл недоступен.');
      await shareSystemFile({
        title: current.title,
        fileName: current.fileName || current.title,
        mimeType: current.mimeType,
        blob,
      });
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'Не удалось отправить файл.');
    }
  };

  const openDraftEditor = (): void => {
    setDraftError(null);
    setDraftText(draftSourceText());
    setDraftDirty(false);
    setLeaveAction(null);
    setPendingNavigation(null);
    setDraftOpen(true);
  };

  const persistDraft = async (): Promise<boolean> => {
    const current = meta();
    if (!current) return false;
    setDraftSaving(true);
    setDraftError(null);
    try {
      const saved = await saveUserLibraryDraft(current.id, draftText());
      if (!saved) throw new Error('Документ больше недоступен.');
      setLibraryDocument(saved);
      setPages(await listUserLibraryPages(current.id));
      props.onTitle?.(saved.title);
      setDraftDirty(false);
      toast.success('Черновик сохранён.');
      return true;
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Не удалось сохранить черновик.';
      setDraftError(message);
      toast.error(message);
      return false;
    } finally {
      setDraftSaving(false);
    }
  };

  const askDiscard = (action: 'close' | 'navigate', href?: string): void => {
    setLeaveAction(action);
    setPendingNavigation(href ?? null);
    setDiscardOpen(true);
  };

  const closeDraftEditor = (): void => {
    if (draftDirty()) {
      askDiscard('close');
      return;
    }
    setDraftOpen(false);
    setLeaveAction(null);
    setPendingNavigation(null);
  };

  const discardDraft = (): void => {
    const action = leaveAction();
    const href = pendingNavigation();
    setDraftDirty(false);
    setDraftOpen(false);
    setDiscardOpen(false);
    setLeaveAction(null);
    setPendingNavigation(null);
    if (action === 'navigate' && href) navigateHref(props, href);
  };

  const saveDraft = async (): Promise<void> => {
    if (await persistDraft()) {
      setDraftOpen(false);
      setLeaveAction(null);
      setPendingNavigation(null);
    }
  };

  const saveDraftAndLeave = async (): Promise<void> => {
    if (!(await persistDraft())) return;
    const action = leaveAction();
    const href = pendingNavigation();
    setDraftOpen(false);
    setDiscardOpen(false);
    setLeaveAction(null);
    setPendingNavigation(null);
    if (action === 'navigate' && href) navigateHref(props, href);
  };

  const requestNavigate = (href: string): void => {
    if (autosaveNote()) void flushAutosave();
    else if (draftOpen() && draftDirty()) {
      askDiscard('navigate', href);
      return;
    }
    if (origin?.catalogHref === href) {
      visitRoute(href, '', 'replace');
      return;
    }
    navigateHref(props, href);
  };

  const openPresentationPreview = (slide: HTMLElement): void => {
    setPresentationPreviewSlide(slide);
  };

  const stayInDraft = (): void => {
    setDiscardOpen(false);
    setLeaveAction(null);
    setPendingNavigation(null);
  };

  createEffect(() => {
    const pageIndex = props.initialPageIndex;
    if (pageIndex === undefined || isPdf()) return;
    pages();
    markdownText();
    requestAnimationFrame(() => {
      const element = globalThis.document.getElementById(pageAnchorId(props.documentId, pageIndex));
      element?.scrollIntoView({ block: 'start' });
    });
  });

  // A PDF opens at the page itself (the viewer waits for the page sizes); a later change of the
  // requested page, e.g. from another search hit, moves the open document.
  createEffect(
    on(
      () => props.initialPageIndex,
      (pageIndex, previous) => {
        if (
          !isPdf() ||
          pageIndex === undefined ||
          previous === undefined ||
          pageIndex === previous
        ) {
          return;
        }
        pdfModel.goToPage(pageIndex + 1);
      },
      { defer: true },
    ),
  );

  const banner = (): string => {
    const current = meta();
    return current && !autosaveNote() ? statusBanner(current) : '';
  };

  const printDocument = (): void => {
    const current = meta();
    if (!current) return;
    const capability = readerCapability();
    if (!hasReaderAction('print')) return;
    if (autosaveNote() && !isMarkdown()) {
      void flushAutosave();
      const title = draftTitle().trim() || current.title;
      const html = buildNotePrintHtml(
        title,
        undefined,
        `<div class="note-print__plain">${escapePrintHtml(draftText())}</div>`,
        isTemplateDocument(),
      );
      if (!PrintManager.html(html, title)) toast.error('Не удалось открыть окно печати.');
      return;
    }
    switch (capability.reader.renderer) {
      case 'markdown':
        void printRenderedMarkdown(markdownText(), current.title, isTemplateDocument()).then(
          (printed) => {
            if (!printed) toast.error('Не удалось открыть окно печати.');
          },
        );
        return;
      case 'sheet': {
        const rendered = document.querySelector<HTMLElement>('.rich-document-renderer.rich-sheet');
        if (!rendered) {
          toast.error('Документ ещё не готов к печати — попробуйте ещё раз через минуту.');
          return;
        }
        if (
          !PrintManager.element(rendered, current.title, {
            orientation: capability.reader.printOrientation,
          })
        ) {
          toast.error('Не удалось открыть окно печати.');
        }
        return;
      }
      case 'presentation': {
        const rendered = document.querySelector<HTMLElement>('.rich-document-renderer.rich-pptx');
        if (!rendered) {
          toast.error('Документ ещё не готов к печати — попробуйте ещё раз через минуту.');
          return;
        }
        if (!PrintManager.presentation(rendered, current.title))
          toast.error('Не удалось открыть окно печати.');
        return;
      }
      case 'docx': {
        const rendered = document.querySelector<HTMLElement>('.rich-document-renderer.rich-docx');
        if (!rendered) {
          toast.error('Документ ещё не готов к печати — попробуйте ещё раз через минуту.');
          return;
        }
        const printed = isTemplateDocument()
          ? PrintManager.element(rendered, current.title, { margin: '10mm' })
          : PrintManager.element(rendered, current.title);
        if (!printed) toast.error('Не удалось открыть окно печати.');
        return;
      }
      case 'epub':
        void PrintManager.epub(getUserLibraryFile(current.id), current.title).then((printed) => {
          if (!printed) toast.error('Не удалось открыть окно печати.');
        });
        return;
      case 'pdf':
        // Print the original PDF instead of our extracted text layer.
        void getUserLibraryFile(current.id)
          .then(async (blob) => {
            if (!blob) {
              toast.error('Не удалось открыть окно печати.');
              return;
            }
            if (!(await PrintManager.original(blob, current.title))) {
              toast.error('Не удалось открыть окно печати.');
            }
          })
          .catch(() => toast.error('Не удалось открыть окно печати.'));
        return;
      case 'image':
        void getUserLibraryFile(current.id)
          .then(async (blob) => {
            if (!blob) {
              toast.error('Не удалось открыть окно печати.');
              return;
            }
            const dataUrl = await readBlobAsDataUrl(blob);
            await new Promise<void>((resolve) => {
              const probe = new Image();
              probe.onload = () => resolve();
              probe.onerror = () => resolve();
              probe.src = dataUrl;
            });
            const printed = PrintManager.html(
              `<!doctype html><html lang="ru"><head><meta charset="utf-8" /><title>${escapePrintHtml(current.title)}</title><style>@page { size: A4 ${capability.reader.printOrientation}; }</style></head><body style="margin: 0"><img src="${dataUrl}" alt="${escapePrintHtml(current.title)}" style="max-width: 100%" /></body></html>`,
              current.title,
            );
            if (!printed) toast.error('Не удалось открыть окно печати.');
          })
          .catch(() => toast.error('Не удалось открыть окно печати.'));
        return;
      case 'text': {
        const html = buildUserDocumentPrintHtml(current.title, pages(), isTemplateDocument());
        if (!PrintManager.html(html, current.title)) toast.error('Не удалось открыть окно печати.');
        return;
      }
      case 'dicom':
      case 'volume':
      case 'download':
        return;
    }
  };

  const breadcrumbItems = createMemo(() => {
    const current = meta();
    if (origin) {
      return [
        { label: 'Заметки', href: '#/notes' },
        { label: origin.catalogLabel, href: origin.catalogHref },
        { label: current?.title ?? 'Шаблон' },
      ];
    }
    return [
      { label: 'Документы', href: '#/modules/documents' },
      { label: 'Ваши документы', href: USER_LIBRARY_CATALOG_HASH },
      { label: current?.title ?? 'Личный документ' },
    ];
  });

  /** The page heading is shown for every document except a CT/MRI study, which names itself. */
  const titleShownByHeading = (): string | null => {
    const current = meta();
    return current && !isMedicalImage() ? current.title : null;
  };
  const compactBreadcrumbs = createMemo(() =>
    compactBreadcrumbItems(breadcrumbItems(), titleShownByHeading()),
  );

  const isPdf = (): boolean => {
    const current = meta();
    return current ? isUserLibraryPdfMime(current.mimeType) : false;
  };

  // Markdown and text scroll by section like the official reader, one page per entry of the
  // contents. A PDF has its own page box, an EPUB moves by chapter, a sheet by tab: none of them is
  // counted here.
  const pageModel = createMemo(() =>
    isPdf() || readerCapability().reader.renderer === 'epub' || isSheet() || isMedicalImage()
      ? null
      : uniformReaderPageModel([...new Set(outlineItems().map((item) => item.anchor))]),
  );
  const pdfReady = createMemo(() => isPdf() && pdfModel.pageCount() > 0);
  createEffect(() => {
    markUserDocumentPdf(isPdf());
  });
  onCleanup(() => markUserDocumentPdf(false));
  const isImage = (): boolean => {
    const current = meta();
    return current ? isUserLibraryImageMime(current.mimeType) : false;
  };
  const richMime = (): string | undefined => {
    const current = meta();
    return current && isRichDocumentMime(current.mimeType) ? current.mimeType : undefined;
  };
  const isTextLike = (): boolean => {
    const renderer = readerCapability().reader.renderer;
    return renderer === 'markdown' || renderer === 'text';
  };
  const leaveMedicalViewer = (): void => {
    if (origin) {
      navigateBack(origin.catalogHref);
      return;
    }
    navigateDocumentReaderBack(props.trail, props.onNavigate);
  };
  const leaveNote = (): void => {
    void flushAutosave().then((saved) => {
      if (saved && !disposed) leaveMedicalViewer();
    });
  };
  const showBannerProgress = (): boolean => {
    const current = meta();
    return current?.status === 'inspecting' || current?.status === 'ocr';
  };

  const toggleFullscreen = (): void => {
    setFullscreen((active) => {
      const next = !active;
      if (next) chrome.closeOutline();
      return next;
    });
  };

  const openPdfExternally = (): void => {
    const current = meta();
    const file = pdfModel.blob();
    if (!current || !file) return;
    void openPdfInSystem(file, current.title)
      .then((opened) => {
        if (!opened) toast.error('Не удалось открыть файл в системе.');
      })
      .catch(() => toast.error('Не удалось открыть файл в системе.'));
  };

  const readerMenuActions = (): readonly AppContextMenuAction[] => {
    const actions: AppContextMenuAction[] = [];
    if (hasReaderAction('print')) {
      actions.push({
        id: 'print',
        label: 'Печать',
        icon: 'printer',
        disabled: draftOpen() && !autosaveNote(),
        onSelect: printDocument,
      });
    }
    if (autosaveNote()) {
      actions.push({
        id: 'share',
        label: 'Поделиться',
        icon: 'share',
        onSelect: () => void shareNote(),
      });
    }
    if (isPdf() && pdfReady()) {
      actions.push(
        {
          id: 'pdf-thumbnails',
          label: 'Миниатюры страниц',
          icon: chrome.outlineOpen() ? 'check' : 'squares-four',
          onSelect: chrome.toggleOutline,
        },
        {
          id: 'pdf-open-system',
          label: 'Открыть в системе',
          icon: 'arrow-square-out',
          onSelect: openPdfExternally,
        },
      );
    }
    if (hasReaderAction('fullscreen')) {
      actions.push({
        id: 'fullscreen',
        label: fullscreen() ? 'Завершить редактирование' : 'Редактировать таблицу',
        icon: fullscreen() ? 'check' : 'edit',
        onSelect: toggleFullscreen,
      });
    }
    if (!autosaveNote() && hasReaderAction('reading-mode')) {
      actions.push({
        id: 'reading-mode',
        label: 'Режим чтения',
        icon: bookReadingMode() ? 'check' : 'book-open',
        onSelect: readingMode.toggleBookMode,
      });
    }
    if (isTextLike() && !draftOpen()) {
      const scale = readingMode.textScalePercent();
      actions.push(
        {
          id: 'text-scale-down',
          label: `Уменьшить текст · ${String(scale)}%`,
          icon: 'minus',
          disabled: scale <= (DOCUMENT_TEXT_SCALE_LEVELS[0] ?? 90),
          onSelect: readingMode.decreaseTextScale,
        },
        {
          id: 'text-scale-reset',
          label: `Размер текста · ${String(scale)}%`,
          icon: 'text-aa',
          disabled: scale === DEFAULT_DOCUMENT_TEXT_SCALE,
          onSelect: readingMode.resetTextScale,
        },
        {
          id: 'text-scale-up',
          label: `Увеличить текст · ${String(scale)}%`,
          icon: 'plus',
          disabled:
            scale >= (DOCUMENT_TEXT_SCALE_LEVELS[DOCUMENT_TEXT_SCALE_LEVELS.length - 1] ?? 140),
          onSelect: readingMode.increaseTextScale,
        },
      );
    }
    if (
      isPdf()
        ? pdfReady()
        : (isTextLike() || readerCapability().reader.renderer === 'docx') && !draftOpen()
    ) {
      actions.push({
        id: 'highlights',
        label: 'Выделения',
        icon: 'highlighter',
        onSelect: () => setHighlightsOpen(true),
      });
    }
    if (!autosaveNote() && hasReaderAction('two-page')) {
      actions.push({
        id: 'two-page',
        label: readingMode.twoPageMode()
          ? 'Отключить разворот из двух страниц'
          : 'Разворот из двух страниц',
        icon: readingMode.twoPageMode() ? 'check' : 'squares-four',
        onSelect: () => setTwoPageMode(!readingMode.twoPageMode()),
      });
    }
    return actions;
  };

  /** Goes to a highlight from the list: a PDF page, or the text page / section it sits in. */
  const jumpToHighlight = (item: UserDocumentHighlight): void => {
    const pdfIndex = pdfPageIndexFromUnitId(item.pageAnchor);
    if (pdfIndex !== undefined) {
      const length = pdfModel.pageText(pdfIndex)?.text.length ?? 0;
      pdfModel.goToPage(pdfIndex + 1, length > 0 ? item.start / length : 0);
      return;
    }
    chrome.scrollTo(item.pageAnchor);
  };

  /** A sheet's pencil stands in its title row, so no row of its own pushes the text down. */
  const pencilBesideTitle = (): boolean =>
    isPaperPage() && !titleInText() && !draftOpen() && editableSource();
  const editButton = (): JSX.Element => (
    <Button
      type="button"
      variant="icon"
      class="document-overlay-action-button user-document-reader__edit"
      aria-label="Редактировать"
      title="Редактировать"
      onClick={openDraftEditor}
      icon={<AppGlyph name="edit" class="document-overlay-action-button__icon" />}
    />
  );

  /** Explicit saving for formats whose rich content is replaced by a text draft. */
  const draftActions = (): JSX.Element => (
    <>
      <span class="user-document-reader__draft-status" role="status">
        Черновик{draftDirty() ? ' · не сохранён' : ''}
      </span>
      <Button
        type="button"
        class="document-overlay-action-button"
        onClick={closeDraftEditor}
        disabled={draftSaving()}
      >
        Отмена
      </Button>
      <Button
        type="button"
        variant="primary"
        class="document-overlay-action-button"
        onClick={() => void saveDraft()}
        disabled={!draftDirty() || draftSaving()}
        icon={
          <AppGlyph
            name={draftSaving() ? 'refresh' : 'check'}
            class={
              draftSaving()
                ? 'document-overlay-action-button__icon document-overlay-action-button__icon--spin'
                : 'document-overlay-action-button__icon'
            }
          />
        }
      >
        {draftSaving() ? 'Сохраняем…' : 'Сохранить черновик'}
      </Button>
    </>
  );

  const pageByIndex = (pageIndex: number): UserLibraryPage | undefined =>
    pages().find((item) => item.pageIndex === pageIndex);

  return (
    <>
      <DocumentReaderChromeShell
        ariaLabel={meta()?.title ?? 'Личный документ'}
        class="document-page user-document-reader page-surface page-grain"
        classList={{
          'document-page--book': bookReadingMode(),
          'user-document-reader--fullscreen': fullscreen(),
          'user-document-reader--note-editor': autosaveNote() && isMarkdown(),
          'user-document-reader--medical': isMedicalImage(),
          'user-document-reader--sheet': isSheet(),
          'user-document-reader--sheet-fullscreen': isSheet() && fullscreen(),
          'user-document-reader--text-scale-90': readingMode.textScalePercent() === 90,
          'user-document-reader--text-scale-100': readingMode.textScalePercent() === 100,
          'user-document-reader--text-scale-110': readingMode.textScalePercent() === 110,
          'user-document-reader--text-scale-125': readingMode.textScalePercent() === 125,
          'user-document-reader--text-scale-140': readingMode.textScalePercent() === 140,
        }}
        chromeClass="document-page__chrome sticky-surface route-sticky-chrome route-sticky-chrome--opaque"
        chromeClassList={{
          'document-page__chrome--medical-hidden': isMedicalImage(),
          'document-page__chrome--sheet-fullscreen': isSheet() && fullscreen(),
        }}
        layoutClassList={{
          'document-overlay-layout--medical': isMedicalImage(),
          'document-overlay-layout--sheet-fullscreen': isSheet() && fullscreen(),
        }}
        bodyClassList={{
          'document-page__body--medical': isMedicalImage(),
          'document-page__body--sheet-fullscreen': isSheet() && fullscreen(),
        }}
        chrome={chrome}
        searchOpen={findOpen}
        trail={props.trail ?? null}
        onNavigate={requestNavigate}
        {...(origin ? { onBack: () => navigateBack(origin.catalogHref) } : {})}
        breadcrumbs={
          <Show
            when={!autosaveNote()}
            fallback={
              <input
                type="text"
                class="note-markdown-editor__title-input"
                aria-label="Название записи"
                placeholder="Название записи"
                value={draftTitle()}
                onInput={(event) => changeDraftTitle(event.currentTarget.value)}
                onBlur={commitDraftTitle}
              />
            }
          >
            <Show
              when={props.trail}
              fallback={
                <AppBreadcrumbs
                  items={compactBreadcrumbs().items}
                  allLinks={compactBreadcrumbs().allLinks}
                  onNavigate={requestNavigate}
                />
              }
            >
              {(currentTrail) => (
                <DocumentCrumbs
                  trail={currentTrail()}
                  onNavigate={requestNavigate}
                  pageTitle={titleShownByHeading()}
                />
              )}
            </Show>
          </Show>
        }
        headerSearchSlot={
          <Show
            when={
              !autosaveNote() && !isMedicalImage() && readerCapability().reader.search !== 'none'
            }
          >
            <DocumentFindBar
              class="document-page__header-search"
              units={findUnits}
              busy={pdfModel.findBusy}
              disabled={!findSearchable()}
              onOpenChange={(open) => {
                setFindOpen(open);
                if (open && isPdf()) pdfModel.beginFind();
              }}
              onResult={(state) => {
                setFindState(state);
                pdfModel.setFindState(state);
              }}
            />
          </Show>
        }
        printButton={
          <Show when={meta()}>
            <ReaderActionsMenu
              actions={readerMenuActions()}
              {...(isMedicalImage()
                ? {}
                : {
                    bookmark,
                    bookmarkItem: meta()
                      ? {
                          kind: 'document' as const,
                          id: (meta() as { id: string }).id,
                          title: (meta() as { title: string }).title,
                          documentKind: 'user',
                        }
                      : undefined,
                  })}
            />
          </Show>
        }
        onBackIntercept={() => {
          if (autosaveNote()) {
            leaveNote();
            return true;
          }
          if (!fullscreen()) return false;
          setFullscreen(false);
          return true;
        }}
        bodyError={
          <Show when={loadError()}>
            {(message) => <p class="user-document-reader__error">{message()}</p>}
          </Show>
        }
        showLayout
        outlineEnabled={!isMedicalImage() && !autosaveNote()}
        pages={pageModel}
        bodyPrefix={
          <Show when={banner()}>
            {(message) => (
              <div class="user-document-reader__banner" role="status">
                <p class="user-document-reader__banner-text">{message()}</p>
                <Show when={showBannerProgress()}>
                  <Show when={meta()}>
                    {(current) => (
                      <progress
                        class="user-document-reader__banner-progress"
                        max={1}
                        value={userLibraryProgressFraction(current())}
                      />
                    )}
                  </Show>
                </Show>
              </div>
            )}
          </Show>
        }
        outlineTitle={isPdf() ? 'Страницы' : 'Оглавление'}
        outlineNav={
          <Show
            when={isPdf() && pdfReady()}
            fallback={
              <Show
                when={outlineItems().length > 0}
                fallback={
                  <p class="document-overlay-outline-empty">
                    {meta()?.status === 'inspecting'
                      ? 'Документ обрабатывается — оглавление появится после извлечения текста.'
                      : 'Нет разделов для отображения.'}
                  </p>
                }
              >
                <For each={outlineItems()}>
                  {(item) => (
                    <button
                      type="button"
                      data-outline-anchor={item.anchor}
                      class="document-overlay-outline-item"
                      classList={{
                        'document-overlay-outline-item--depth-2': item.depth === 2,
                        'document-overlay-outline-item--depth-3': item.depth >= 3,
                        'document-overlay-outline-item--active':
                          chrome.activeAnchor() === item.anchor,
                      }}
                      aria-current={chrome.activeAnchor() === item.anchor ? 'location' : undefined}
                      onClick={() => {
                        if (readerCapability().reader.renderer === 'epub') {
                          chrome.setActiveAnchor(item.anchor);
                          if (!isDesktopReaderLayout()) chrome.closeOutline();
                          navigateEpub?.(item.anchor);
                          return;
                        }
                        if (!isSheet()) {
                          chrome.scrollTo(item.anchor);
                          return;
                        }
                        setActiveSheetName(item.label);
                        requestAnimationFrame(() => chrome.scrollTo(item.anchor));
                      }}
                    >
                      <span class="document-overlay-outline-item__label">{item.label}</span>
                    </button>
                  )}
                </For>
              </Show>
            }
          >
            <Show when={chrome.outlineOpen()}>
              <PdfThumbnails
                model={pdfModel}
                onSelected={() => {
                  if (!isDesktopReaderLayout()) chrome.closeOutline();
                }}
              />
            </Show>
          </Show>
        }
        content={
          <article
            ref={chrome.setPaper}
            class="document-overlay-paper user-document-reader__paper"
            classList={{
              'user-document-reader__paper--medical': isMedicalImage(),
              'user-document-reader__paper--sheet-fullscreen': isSheet() && fullscreen(),
              // Text the app lays out itself sits on a sheet of paper, not on the bare desk.
              'user-document-reader__paper--page': isPaperPage(),
            }}
          >
            <Show when={meta()}>
              {(current) => (
                <Show when={!isMedicalImage() && !autosaveNote()}>
                  <Show when={!titleInText()}>
                    <ReaderTitleRow aside={<Show when={pencilBesideTitle()}>{editButton()}</Show>}>
                      <h1
                        class="document-overlay-paper__title"
                        classList={{
                          'document-overlay-paper__title--sheet-fullscreen':
                            isSheet() && fullscreen(),
                        }}
                      >
                        <QueryHighlightedText
                          text={current().title}
                          softBreaks
                          query={findState().query}
                          exact={findState().mode === 'exact'}
                          fuzzy={findState().mode === 'similar'}
                          ranges={rangesForFindUnit(
                            rangesByUnit(),
                            current().id,
                            findState().query,
                          )}
                          unitId={current().id}
                          activeStart={
                            activeMatch()?.unitId === current().id
                              ? activeMatch()?.start
                              : undefined
                          }
                          matchClass="document-overlay-match"
                        />
                      </h1>
                    </ReaderTitleRow>
                  </Show>
                  <Show when={current().source ? null : userDocumentMetaLine(current())}>
                    {(line) => <p class="user-document-reader__file-meta">{line()}</p>}
                  </Show>
                  <Show when={!pencilBesideTitle()}>
                    <header
                      class="document-overlay-paper__header"
                      classList={{
                        'document-overlay-paper__header--sheet-fullscreen':
                          isSheet() && fullscreen(),
                        // Only the edit button: no rule, no spacing — the text follows the title.
                        'document-overlay-paper__header--idle': !draftOpen(),
                        // The text's own first heading is the title: the pencil stands beside it.
                        'user-document-reader__header--beside-title': titleInText() && !draftOpen(),
                      }}
                    >
                      <div
                        class="document-overlay-paper__actions"
                        classList={{ 'document-overlay-paper__actions--idle': !draftOpen() }}
                      >
                        <Show
                          when={draftOpen()}
                          fallback={<Show when={editableSource()}>{editButton()}</Show>}
                        >
                          {draftActions()}
                        </Show>
                      </div>
                    </header>
                  </Show>
                </Show>
              )}
            </Show>

            {/* A text document has no headings in the official reader's markup: the line only holds
                the page counter, on an opaque bar instead of floating over the text. */}
            <Show when={pageModel() !== null && !draftOpen()}>
              <ReaderSectionPath />
            </Show>

            <Show
              when={draftOpen()}
              fallback={
                <>
                  <Show when={isPdf()}>
                    <PdfViewer
                      model={pdfModel}
                      highlightDocumentId={props.documentId}
                      twoPage={readingMode.twoPageMode()}
                      pageId={(pageIndex) => pageAnchorId(props.documentId, pageIndex)}
                      canvasId={(pageIndex) => pageCanvasId(props.documentId, pageIndex)}
                      anchorAttribute="data-user-doc-anchor"
                      onPageError={(cause) => {
                        setLoadError(
                          cause instanceof Error
                            ? cause.message
                            : 'Не удалось отобразить страницу PDF.',
                        );
                      }}
                      pageOverlay={(pageIndex) => {
                        const page = (): UserLibraryPage | undefined => pageByIndex(pageIndex);
                        const words = (): readonly UserLibraryWordBox[] => page()?.words ?? [];
                        return (
                          <Show when={page()?.kind !== 'native' && words().length > 0}>
                            <WordOverlay
                              pageAnchor={pageAnchorId(props.documentId, pageIndex)}
                              words={words()}
                              interactive
                              hitUnitIds={hitUnitIds}
                              activeUnitId={() => activeMatch()?.unitId}
                            />
                          </Show>
                        );
                      }}
                    />
                  </Show>

                  <Show when={isImage()}>
                    <PinchZoomSurface
                      expandScrollPort
                      class="pinch-zoom-surface user-document-reader__document-pinch"
                      contentClass="pinch-zoom-surface__content user-document-reader__document-pinch-content"
                    >
                      <section
                        id={pageAnchorId(props.documentId, 0)}
                        data-user-doc-anchor=""
                        class="user-document-reader__page"
                      >
                        <Show when={imageUrl()}>
                          {(url) => (
                            <button
                              type="button"
                              class="user-document-reader__image-open"
                              aria-label="Открыть изображение крупно"
                              onClick={() => setImageLightboxOpen(true)}
                            >
                              <img
                                src={url()}
                                class="user-document-reader__image"
                                alt={meta()?.title ?? 'Изображение'}
                              />
                            </button>
                          )}
                        </Show>
                        <Show when={pageByIndex(0)?.words}>
                          {(wordBoxes) => (
                            <WordOverlay
                              pageAnchor={pageAnchorId(props.documentId, 0)}
                              words={wordBoxes()}
                              interactive
                              hitUnitIds={hitUnitIds}
                              activeUnitId={() => activeMatch()?.unitId}
                            />
                          )}
                        </Show>
                      </section>
                    </PinchZoomSurface>
                  </Show>

                  <Show when={isDicom() && meta()}>
                    {(current) => (
                      <Suspense
                        fallback={
                          <MedicalImageViewerSkeleton
                            title={current().title}
                            onBack={leaveMedicalViewer}
                          />
                        }
                      >
                        <DicomViewer
                          documentId={current().id}
                          title={current().title}
                          onBack={leaveMedicalViewer}
                        />
                      </Suspense>
                    )}
                  </Show>

                  <Show when={isVolume() && meta()}>
                    {(current) => (
                      <Suspense
                        fallback={
                          <MedicalImageViewerSkeleton
                            title={current().title}
                            onBack={leaveMedicalViewer}
                          />
                        }
                      >
                        <VolumeViewer
                          documentId={current().id}
                          title={current().title}
                          onBack={leaveMedicalViewer}
                        />
                      </Suspense>
                    )}
                  </Show>

                  <Show when={meta() && !isPdf() && !isImage() && !isMedicalImage()}>
                    <PinchZoomSurface
                      expandScrollPort
                      class="pinch-zoom-surface user-document-reader__document-pinch"
                      contentClass="pinch-zoom-surface__content user-document-reader__document-pinch-content"
                    >
                      <Show
                        when={
                          meta() &&
                          !isPdf() &&
                          !isImage() &&
                          !isMedicalImage() &&
                          !richMime() &&
                          !isTextLike()
                        }
                      >
                        <Show when={meta()} keyed>
                          {(current) => (
                            <section
                              class="user-document-reader__binary"
                              aria-label={current.title}
                            >
                              <AppGlyph name="archive" class="user-document-reader__binary-icon" />
                              <p class="user-document-reader__binary-name">{current.fileName}</p>
                              <p class="user-document-reader__binary-hint">
                                Этот тип файла нельзя открыть во встроенной читалке.
                              </p>
                              <Button
                                type="button"
                                variant="primary"
                                onClick={() => {
                                  void getUserLibraryFile(current.id).then((blob) => {
                                    if (!blob) return;
                                    void saveBlobAsFile(blob, current.fileName || current.title);
                                  });
                                }}
                              >
                                Сохранить на устройство
                              </Button>
                            </section>
                          )}
                        </Show>
                      </Show>

                      <Show when={richMime()}>
                        {(mime) => (
                          <Show when={meta()} keyed>
                            {(current) => (
                              <RichDocumentRenderer
                                documentId={current.id}
                                fileName={current.fileName}
                                mimeType={mime()}
                                fullscreen={fullscreen()}
                                activeSheetName={activeSheetName()}
                                onSheetNamesChange={handleSheetNamesChange}
                                onActiveSheetChange={handleActiveSheetChange}
                                onExitFullscreen={() => setFullscreen(false)}
                                onPresentationSlideClick={openPresentationPreview}
                                onEpubOutlineChange={setEpubOutlineItems}
                                onEpubNavigateReady={(navigate) => {
                                  navigateEpub = navigate;
                                }}
                                onEpubActiveOutlineChange={chrome.setActiveAnchor}
                              />
                            )}
                          </Show>
                        )}
                      </Show>

                      <Show
                        when={
                          (isTextLike() || readerCapability().reader.renderer === 'docx') && meta()
                        }
                      >
                        {(current) => (
                          <UserDocumentHighlights
                            documentId={current().id}
                            ready={isMarkdown() ? parsedMarkdown() !== null : pages().length > 0}
                            surface={() =>
                              document.querySelector<HTMLElement>('.user-document-reader__paper') ??
                              undefined
                            }
                          />
                        )}
                      </Show>

                      <Show when={isTextLike()}>
                        <Show
                          when={isMarkdown()}
                          fallback={
                            <div class="user-document-reader__text-pages">
                              <For each={pages()}>
                                {(page) => {
                                  const anchor = () =>
                                    pageAnchorId(page.documentId, page.pageIndex);
                                  const state = () => findState();
                                  const activeStart = () =>
                                    activeMatch()?.unitId === anchor()
                                      ? activeMatch()?.start
                                      : undefined;
                                  return (
                                    <section
                                      id={anchor()}
                                      data-user-doc-anchor=""
                                      class="user-document-reader__text-section"
                                    >
                                      <pre class="user-document-reader__text">
                                        <QueryHighlightedText
                                          text={page.text}
                                          query={state().query}
                                          exact={state().mode === 'exact'}
                                          fuzzy={state().mode === 'similar'}
                                          ranges={rangesForFindUnit(
                                            rangesByUnit(),
                                            anchor(),
                                            state().query,
                                          )}
                                          unitId={anchor()}
                                          activeStart={activeStart()}
                                          matchClass="document-overlay-match"
                                        />
                                      </pre>
                                    </section>
                                  );
                                }}
                              </For>
                            </div>
                          }
                        >
                          <div class="user-document-reader__text-section" id={markdownAnchor()}>
                            <Show when={parsedMarkdown()} keyed>
                              {(parsed) => (
                                <SafeMarkdown
                                  class={
                                    titleInText()
                                      ? 'user-document-reader__markdown user-document-reader__markdown--titled'
                                      : 'user-document-reader__markdown'
                                  }
                                  markdown={markdownText()}
                                  parsed={parsed}
                                />
                              )}
                            </Show>
                          </div>
                        </Show>
                      </Show>
                    </PinchZoomSurface>
                  </Show>
                </>
              }
            >
              <section
                class="user-document-reader__draft-editor"
                aria-label="Редактирование черновика"
              >
                <input
                  ref={(element) => {
                    draftFileInput = element;
                  }}
                  class="user-document-reader__draft-file-input"
                  type="file"
                  accept={userLibraryFileAccept()}
                  multiple
                  hidden
                  onChange={(event) => {
                    handleDraftFiles(event.currentTarget.files);
                    event.currentTarget.value = '';
                  }}
                />
                <Show
                  when={isMarkdown()}
                  fallback={
                    <Show
                      when={readerCapability().reader.renderer === 'docx'}
                      fallback={
                        <label class="user-document-reader__draft-field">
                          <span class="user-document-reader__draft-label">Текст черновика</span>
                          <textarea
                            class="user-document-reader__draft-input"
                            value={draftText()}
                            autofocus
                            aria-label="Текст черновика"
                            onInput={(event) => changeDraftText(event.currentTarget.value)}
                          />
                        </label>
                      }
                    >
                      <PaginatedTextEditor
                        label="Текст черновика"
                        value={draftText()}
                        onChange={changeDraftText}
                      />
                    </Show>
                  }
                >
                  <NoteMarkdownEditor
                    label="Текст черновика"
                    titleValue={draftTitle()}
                    titlePlaceholder="Название записи"
                    onTitleChange={changeDraftTitle}
                    onTitleCommit={commitDraftTitle}
                    printTitle={draftTitle()}
                    templatePrint={isTemplateDocument()}
                    startFullscreen
                    exitFullscreenLabel="Назад"
                    confirmExitFullscreen={() => {
                      leaveNote();
                      return false;
                    }}
                    fullscreenChromeActions={() => (
                      <Button
                        type="button"
                        variant="icon"
                        class="document-overlay-action-button"
                        aria-label="Поделиться"
                        title="Поделиться"
                        onClick={() => void shareNote()}
                        icon={
                          <AppGlyph name="share" class="document-overlay-action-button__icon" />
                        }
                      />
                    )}
                    value={draftText()}
                    onChange={changeDraftText}
                    documents={[]}
                    onOpenFiles={openDraftFiles}
                    onRecordAudio={(file) =>
                      addUserLibraryFile(file, meta()?.folderId ?? null).then((saved) => saved.id)
                    }
                  />
                </Show>
                <Show when={!autosaveNote()}>
                  <p class="user-document-reader__draft-hint">{draftFormatHint()}</p>
                </Show>
                <Show when={draftError()}>
                  {(message) => (
                    <p class="user-document-reader__draft-error" role="alert">
                      {message()}
                    </p>
                  )}
                </Show>
              </section>
            </Show>
          </article>
        }
      />
      <MediaViewer
        open={presentationPreviewSlide() !== null}
        title={`${meta()?.title ?? 'Презентация'} — слайд крупно`}
        onClose={() => setPresentationPreviewSlide(null)}
      >
        <Show when={presentationPreviewSlide()} keyed>
          {(slide) => (
            <div class="user-document-reader__presentation-preview">
              <div
                class="user-document-reader__presentation-preview-content"
                ref={(element) => {
                  const clone = slide.cloneNode(true);
                  if (!(clone instanceof HTMLElement)) return;
                  clone.classList.add('user-document-reader__presentation-preview-slide');
                  clone.style.margin = '0 auto';
                  element.replaceChildren(clone);
                }}
              />
            </div>
          )}
        </Show>
      </MediaViewer>
      <MediaViewer
        open={imageLightboxOpen()}
        title={meta()?.title ?? 'Изображение'}
        zoomMode="image"
        onClose={() => setImageLightboxOpen(false)}
      >
        <Show when={imageUrl()}>
          {(url) => (
            <figure class="media-viewer__figure">
              <img
                src={url()}
                class="media-viewer__image"
                alt={meta()?.title ?? 'Изображение'}
                draggable={false}
              />
            </figure>
          )}
        </Show>
      </MediaViewer>
      <OverlayDialog open={discardOpen()} title="Несохранённый черновик" onClose={stayInDraft}>
        <p class="user-document-reader__discard-copy">
          В черновике есть изменения. Сохранить их перед выходом?
        </p>
        <div class="user-document-reader__discard-actions">
          <Button type="button" onClick={stayInDraft}>
            Остаться
          </Button>
          <Button type="button" variant="danger" onClick={discardDraft}>
            Не сохранять
          </Button>
          <Button
            type="button"
            variant="primary"
            disabled={draftSaving()}
            onClick={() => void saveDraftAndLeave()}
          >
            {draftSaving() ? 'Сохраняем…' : 'Сохранить и выйти'}
          </Button>
        </div>
      </OverlayDialog>
      <Show when={meta()}>
        <DocumentHighlightsSheet
          documentId={props.documentId}
          open={highlightsOpen()}
          onClose={() => setHighlightsOpen(false)}
          onJump={jumpToHighlight}
        />
      </Show>
    </>
  );
}

function markdownPrintStyles(templatePrint: boolean): string {
  return `
  body { font: 11pt/1.5 Georgia, 'Times New Roman', serif; color: #2b2b26; margin: 0; }
  h1, h2, h3, h4, h5, h6 { margin: 1.2em 0 0.4em; line-height: 1.2; break-after: avoid; }
  p { margin: 0.45em 0; text-indent: ${templatePrint ? '0' : '12.5mm'}; }
  ul, ol { margin: 0.45em 0; padding-left: 1.6em; }
  blockquote { margin: 0.7em 0; padding: 0.3em 0.9em; border-left: 3px solid #cbc0a7; color: #585349; }
  code { font-family: 'SFMono-Regular', Consolas, monospace; font-size: 0.88em; background: #f3efe2; padding: 0.1em 0.3em; border-radius: 3px; }
  pre { padding: 0.6em 0.8em; background: #f3efe2; border-radius: 4px; overflow: auto; }
  table { border-collapse: collapse; } th, td { border: 0.6pt solid #cbc0a7; padding: 3mm 2mm; }
  img { max-width: 100%; }
  figure { margin: 2mm 0 3mm; break-inside: avoid; }
  figcaption { font-size: 8pt; color: #585349; margin-top: 1mm; }
  hr { border: 0; border-top: 0.6pt solid #cbc0a7; margin: 4mm 0; }
`;
}

async function printRenderedMarkdown(
  markdown: string,
  title: string,
  templatePrint = false,
): Promise<boolean> {
  const [{ render }, { createComponent }] = await Promise.all([
    import('solid-js/web'),
    import('solid-js'),
  ]);
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.position = 'fixed';
  host.style.top = '0';
  host.style.left = '-100vw';
  document.body.append(host);
  const dispose = render(() => createComponent(SafeMarkdown, { markdown }), host);
  const html = host.innerHTML;
  dispose();
  host.remove();
  if (!html.trim()) return false;
  return PrintManager.html(
    `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8" />
<title>${escapePrintHtml(title)}</title>
<style>@page { size: A4; margin: ${templatePrint ? '10mm' : '20mm 15mm 20mm 30mm'}; }${markdownPrintStyles(templatePrint)}</style>
</head>
<body>${html}</body>
</html>`,
    title,
  );
}
