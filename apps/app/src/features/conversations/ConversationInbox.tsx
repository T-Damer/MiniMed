import { createSignal, type JSX } from 'solid-js';

import { AppGlyph } from '@/components/AppGlyph';
import { Button } from '@/components/Button';
import { createDebouncedValue } from '@/components/debounced-value';
import { NavBack } from '@/components/NavBack';
import { Page } from '@/components/Page';
import { ConversationRecordingList } from '@/features/conversations/ConversationRecordingList';
import { conversationSession } from '@/features/conversations/conversation-session';
import { notesPath } from '@/features/notes/notes-routing';
import { navigateBack } from '@/state/app-back';

export function ConversationInbox(): JSX.Element {
  const [query, setQuery] = createSignal('');
  const settled = createDebouncedValue(query, 150);
  return (
    <>
      <Page
        title="Записи бесед"
        headerSearch={{
          value: query(),
          onInput: setQuery,
          onClear: () => setQuery(''),
          placeholder: 'Записи бесед',
          ariaLabel: 'Поиск записей',
          testId: 'conversation-search',
        }}
        navigation={
          <NavBack aria-label="Назад к заметкам" onClick={() => navigateBack(notesPath())} />
        }
        actions={
          <Button
            variant="icon"
            aria-label="Новая запись"
            icon={<AppGlyph name="microphone" />}
            onClick={() => conversationSession.prepare()}
          />
        }
      />
      <ConversationRecordingList query={settled()} />
    </>
  );
}
