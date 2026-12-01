import type { JSX } from 'solid-js';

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
  readonly onCreateNote?: () => void;
  readonly onDictate?: () => void;
}): JSX.Element {
  const recordingActive = (): boolean => Boolean(conversationSession.recorder());

  return (
    <fieldset
      class={`quick-note-split ${props.class ?? ''}`.trim()}
      aria-label="Быстрая заметка и диктовка"
    >
      <button
        type="button"
        class="quick-note-split__action quick-note-split__action--note"
        data-testid="quick-note-create"
        onClick={() => (props.onCreateNote ? props.onCreateNote() : openNewQuickNote())}
      >
        <span
          class="quick-note-split__icon-wrap quick-note-split__icon-wrap--note"
          aria-hidden="true"
        >
          <AppGlyph name="note-pencil" class="quick-note-split__icon" />
        </span>
        <span class="quick-note-split__label">+ Заметка</span>
      </button>

      <span class="quick-note-split__divider" aria-hidden="true" />

      <button
        type="button"
        class="quick-note-split__action quick-note-split__action--dictate"
        classList={{ 'quick-note-split__action--recording': recordingActive() }}
        data-testid="quick-note-dictate"
        onClick={() => (props.onDictate ? props.onDictate() : void conversationSession.prepare())}
      >
        <span
          class="quick-note-split__icon-wrap quick-note-split__icon-wrap--dictate"
          aria-hidden="true"
        >
          <AppGlyph name="microphone" class="quick-note-split__icon" />
        </span>
        <span class="quick-note-split__label">
          {recordingActive() ? 'Открыть запись' : 'Надиктовать'}
        </span>
      </button>
    </fieldset>
  );
}
