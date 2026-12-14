import { createSignal, For, type JSX, Show } from 'solid-js';
import { AppGlyph } from '@/components/AppGlyph';
import { Button } from '@/components/Button';
import { HelpSources } from '@/components/HelpSources';
import { OverlayDialog } from '@/components/OverlayDialog';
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

import { BriefLinkedText } from '@/features/medications/codebook/BriefLinkedText';
import '@/styles/drug-interactions.css';

export function DrugInteractionReference(props: {
  readonly rules: typeof interactionRules;
  readonly heading: string;
}): JSX.Element {
  return (
    <div class="drug-uni-modal" data-testid="drug-uni-modal-combinations">
      <InteractionFindings
        heading={props.heading}
        testId="drug-reference-briefs"
        findings={props.rules}
        emergency
      />
      <HelpSources sources={sourcesForInteractions(props.rules)} />
    </div>
  );
}

export function DrugInteractionReferenceButton(props: {
  readonly rules: typeof interactionRules;
}): JSX.Element {
  const [open, setOpen] = createSignal(false);
  return (
    <Show when={props.rules.length}>
      <Button
        type="button"
        class="drug-interactions__combinations"
        icon={<AppGlyph name="flask" />}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        Комбинации · {props.rules.length}
      </Button>
      <OverlayDialog open={open()} title="Комбинации" onClose={() => setOpen(false)}>
        <DrugInteractionReference rules={props.rules} heading="Противосудорожные и антипсихотики" />
      </OverlayDialog>
    </Show>
  );
}
