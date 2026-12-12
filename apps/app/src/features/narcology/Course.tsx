import { createSignal, For, type JSX, Show } from 'solid-js';
import { BriefLinkedText } from '@/features/medications/codebook/BriefLinkedText';
import { type Substance, stageDetails, stages } from '@/features/narcology/clinicalGuide';
import { EliminationChart } from '@/features/narcology/EliminationChart';
import { profileFor } from '@/features/narcology/kinetics';

export function Course(props: { readonly item: Substance }): JSX.Element {
  const [selected, select] = createSignal(0);
  const stage = () => stageDetails(props.item)[selected()] ?? stageDetails(props.item)[0];
  return (
    <>
      <section class="narco__course" aria-label="Клиническое течение">
        <fieldset class="narco__steps" aria-label="Этап помощи">
          <For each={stages}>
            {(name, i) => (
              <button
                class="narco__step"
                classList={{ 'narco__step--selected': selected() === i() }}
                type="button"
                aria-pressed={selected() === i()}
                onClick={() => select(i())}
              >
                <span class="narco__point" aria-hidden="true">
                  {i() + 1}
                </span>
                {name}
              </button>
            )}
          </For>
        </fieldset>
        <div class="narco__body" aria-live="polite">
          <strong class="narco__label">{stage()[0]}</strong>
          <BriefLinkedText text={stage()[1]} />
          <Show when={selected() === 2}>
            <strong class="narco__label">Опасные сочетания</strong>
          </Show>
          <BriefLinkedText text={stage()[2]} />
        </div>
      </section>
      <Show
        when={profileFor(props.item.kinetics)}
        keyed
        fallback={<span class="narco__meta">{props.item.kineticsGap}</span>}
      >
        {(profile) => <EliminationChart profile={profile} />}
      </Show>
    </>
  );
}
