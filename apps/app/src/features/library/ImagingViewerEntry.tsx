import { createSignal, For, type JSX, Show } from 'solid-js';

import { AppGlyph } from '@/components/AppGlyph';
import { FileButton } from '@/components/FileButton';
import { useFinePointer } from '@/components/fine-pointer';
import {
  createUserLibraryDocuments,
  dragCarriesFiles,
  findExampleStudy,
  importAndOpenImagingFiles,
  openImagingStudy,
  selectImagingStudies,
} from '@/features/library/imaging-entry';
import { USER_LIBRARY_CATALOG_HASH } from '@/features/library/user-library-routing';
import { formatModuleBytes } from '@/features/modules/module-display';
import {
  downloadUserLibraryExample,
  USER_LIBRARY_EXAMPLE_SLOTS,
  type UserLibraryExampleId,
  type UserLibraryExampleSlot,
  userLibraryFileAccept,
} from '@/state/user-library';

import './imaging-entry.css';

function exampleFormatLabel(slot: UserLibraryExampleSlot): string {
  return slot.id === 'ct' ? 'DICOM' : 'NIfTI';
}

function isBuiltInExampleDocument(document: {
  readonly exampleId?: UserLibraryExampleId | undefined;
  readonly fileName: string;
}): boolean {
  return USER_LIBRARY_EXAMPLE_SLOTS.some(
    (slot) => document.exampleId === slot.id || document.fileName === slot.fileName,
  );
}

/**
 * «Просмотр снимков» entry modal: built-in CT/MRI examples, a local file picker & drop target,
 * and the user's saved studies with a direct link to «Мои файлы».
 */
export function ImagingViewerEntry(props: { readonly onOpened: () => void }): JSX.Element {
  const documents = createUserLibraryDocuments();
  // Dragging a file onto the page is a desktop gesture: a phone is told to pick one.
  const canDrop = useFinePointer();
  const list = () => selectImagingStudies(documents());
  const userStudies = () => list().filter((study) => !isBuiltInExampleDocument(study));
  const [dragging, setDragging] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [loadingExample, setLoadingExample] = createSignal<{
    readonly id: UserLibraryExampleId;
    readonly progress: number;
  } | null>(null);
  const [problem, setProblem] = createSignal<string>();

  const importFiles = async (files: readonly File[]): Promise<void> => {
    setProblem(undefined);
    setBusy(true);
    const failure = await importAndOpenImagingFiles(files);
    setBusy(false);
    if (failure) setProblem(failure);
    else props.onOpened();
  };

  const openExample = async (slot: UserLibraryExampleSlot): Promise<void> => {
    if (loadingExample() || busy()) return;
    setProblem(undefined);
    const existing = findExampleStudy(documents(), slot.id, slot.fileName);
    if (existing) {
      openImagingStudy(existing);
      props.onOpened();
      return;
    }
    setLoadingExample({ id: slot.id, progress: 0 });
    try {
      const saved = await downloadUserLibraryExample(slot, (progress) => {
        setLoadingExample({ id: slot.id, progress });
      });
      setLoadingExample(null);
      openImagingStudy(saved);
      props.onOpened();
    } catch (cause) {
      setLoadingExample(null);
      setProblem(cause instanceof Error ? cause.message : `Не удалось открыть «${slot.title}».`);
    }
  };

  const myFilesLink = (label: string, testId?: string): JSX.Element => (
    <a
      class="imaging-entry__library-link"
      href={USER_LIBRARY_CATALOG_HASH}
      {...(testId ? { 'data-testid': testId } : {})}
      onClick={() => props.onOpened()}
    >
      {label}
    </a>
  );

  return (
    <section class="imaging-entry" data-testid="imaging-entry">
      <section class="imaging-entry__examples" aria-labelledby="imaging-entry-examples">
        <h3 class="imaging-entry__heading" id="imaging-entry-examples">
          Примеры снимков
        </h3>
        <ul class="imaging-entry__examples-list" data-testid="imaging-examples-list">
          <For each={USER_LIBRARY_EXAMPLE_SLOTS}>
            {(slot) => {
              const saved = () => findExampleStudy(documents(), slot.id, slot.fileName);
              const downloading = () => loadingExample()?.id === slot.id;
              const progressPercent = () => Math.round((loadingExample()?.progress ?? 0) * 100);
              return (
                <li class="imaging-entry__example-item">
                  <button
                    type="button"
                    class="imaging-entry__study imaging-entry__example"
                    data-testid={`imaging-example-${slot.id}`}
                    disabled={busy() || loadingExample() !== null}
                    onClick={() => void openExample(slot)}
                  >
                    <img
                      class="imaging-entry__preview"
                      src={`${import.meta.env.BASE_URL}${slot.previewPath}`}
                      alt=""
                      width={48}
                      height={48}
                      loading="lazy"
                      decoding="async"
                    />
                    <span class="imaging-entry__study-copy">
                      <span class="imaging-entry__study-title">{slot.title}</span>
                      <span class="imaging-entry__study-meta">
                        {exampleFormatLabel(slot)} ·{' '}
                        {formatModuleBytes(saved()?.byteLength ?? slot.expectedBytes)}
                      </span>
                    </span>
                    <span
                      class="imaging-entry__example-status"
                      classList={{ 'imaging-entry__example-status--ready': Boolean(saved()) }}
                    >
                      {downloading() ? `${progressPercent()} %` : saved() ? 'Открыть' : 'Скачать'}
                    </span>
                  </button>
                </li>
              );
            }}
          </For>
        </ul>
      </section>

      {/* biome-ignore lint/a11y/noStaticElementInteractions: a drop target; «Открыть новый файл» is the keyboard path. */}
      <div
        class="imaging-entry__drop"
        classList={{ 'imaging-entry__drop--active': dragging() }}
        data-testid="imaging-drop"
        onDragEnter={(event) => {
          if (!dragCarriesFiles(event.dataTransfer)) return;
          event.preventDefault();
          setDragging(true);
        }}
        onDragOver={(event) => {
          if (!dragCarriesFiles(event.dataTransfer)) return;
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(event) => {
          if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
          setDragging(false);
        }}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          void importFiles(Array.from(event.dataTransfer?.files ?? []));
        }}
      >
        <AppGlyph name="image" class="imaging-entry__icon" />
        <p class="imaging-entry__lead">
          {canDrop() ? 'Перетащите сюда снимок DICOM или NIfTI' : 'Выберите снимок DICOM или NIfTI'}
        </p>
        <p class="imaging-entry__hint">
          Файл сохранится в {myFilesLink('«Моих файлах»')} → «Исследования» и откроется в просмотре.
        </p>
        <FileButton
          variant="primary"
          accept={userLibraryFileAccept()}
          disabled={busy() || loadingExample() !== null}
          data-testid="imaging-file-input"
          onChange={(event) => {
            const files = Array.from(event.currentTarget.files ?? []);
            event.currentTarget.value = '';
            void importFiles(files);
          }}
        >
          {busy() ? 'Добавляем…' : 'Открыть новый файл'}
        </FileButton>
      </div>

      <Show when={problem()}>
        {(message) => (
          <p class="imaging-entry__problem" role="alert">
            {message()}
          </p>
        )}
      </Show>

      <section class="imaging-entry__studies" aria-labelledby="imaging-entry-studies">
        <div class="imaging-entry__studies-header">
          <h3 class="imaging-entry__heading" id="imaging-entry-studies">
            Открыть из моих файлов
          </h3>
          <Show when={userStudies().length > 0}>
            {myFilesLink('Мои файлы', 'imaging-my-files-folder-link')}
          </Show>
        </div>
        <Show
          when={userStudies().length > 0}
          fallback={
            <p class="imaging-entry__empty">
              В {myFilesLink('«Моих файлах»', 'imaging-my-files-link')} пока нет снимков.
              {canDrop() ? ' Откройте новый файл или перетащите его сюда.' : ''}
            </p>
          }
        >
          <ul class="imaging-entry__list">
            <For each={userStudies()}>
              {(study) => (
                <li class="imaging-entry__item">
                  <button
                    type="button"
                    class="imaging-entry__study"
                    onClick={() => {
                      openImagingStudy(study);
                      props.onOpened();
                    }}
                  >
                    <AppGlyph name="image" class="imaging-entry__study-icon" />
                    <span class="imaging-entry__study-copy">
                      <span class="imaging-entry__study-title">{study.title}</span>
                      <span class="imaging-entry__study-meta">
                        {study.fileName} · {formatModuleBytes(study.byteLength)}
                      </span>
                    </span>
                  </button>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </section>
    </section>
  );
}
