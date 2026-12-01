import type { CompiledKrBriefing, KrBriefTreatmentLine } from '@localmed/contracts';
import { For, type JSX, Show } from 'solid-js';

import '@/features/clinical/kr-briefing-panel.css';

const POP_LABELS: Readonly<Record<CompiledKrBriefing['population'], string>> = {
  adult: 'Взрослые',
  child: 'Дети',
  both: 'Взрослые и дети',
};

const LINE_LABELS: Readonly<Record<KrBriefTreatmentLine['line'], string>> = {
  '1st': '1-я линия',
  '2nd': '2-я линия',
  alt: 'Альтернатива',
  rescue: 'Неотложная',
  prophylaxis: 'Профилактика',
  maintenance: 'Поддерживающая',
  other: 'Терапия',
};

function BriefSection(props: {
  readonly title: string;
  readonly items: readonly string[];
}): JSX.Element {
  return (
    <Show when={props.items.length > 0}>
      <section class="kr-brief__card">
        <h3 class="kr-brief__card-title">{props.title}</h3>
        <ul class="kr-brief__list">
          <For each={props.items}>{(item) => <li class="kr-brief__list-item">{item}</li>}</For>
        </ul>
      </section>
    </Show>
  );
}

/**
 * First-screen clinician briefing for a Clinical Recommendation (КР): condition overview,
 * epidemiology, clinical course variants, diagnostics, treatment lines & drug links, and
 * rehabilitation — rendered instantly from the offline `kr-briefings.json.gz` companion pack
 * even before the full КР text module is downloaded.
 */
export function KrBriefingPanel(props: {
  readonly briefing: CompiledKrBriefing;
  readonly onOpenDrug?: ((drugName: string, targetId?: string | null) => void) | undefined;
  readonly onOpenIcd?: ((code: string) => void) | undefined;
}): JSX.Element {
  return (
    <section
      class="kr-brief"
      aria-label="Краткий клинический брифинг"
      data-testid="kr-briefing-panel"
    >
      <div class="kr-brief__meta-row">
        <span class="kr-brief__pill kr-brief__pill--pop">
          {POP_LABELS[props.briefing.population]}
        </span>
        <Show when={props.briefing.year}>
          {(year) => <span class="kr-brief__pill">{year()}</span>}
        </Show>
        <For each={props.briefing.icd10.slice(0, 6)}>
          {(code) => (
            <button type="button" class="kr-brief__code" onClick={() => props.onOpenIcd?.(code)}>
              {code}
            </button>
          )}
        </For>
        <For each={props.briefing.icd11.slice(0, 4)}>
          {(code11) => <span class="kr-brief__code kr-brief__code--icd11">МКБ-11: {code11}</span>}
        </For>
      </div>

      <Show when={props.briefing.definition}>
        <p class="kr-brief__definition">{props.briefing.definition}</p>
      </Show>

      <div class="kr-brief__grid">
        <BriefSection title="У кого чаще встречается" items={props.briefing.epidemiology} />
        <BriefSection
          title="Варианты течения и классификация"
          items={props.briefing.courseVariants}
        />
        <BriefSection title="Диагностика" items={props.briefing.diagnostics} />
        <BriefSection
          title="Немедикаментозное и неотложное"
          items={props.briefing.nonDrugAndUrgent}
        />
        <BriefSection title="Реабилитация и наблюдение" items={props.briefing.rehabilitation} />
      </div>

      <Show when={props.briefing.treatmentLines.length > 0}>
        <section class="kr-brief__therapy" data-testid="kr-brief-treatment">
          <h3 class="kr-brief__card-title">Варианты и схемы лечения</h3>
          <ul class="kr-brief__lines">
            <For each={props.briefing.treatmentLines}>
              {(line) => (
                <li class="kr-brief__line">
                  <div class="kr-brief__line-head">
                    <span class="kr-brief__line-badge">{LINE_LABELS[line.line]}</span>
                    <Show when={line.uur}>
                      {(uur) => (
                        <span class="kr-brief__evidence">
                          УУР {uur()}
                          {line.udd ? ` · УДД ${line.udd}` : ''}
                        </span>
                      )}
                    </Show>
                    <For each={line.drugs}>
                      {(drug) => (
                        <button
                          type="button"
                          class="kr-brief__drug-chip"
                          onClick={() => props.onOpenDrug?.(drug)}
                        >
                          {drug}
                        </button>
                      )}
                    </For>
                  </div>
                  <p class="kr-brief__line-text">{line.summary}</p>
                </li>
              )}
            </For>
          </ul>
        </section>
      </Show>

      <Show when={props.briefing.crossLinks.length > 0}>
        <div class="kr-brief__crosslinks" data-testid="kr-brief-crosslinks">
          <span class="kr-brief__crosslinks-label">Препараты в тексте КР:</span>
          <div class="kr-brief__crosslinks-list">
            <For each={props.briefing.crossLinks.slice(0, 12)}>
              {(link) => (
                <button
                  type="button"
                  class="kr-brief__drug-chip"
                  onClick={() => props.onOpenDrug?.(link.canonical, link.targetId)}
                >
                  {link.canonical}
                </button>
              )}
            </For>
          </div>
        </div>
      </Show>
    </section>
  );
}
