import { For, type JSX, Show } from 'solid-js';
import { Disclosure } from '@/components/Disclosure';
import { ListGroup, ListRow } from '@/components/ListRow';
import { diagnosticTests } from '@/features/antimicrobial-spectrum/diagnostics';
import type { Profile } from '@/features/antimicrobial-spectrum/directory';
import type { Infection } from '@/features/antimicrobial-spectrum/infections';
import { vaccinationFor } from '@/features/antimicrobial-spectrum/prevention';
import { microbialTraits } from '@/features/antimicrobial-spectrum/traits';
import { BriefLinkedText } from '@/features/medications/codebook/BriefLinkedText';
import { notesVaccinationPath } from '@/features/notes/notes-routing';

export function MicrobeDetails(props: {
  readonly name: string;
  readonly profile: Profile;
}): JSX.Element {
  const traits = microbialTraits(props.name, props.profile);
  const { vaccine, indications, status } = vaccinationFor(props.name);
  return (
    <div class="infection__panel">
      <Show when={traits}>
        {(data) => (
          <Disclosure
            variant="inline"
            title={props.profile.form === 'virus' ? 'Строение вируса' : 'Строение и токсины'}
          >
            <div class="infection__text">
              <BriefLinkedText text={data().structure} />
              <Show when={data().wall}>{(text) => <BriefLinkedText text={text()} />}</Show>
              <Show when={data().toxin}>{(text) => <BriefLinkedText text={text()} />}</Show>
            </div>
          </Disclosure>
        )}
      </Show>
      <Disclosure variant="inline" title="Вакцинация в России" description={status}>
        <div class="infection__text">
          <Show
            when={vaccine}
            fallback="Плановая вакцинация против этого возбудителя в России не предусмотрена."
          >
            {(entry) => (
              <>
                <BriefLinkedText text={entry().detail} />
                <Show when={entry().kind !== 'other'}>
                  <span>
                    Бесплатно для указанных в календаре групп в медорганизациях, участвующих в
                    территориальной программе ОМС. Наличие доз уточняют на месте.
                  </span>
                </Show>
              </>
            )}
          </Show>
          <Show when={indications}>
            {(row) => (
              <Disclosure title="Кому по эпидпоказаниям" variant="inline">
                <div class="infection__text">
                  <For each={row().categories}>
                    {(block) => <BriefLinkedText text={block.text} />}
                  </For>
                </div>
              </Disclosure>
            )}
          </Show>
          <ListGroup label="Прививки">
            <ListRow
              icon="calendar"
              title="Календарь прививок"
              href={notesVaccinationPath(vaccine?.kind === 'epidemic' ? 'epidemic' : 'national')}
            />
          </ListGroup>
        </div>
      </Disclosure>
    </div>
  );
}

export function DiagnosticMethods(props: { readonly id: Infection }): JSX.Element {
  return (
    <Disclosure variant="inline" title="Диагностика и анализы">
      <div class="infection__samples">
        <For each={diagnosticTests[props.id]}>
          {(test) => (
            <div class="infection__sample">
              <span class="infection__material">{test.sample}</span>
              <strong class="infection__method">{test.method}</strong>
              <span class="infection__access">{test.access}</span>
              <BriefLinkedText text={test.interpretation} />
            </div>
          )}
        </For>
      </div>
    </Disclosure>
  );
}
