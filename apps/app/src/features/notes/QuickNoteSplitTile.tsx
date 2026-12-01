import { type JSX, Show } from 'solid-js';

import { AppGlyph } from '@/components/AppGlyph';
import { conversationSession } from '@/features/conversations/conversation-session';
import { openNewQuickNote } from '@/features/notes/quick-note-entry';

import '@/features/notes/quick-note-split-tile.css';

/**
 * Split 50/50 quick-capture tile: left half creates a new blank note in one tap,
 * right half starts (or reopens) voice dictation & transcription.
 */
export function QuickNoteSplitTile(props: {
  readonly class?: string;
  readonly variant?: 'compact' | 'wide';
  readonly onCreateNote?: () => void;
  readonly onDictate?: () => void;
}): JSX.Element {
  const recordingActive = (): boolean => Boolean(conversationSession.recorder());
  const wide = (): boolean => props.variant === 'wide';

  return (
    <fieldset
      class={`quick-note-split ${wide() ? 'quick-note-split--wide' : ''} ${props.class ?? ''}`.trim()}
      aria-label="Быстрая заметка и диктовка"
    >
      <button
        type="button"
        class="quick-note-split__action quick-note-split__action--note"
        classList={{ 'quick-note-split__action--wide': wide() }}
        data-testid="quick-note-create"
        onClick={() => (props.onCreateNote ? props.onCreateNote() : openNewQuickNote())}
      >
        <span
          class="quick-note-split__icon-wrap quick-note-split__icon-wrap--note"
          classList={{ 'quick-note-split__icon-wrap--wide': wide() }}
          aria-hidden="true"
        >
          <AppGlyph name="note-pencil" class="quick-note-split__icon" />
        </span>
        <span class="quick-note-split__copy">
          <span class="quick-note-split__label">+ Заметка</span>
          <Show when={wide()}>
            <span class="quick-note-split__sub">Новая запись</span>
          </Show>
        </span>
      </button>

      <span class="quick-note-split__divider" aria-hidden="true" />

      <button
        type="button"
        class="quick-note-split__action quick-note-split__action--dictate"
        classList={{
          'quick-note-split__action--wide': wide(),
          'quick-note-split__action--recording': recordingActive(),
        }}
        data-testid="quick-note-dictate"
        onClick={() => (props.onDictate ? props.onDictate() : void conversationSession.prepare())}
      >
        <span
          class="quick-note-split__icon-wrap quick-note-split__icon-wrap--dictate"
          classList={{ 'quick-note-split__icon-wrap--wide': wide() }}
          aria-hidden="true"
        >
          <AppGlyph name="microphone" class="quick-note-split__icon" />
        </span>
        <span class="quick-note-split__copy">
          <span class="quick-note-split__label">
            {recordingActive() ? 'Открыть запись' : 'Надиктовать'}
          </span>
          <Show when={wide()}>
            <span class="quick-note-split__sub">
              {recordingActive() ? 'Идёт диктовка' : 'Голосом офлайн'}
            </span>
          </Show>
        </span>
      </button>
    </fieldset>
  );
}
