import { createSignal, For, type JSX, Show } from 'solid-js';
import {
  interactionBriefs,
  type interactionRules,
  sourcesForInteractions,
} from '@/features/drug-interactions/interaction-briefs';
import type { PharmacologyInteractionFinding } from '@/features/medications/pharmacology/pharmacology-interactions';

export function InteractionBriefs(props: {
  readonly first: string;
  readonly second?: string;
}): JSX.Element {
  return (
    <InteractionFindings
      heading="Важные взаимодействия"
      emergency
      testId="interaction-briefs"
      findings={interactionBriefs(props.first, props.second)}
    />
  );
}

export function InteractionFindings(props: {
  readonly findings: readonly PharmacologyInteractionFinding[];
  readonly heading: string;
  readonly emergency?: boolean;
  readonly testId: string;
}): JSX.Element {
  return (
    <Show when={props.findings.length > 0}>
      <section
        class="drug-interactions__pharmacology"
        aria-label={props.heading}
        data-testid={props.testId}
      >
        <h4 class="drug-interactions__pharmacology-title">{props.heading}</h4>
        <Show when={props.emergency}>
          <p class="drug-interactions__pharmacology-detail">
            <strong class="drug-interactions__urgent">Если уже приняли.</strong> При нарушении
            дыхания, потере сознания или судорогах сразу звоните 112. При подозрении на отравление
            срочно обратитесь за помощью, даже без симптомов. Не вызывайте рвоту. Подготовьте
            названия, дозы и время приёма.
          </p>
        </Show>
        <ul class="drug-interactions__pharmacology-list">
          <For each={props.findings}>
            {(finding) => (
              <li
                class={`drug-interactions__pharmacology-item drug-interactions__pharmacology-item--${finding.severity}`}
              >
                <div class="drug-interactions__pharmacology-head">
                  <strong class="drug-interactions__pharmacology-name">
                    <BriefLinkedText text={finding.title} />
                  </strong>
                  <div class="drug-interactions__pharmacology-tags">
                    <For each={finding.tags}>
                      {(tag) => <span class="drug-interactions__pharmacology-tag">{tag}</span>}
                    </For>
                  </div>
                </div>
                <p class="drug-interactions__pharmacology-mech">
                  <BriefLinkedText text={finding.mechanism} />
                </p>
                <p class="drug-interactions__pharmacology-detail">
                  <BriefLinkedText text={finding.detail} />
                </p>
              </li>
            )}
          </For>
        </ul>
      </section>
    </Show>
  );
}

import { HelpSources } from '@/components/HelpSources';
import { BriefLinkedText } from '@/features/medications/codebook/BriefLinkedText';
import '@/styles/drug-interactions.css';

export function DrugInteractionReference(props: {
  readonly rules: typeof interactionRules;
}): JSX.Element {
  const [expanded, setExpanded] = createSignal(false);
  return (
    <Show when={props.rules.length}>
      <details
        class="drug-uni-block drug-interactions__reference"
        onToggle={(event) => setExpanded(event.currentTarget.open)}
      >
        <summary class="drug-interactions__summary">
          Важные взаимодействия · {props.rules.length}
        </summary>
        <Show when={expanded()}>
          <InteractionFindings
            heading="Отдельные сочетания"
            testId="drug-reference-briefs"
            findings={props.rules}
            emergency
          />
          <HelpSources sources={sourcesForInteractions(props.rules)} />
        </Show>
      </details>
    </Show>
  );
}
