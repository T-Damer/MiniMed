import { For, type JSX, Show } from 'solid-js';
import { Button } from '@/components/Button';
import { OverlayDialog } from '@/components/OverlayDialog';
import type { PatientNoteRevision } from '@/state/patient-notes';

import '@/features/notes/note-revisions.css';

export function NoteRevisionDialog(props: {
  readonly open: boolean;
  readonly revisions: readonly PatientNoteRevision[];
  readonly onClose: () => void;
  readonly onRestore: (revision: PatientNoteRevision) => void;
}): JSX.Element {
  return (
    <OverlayDialog open={props.open} title="История редакций" onClose={props.onClose}>
      <Show
        when={props.revisions.length}
        fallback={<p class="note-revisions__empty">Предыдущих редакций пока нет.</p>}
      >
        <div class="note-revisions">
          <For each={[...props.revisions].reverse()}>
            {(revision) => (
              <article class="note-revisions__entry">
                <time class="note-revisions__date" dateTime={revision.savedAt}>
                  {new Date(revision.savedAt).toLocaleString('ru-RU')}
                </time>
                <strong class="note-revisions__title">{revision.title || 'Без названия'}</strong>
                <p class="note-revisions__preview">{revision.text || 'Пустая запись'}</p>
                <Button variant="quiet" onClick={() => props.onRestore(revision)}>
                  Восстановить эту версию
                </Button>
              </article>
            )}
          </For>
        </div>
      </Show>
    </OverlayDialog>
  );
}
