import { For, type JSX, Show } from 'solid-js';
import { Disclosure } from '@/components/Disclosure';
import { ListGroup, ListRow } from '@/components/ListRow';
import { clinical, topics } from '@/features/antimicrobial-spectrum/clinical';
import type { Profile } from '@/features/antimicrobial-spectrum/directory';
import { guidelineTitles } from '@/features/antimicrobial-spectrum/guidelines';
import { type Infection, infections } from '@/features/antimicrobial-spectrum/infections';
import {
  DiagnosticMethods,
  MicrobeDetails,
} from '@/features/antimicrobial-spectrum/MicrobeDetails';
import { BriefLinkedText } from '@/features/medications/codebook/BriefLinkedText';
import { clinicalDocumentIdForEdition } from '@/features/modules/clinical-editions';
import { openDocumentOverlay } from '@/state/document-navigation';

function Disease(props: { readonly id: Infection }): JSX.Element {
  const disease = infections[props.id];
  return (
    <>
      <div class="infection__panel">
        <DiagnosticMethods id={props.id} />
        <For each={topics}>
          {(title, index) => (
            <Disclosure variant="inline" title={title} defaultOpen={index() === 0}>
              <div class="infection__text">
                <BriefLinkedText text={clinical[props.id].sections[index()] ?? ''} />
              </div>
            </Disclosure>
          )}
        </For>
      </div>
      <ListGroup heading="МКБ-10">
        <ListRow
          title={<span class="spectrum__label">{disease.title}</span>}
          value={disease.code}
          subtitle={
            disease.code !== disease.indexCode ? `Открыть рубрику ${disease.indexCode}` : undefined
          }
          onClick={() =>
            openDocumentOverlay(
              `rls.mkb.node.${disease.indexCode.toLowerCase().replaceAll('.', '-')}`,
              null,
              {
                title:
                  disease.indexCode === disease.code
                    ? `${disease.code} · ${disease.title}`
                    : disease.indexCode,
                preferSummary: true,
              },
            )
          }
        />
      </ListGroup>
      <Show when={disease.editions.length}>
        <ListGroup heading="Клинические рекомендации">
          <For each={disease.editions}>
            {(id) => (
              <ListRow
                icon="book-open"
                title={<span class="spectrum__label">{guidelineTitles[id]}</span>}
                onClick={() =>
                  openDocumentOverlay(clinicalDocumentIdForEdition(id), null, {
                    preferSummary: true,
                    title: guidelineTitles[id] ?? id,
                  })
                }
              />
            )}
          </For>
        </ListGroup>
      </Show>
    </>
  );
}
export function InfectionBrief(props: {
  readonly name: string;
  readonly profile: Profile;
  readonly current: Infection;
  readonly onSelect: (id: Infection) => void;
}): JSX.Element {
  return (
    <div class="infection">
      <MicrobeDetails name={props.name} profile={props.profile} />
      <Show
        when={props.profile.diseases.length > 1}
        fallback={<h3 class="spectrum__name">{infections[props.current].title}</h3>}
      >
        <ListGroup heading="Заболевания">
          <For each={props.profile.diseases}>
            {(id) => (
              <ListRow
                title={<span class="spectrum__label">{infections[id].title}</span>}
                selected={props.current === id}
                chevron={false}
                value={infections[id].code}
                onClick={() => props.onSelect(id)}
              />
            )}
          </For>
        </ListGroup>
      </Show>
      <Show when={props.current} keyed>
        {(id) => <Disease id={id} />}
      </Show>
    </div>
  );
}
