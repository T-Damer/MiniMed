import { createSignal, For, type JSX, Show } from 'solid-js';
import { toast } from 'solid-sonner';
import { AppGlyph } from '@/components/AppGlyph';
import { DictationButton } from '@/components/DictationButton';
import { appendDictatedText } from '@/components/dictation-text';
import { OverlayDialog } from '@/components/OverlayDialog';
import { saveHighlightNote } from '@/features/library/highlight-note';
import {
  removeUserHighlight,
  USER_HIGHLIGHT_COLORS,
  type UserDocumentHighlight,
  userHighlightColor,
} from '@/state/user-library-highlights';

import '@/features/library/document-highlights-sheet.css';

export function HighlightNoteDialog(props: {
  readonly item: UserDocumentHighlight;
  readonly onClose: () => void;
}): JSX.Element {
  const [draft, setDraft] = createSignal(props.item.note ?? '');
  const [color, setColor] = createSignal(userHighlightColor(props.item.color).id);
  const [saving, setSaving] = createSignal(false);
  const [dictationError, setDictationError] = createSignal<string | null>(null);
  const finish = async (action: () => Promise<void>): Promise<void> => {
    if (saving()) return;
    setSaving(true);
    try {
      await action();
      props.onClose();
    } catch {
      toast.error('Не удалось сохранить изменение. Попробуйте ещё раз.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <OverlayDialog open title="Заметка к выделению" dismissible={!saving()} onClose={props.onClose}>
      <div class="highlight-note">
        <blockquote
          class="highlight-note__quote"
          style={{ '--highlight-color': userHighlightColor(color()).fill }}
        >
          <span class="highlight-note__watermark" aria-hidden="true">
            “
          </span>
          <span class="highlight-note__fragment">{props.item.quote}</span>
        </blockquote>
        <div class="highlight-note__tools">
          <fieldset class="highlight-note__colors" aria-label="Цвет выделения">
            <For each={USER_HIGHLIGHT_COLORS}>
              {(swatch) => (
                <button
                  type="button"
                  class="highlight-note__color"
                  classList={{ 'highlight-note__color--selected': color() === swatch.id }}
                  style={{ '--highlight-color': swatch.fill }}
                  aria-label={swatch.label}
                  aria-pressed={color() === swatch.id}
                  disabled={saving()}
                  onClick={() => setColor(swatch.id)}
                >
                  <span class="highlight-note__swatch" />
                </button>
              )}
            </For>
          </fieldset>
          <button
            type="button"
            class="document-highlights__action highlight-note__delete"
            aria-label="Удалить выделение"
            title="Удалить выделение"
            disabled={saving()}
            onClick={() => void finish(() => removeUserHighlight(props.item.id))}
          >
            <AppGlyph name="trash" class="document-highlights__icon" />
          </button>
        </div>
        <textarea
          class="document-highlights__textarea highlight-note__textarea"
          rows={5}
          aria-label="Комментарий к выделению"
          placeholder="Запишите комментарий к фрагменту"
          value={draft()}
          disabled={saving()}
          onInput={(event) => setDraft(event.currentTarget.value)}
        />
        <Show when={dictationError()}>
          {(message) => (
            <p class="document-highlights__dictation-error" role="alert">
              {message()}
            </p>
          )}
        </Show>
        <div class="document-highlights__editor-actions">
          <DictationButton
            compact
            disabled={saving()}
            label="Надиктовать комментарий"
            onText={(spoken) => setDraft((value) => appendDictatedText(value, spoken))}
            onError={setDictationError}
          />
          <button
            type="button"
            class="document-highlights__editor-btn document-highlights__editor-btn--primary"
            disabled={saving()}
            onClick={() => void finish(() => saveHighlightNote(props.item, draft(), color()))}
          >
            Сохранить
          </button>
        </div>
      </div>
    </OverlayDialog>
  );
}
