import { For } from 'solid-js';
import { ClinicalTermText } from '@/features/medications/pharmacology/ClinicalTermText';
import {
  type ReceptorReferenceInfo,
  targetDirections,
} from '@/features/medications/pharmacology/receptor-encyclopedia';

export function ReceptorReference(props: {
  readonly info: ReceptorReferenceInfo;
  readonly action?: string | undefined;
}) {
  return (
    <>
      <div class="drug-receptor-ref__head">
        <strong class="drug-receptor-ref__name">{props.info.fullName}</strong>
        <span class="drug-receptor-ref__mech">
          <ClinicalTermText text={props.info.mechanism} />
        </span>
      </div>
      <ul class="drug-receptor-ref__zones">
        <For each={props.info.zones}>
          {(entry) => (
            <li class="drug-receptor-ref__zone">
              <span class="drug-receptor-ref__zone-name">{entry.zone}: </span>
              <span class="drug-receptor-ref__zone-role">
                <ClinicalTermText text={entry.role} />
              </span>
            </li>
          )}
        </For>
      </ul>

      <For each={targetDirections(props.info, props.action)}>
        {(row) => (
          <p class="drug-receptor-ref__effect">
            <span class="drug-receptor-ref__label">{row.label} · </span>
            <ClinicalTermText text={row.text} />
          </p>
        )}
      </For>
    </>
  );
}
