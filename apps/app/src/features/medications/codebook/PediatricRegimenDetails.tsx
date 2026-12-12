import { createSignal, For, type JSX, Show } from 'solid-js';
import { BriefLinkedText } from '@/features/medications/codebook/BriefLinkedText';
import {
  dosesAtAge,
  type GuideEntry,
  regimenFor,
} from '@/features/medications/codebook/pediatric-guide';
import type { PediatricDose } from '@/features/medications/codebook/pediatric-regimens';

const origins = {
  label: 'Инструкция США',
  'off-label': 'Вне инструкции · Stahl & Grady, 2018',
  missing: 'Ограничение данных',
};

function ageBand(dose: PediatricDose) {
  if (dose.min === null || dose.max === null) return '';
  if (dose.min === dose.max) return dose.min + ' лет';
  return (dose.min < 1 ? dose.min * 12 + ' мес. – ' : dose.min + '–') + dose.max + ' лет';
}

// Defer clinical linking until the user opens this part of the reference.
function ReferenceSection(props: { title: string; children: JSX.Element }) {
  const [open, setOpen] = createSignal(false);
  return (
    <details
      class="pediatric-guide__section"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary class="pediatric-guide__summary">{props.title}</summary>
      <Show when={open()}>
        <div class="pediatric-guide">{props.children}</div>
      </Show>
    </details>
  );
}

export function PediatricRegimenDetails(props: { entry: GuideEntry; age?: number | undefined }) {
  const record = () => regimenFor(props.entry);
  const doses = () => dosesAtAge(props.entry, props.age);
  const sources = (folios: string) => (
    <div class="pediatric-guide__caption">
      Stahl &amp; Grady, 2018 · {folios} электронной версии
      <For each={record().sources}>
        {(source) => (
          <a
            class="pediatric-guide__source"
            target="_blank"
            rel="noopener noreferrer"
            href={'https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=' + source.setId}
          >
            DailyMed · {source.name} · {source.year}
          </a>
        )}
      </For>
    </div>
  );
  return (
    <>
      <ReferenceSection title="Дозирование">
        <Show
          when={doses().length}
          fallback={
            <div class="pediatric-guide__caption">Для выбранного возраста схема не приведена.</div>
          }
        >
          <Show when={record().note}>
            {(note) => (
              <div class="pediatric-guide__indication">
                <BriefLinkedText text={note()} />
              </div>
            )}
          </Show>
          <For each={doses()}>
            {(dose) => (
              <div class="pediatric-guide__indication">
                <div class="pediatric-guide__caption">{origins[dose.kind]}</div>
                <strong class="pediatric-guide__heading">
                  <Show when={ageBand(dose)}>{(age) => <>{age()} · </>}</Show>
                  <BriefLinkedText text={dose.title} />
                </strong>
                <BriefLinkedText text={dose.text} />
              </div>
            )}
          </For>
        </Show>
        {sources(
          'листы ' + (Number(props.entry.pages[8]) + 1) + ', ' + (Number(props.entry.pages[8]) + 3),
        )}
      </ReferenceSection>
      <ReferenceSection title="Взаимодействия">
        <div class="pediatric-guide__caption">Выборка значимых сочетаний</div>
        <For each={record().interactions}>
          {(text) => (
            <div class="pediatric-guide__indication">
              <BriefLinkedText text={text} />
            </div>
          )}
        </For>
        {sources('лист ' + props.entry.pages[9])}
      </ReferenceSection>
    </>
  );
}
