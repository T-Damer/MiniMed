import type {
  CompiledKrBriefing,
  KrBriefTreatmentLine,
  MedicalDocumentSummary,
} from '@localmed/contracts';
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  type JSX,
  lazy,
  Match,
  Show,
  Suspense,
  Switch,
} from 'solid-js';

import { AppGlyph } from '@/components/AppGlyph';
import { afterBodyScrollUnlocked } from '@/components/body-scroll-lock';
import { OverlayDialog } from '@/components/OverlayDialog';
import { openAssessment } from '@/features/assessments/assessment-links';
import { KrDiagnosisDetails } from '@/features/clinical/KrDiagnosisDetails';
import { KrSickLeaveDetails } from '@/features/clinical/KrSickLeaveDetails';
import {
  type KrBriefingTabId,
  krBriefingTabs,
  krDrugLinks,
  krRelatedInterviews,
  krSickLeaveResults,
} from '@/features/clinical/kr-briefing-tabs';
import type { KrSchemeDocumentSection } from '@/features/clinical/kr-scheme-resolve';
import { peekSickLeaveData } from '@/features/sick-leave/sick-leave-data';
import { afterLayersClosed } from '@/state/history-layer';

import '@/features/clinical/kr-briefing-panel.css';

const KrScheme = lazy(() =>
  import('@/features/clinical/KrScheme').then((module) => ({ default: module.KrScheme })),
);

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
  readonly availableDocuments?: readonly MedicalDocumentSummary[] | undefined;
  readonly sections?: readonly KrSchemeDocumentSection[] | undefined;
  readonly renderText?: ((text: string) => JSX.Element) | undefined;
  readonly onOpenSource?: ((anchor: string) => void) | undefined;
  readonly onClassificationSource?: (() => void) | undefined;
  readonly onOpenDrug?: ((drugName: string, targetId?: string | null) => void) | undefined;
  readonly onOpenIcd?: ((code: string) => void) | undefined;
}): JSX.Element {
  const [activeTab, setActiveTab] = createSignal<KrBriefingTabId | null>(null);
  const [schemesOpen, setSchemesOpen] = createSignal(false);
  const hasSchemes = () =>
    Boolean(props.sections && props.renderText && props.onOpenSource && props.onOpenDrug);
  const letter = peekSickLeaveData();
  const sickLeave = createMemo(() => krSickLeaveResults(props.briefing, letter));
  const tabs = createMemo(() => krBriefingTabs(props.briefing, sickLeave()));
  const interviews = createMemo(() => krRelatedInterviews(props.briefing.krId));
  const modalTitle = () => {
    const tab = tabs().find((item) => item.id === activeTab());
    return tab?.title ?? tab?.label ?? '';
  };

  createEffect(() => {
    // Reset open drawer when switching to another КР document.
    props.briefing.krId;
    setActiveTab(null);
    setSchemesOpen(false);
  });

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
      </div>

      <Show when={props.briefing.definition}>
        <p class="kr-brief__definition">{props.briefing.definition}</p>
      </Show>

      <Show when={tabs().length > 0 || hasSchemes()}>
        <nav class="kr-briefing-grid" aria-label="Разделы брифинга">
          <Show when={hasSchemes()}>
            <button
              type="button"
              class="kr-briefing-grid__btn kr-briefing-grid__btn--schemes"
              classList={{ 'menu-owner--open': schemesOpen() }}
              aria-label="Схемы и маршрут ведения"
              aria-haspopup="dialog"
              aria-expanded={schemesOpen()}
              data-testid="kr-brief-tab-schemes"
              onClick={() => setSchemesOpen(true)}
            >
              <span class="kr-briefing-grid__circle kr-briefing-grid__circle--schemes">
                <AppGlyph name="graph" class="kr-briefing-grid__glyph" />
              </span>
              <span class="kr-briefing-grid__label kr-briefing-grid__label--schemes">Схемы</span>
            </button>
          </Show>
          <For each={tabs()}>
            {(tab) => (
              <button
                type="button"
                class="kr-briefing-grid__btn"
                classList={{ 'menu-owner--open': activeTab() === tab.id }}
                aria-label={`${tab.title ?? tab.label}: ${tab.count}`}
                aria-haspopup="dialog"
                aria-expanded={activeTab() === tab.id}
                data-testid={`kr-brief-tab-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
              >
                <span class={`kr-briefing-grid__circle kr-briefing-grid__circle--${tab.tone}`}>
                  <AppGlyph name={tab.icon} class="kr-briefing-grid__glyph" />
                  <span class="kr-briefing-grid__badge">{tab.count}</span>
                </span>
                <span class="kr-briefing-grid__label">{tab.label}</span>
              </button>
            )}
          </For>
        </nav>
      </Show>

      <For each={interviews()}>
        {(interview) => (
          <button
            type="button"
            class="kr-brief__diagnosis kr-brief__diagnosis--link"
            onClick={() => openAssessment(interview.slug)}
          >
            <AppGlyph name="list-checks" class="kr-brief__diagnosis-arrow" />
            <span class="kr-brief__diagnosis-title">
              <span class="kr-brief__mapping-label">Дополнительно в MiniMed</span>
              <br />
              {interview.title}
            </span>
            <AppGlyph name="caret-right" class="kr-brief__diagnosis-arrow" />
          </button>
        )}
      </For>

      <OverlayDialog
        open={activeTab() !== null}
        title={modalTitle()}
        onClose={() => setActiveTab(null)}
      >
        <div class="kr-brief__drawer" data-testid="kr-brief-drawer">
          <Switch>
            <Match when={activeTab() === 'icd'}>
              <KrDiagnosisDetails
                briefing={props.briefing}
                availableDocuments={props.availableDocuments}
                onOpenIcd={props.onOpenIcd}
              />
            </Match>
            <Match when={activeTab() === 'sick-leave' && letter}>
              {(source) => <KrSickLeaveDetails letter={source()} results={sickLeave()} />}
            </Match>
            <Match when={activeTab() === 'treatment'}>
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
                                disabled={!props.onOpenDrug}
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
            <Match when={activeTab() === 'diagnostics'}>
              <BriefBulletList items={props.briefing.diagnostics} />
            </Match>
            <Match when={activeTab() === 'course'}>
              <BriefBulletList items={props.briefing.courseVariants} />
              <Show when={props.onClassificationSource}>
                {(open) => (
                  <button
                    type="button"
                    class="kr-brief__drug-chip"
                    onClick={() => {
                      setActiveTab(null);
                      afterLayersClosed(() => {
                        afterBodyScrollUnlocked(() => {
                          requestAnimationFrame(() => open()());
                        });
                      });
                    }}
                  >
                    К разделу классификации
                  </button>
                )}
              </Show>
            </Match>
            <Match when={activeTab() === 'urgent'}>
              <BriefBulletList items={props.briefing.nonDrugAndUrgent} />
            </Match>
            <Match when={activeTab() === 'epidemiology'}>
              <BriefBulletList items={props.briefing.epidemiology} />
            </Match>
            <Match when={activeTab() === 'rehabilitation'}>
              <BriefBulletList items={props.briefing.rehabilitation} />
            </Match>
            <Match when={activeTab() === 'drugs'}>
              <div class="kr-brief__crosslinks-list" data-testid="kr-brief-crosslinks">
                <For each={krDrugLinks(props.briefing)}>
                  {(link) => (
                    <button
                      type="button"
                      class="kr-brief__drug-chip"
                      disabled={!props.onOpenDrug}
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
      </OverlayDialog>
      <Show
        when={
          schemesOpen() &&
          props.sections &&
          props.renderText &&
          props.onOpenSource &&
          props.onOpenDrug
            ? {
                sections: props.sections,
                renderText: props.renderText,
                onOpenSource: props.onOpenSource,
                onOpenDrug: props.onOpenDrug,
              }
            : undefined
        }
      >
        {(binding) => (
          <Suspense>
            <KrScheme
              open={schemesOpen()}
              onClose={() => setSchemesOpen(false)}
              briefing={props.briefing}
              sections={binding().sections}
              renderText={binding().renderText}
              openReference={binding().onOpenDrug}
              onOpenSource={binding().onOpenSource}
            />
          </Suspense>
        )}
      </Show>
    </section>
  );
}
