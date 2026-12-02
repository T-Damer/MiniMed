import type { CompiledKrBriefing, KrBriefTreatmentLine } from '@localmed/contracts';
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  type JSX,
  Match,
  Show,
  Switch,
} from 'solid-js';

import { type KrBriefingTabId, krBriefingTabs } from '@/features/clinical/kr-briefing-tabs';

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

function BriefBulletList(props: { readonly items: readonly string[] }): JSX.Element {
  return (
    <ul class="kr-brief__list">
      <For each={props.items}>{(item) => <li class="kr-brief__list-item">{item}</li>}</For>
    </ul>
  );
}

/**
 * First-screen clinician briefing for a Clinical Recommendation (КР):
 * compact metadata + 1-paragraph definition + tappable briefing buttons (collapsed by default)
 * so the full official КР text starts immediately below, while any section opens in 1 tap.
 */
export function KrBriefingPanel(props: {
  readonly briefing: CompiledKrBriefing;
  readonly onOpenDrug?: ((drugName: string, targetId?: string | null) => void) | undefined;
  readonly onOpenIcd?: ((code: string) => void) | undefined;
}): JSX.Element {
  const [activeTab, setActiveTab] = createSignal<KrBriefingTabId | null>(null);
  const tabs = createMemo(() => krBriefingTabs(props.briefing));

  createEffect(() => {
    // Reset open drawer when switching to another КР document.
    props.briefing.krId;
    setActiveTab(null);
  });

  const toggleTab = (id: KrBriefingTabId): void => {
    setActiveTab((current) => (current === id ? null : id));
  };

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

      <Show when={tabs().length > 0}>
        <nav class="kr-brief__buttons" aria-label="Разделы брифинга">
          <For each={tabs()}>
            {(tab) => {
              const isOpen = () => activeTab() === tab.id;
              return (
                <button
                  type="button"
                  class="kr-brief__tab"
                  classList={{ 'kr-brief__tab--active': isOpen() }}
                  aria-expanded={isOpen()}
                  data-testid={`kr-brief-tab-${tab.id}`}
                  onClick={() => toggleTab(tab.id)}
                >
                  <span class="kr-brief__tab-label">{tab.label}</span>
                  <span
                    class="kr-brief__tab-count"
                    classList={{ 'kr-brief__tab-count--active': isOpen() }}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            }}
          </For>
        </nav>
      </Show>

      <Show when={activeTab()}>
        {(openId) => (
          <div class="kr-brief__drawer" data-testid="kr-brief-drawer">
            <Switch>
              <Match when={openId() === 'treatment'}>
                <section class="kr-brief__therapy" data-testid="kr-brief-treatment">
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
              </Match>
              <Match when={openId() === 'diagnostics'}>
                <BriefBulletList items={props.briefing.diagnostics} />
              </Match>
              <Match when={openId() === 'course'}>
                <BriefBulletList items={props.briefing.courseVariants} />
              </Match>
              <Match when={openId() === 'urgent'}>
                <BriefBulletList items={props.briefing.nonDrugAndUrgent} />
              </Match>
              <Match when={openId() === 'epidemiology'}>
                <BriefBulletList items={props.briefing.epidemiology} />
              </Match>
              <Match when={openId() === 'rehabilitation'}>
                <BriefBulletList items={props.briefing.rehabilitation} />
              </Match>
              <Match when={openId() === 'drugs'}>
                <div class="kr-brief__crosslinks-list" data-testid="kr-brief-crosslinks">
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
              </Match>
            </Switch>
          </div>
        )}
      </Show>
    </section>
  );
}
