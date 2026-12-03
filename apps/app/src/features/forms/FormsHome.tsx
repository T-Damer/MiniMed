import { createMemo, createSignal, For, type JSX, Show } from 'solid-js';
import { PAGE_HEROES } from '@/app/page-heroes';

import { createDebouncedValue } from '@/components/debounced-value';
import { ListGroup, ListRow } from '@/components/ListRow';
import { NavBack } from '@/components/NavBack';
import { Page } from '@/components/Page';
import { QueryEmptyState } from '@/components/QueryEmptyState';
import { Heading } from '@/components/Text';
import { searchFormSchemas } from '@/features/forms/form-registry';
import { notesFormsPath, notesPath, notesPatientsPath } from '@/features/notes/notes-routing';
import '@/styles/forms.css';
import { navigateBack } from '@/state/app-back';

export function FormsHome(props: {
  readonly backLabel: string;
  readonly patientId?: string | undefined;
  readonly episodeId?: string | undefined;
  readonly onNavigate: (path: string) => void;
}): JSX.Element {
  const [query, setQuery] = createSignal('');
  const settledQuery = createDebouncedValue(query, 150);
  const forms = createMemo(() => searchFormSchemas(settledQuery()));
  return (
    <section class="forms-workspace" aria-label="Формы">
      <Page
        hero={PAGE_HEROES.forms}
        navigation={
          <NavBack
            class="knowledge-back-button"
            aria-label={props.patientId ? 'К карточке пациента' : props.backLabel}
            onClick={() =>
              navigateBack(props.patientId ? notesPatientsPath(props.patientId) : notesPath())
            }
          />
        }
        title={<Heading depth={1}>Формы</Heading>}
        headerSearch={{
          value: query(),
          onInput: setQuery,
          placeholder: 'Формы',
          ariaLabel: 'Поиск форм',
        }}
        help={
          <>
            <p>Официальные учётные формы Минздрава.</p>
            <p>
              Заполняются по данным карточки пациента и профиля «Врач и организация»; печатаются для
              подписи и печати.
            </p>
          </>
        }
        helpTitle="О формах"
      />
      <Show when={forms().length > 0} fallback={<QueryEmptyState />}>
        <ListGroup class="forms-home__list" label="Формы">
          <For each={forms()}>
            {(schema) => (
              <ListRow
                class="forms-home__card"
                icon="file-text"
                tone="blue"
                title={schema.title}
                subtitle={`Форма № ${schema.formNumber}`}
                onClick={() =>
                  props.onNavigate(
                    notesFormsPath(schema.id, {
                      ...(props.patientId ? { patientId: props.patientId } : {}),
                      ...(props.episodeId ? { episodeId: props.episodeId } : {}),
                    }),
                  )
                }
              />
            )}
          </For>
        </ListGroup>
      </Show>
    </section>
  );
}
