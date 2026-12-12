import { createSignal, For, type JSX, Show } from 'solid-js';
import { BriefLinkedText } from '@/features/medications/codebook/BriefLinkedText';
import { residual, type Substance, stageDetails, stages } from '@/features/narcology/clinicalGuide';

function curve(repeat: boolean): string {
  const path: string[] = [];
  for (let i = 0; i <= 120; i++) {
    const t = i / 20;
    if (repeat && t === 1) path.push('L74 84');
    path.push(`${i ? 'L' : 'M'}${30 + 44 * t} ${(116 - 64 * residual(t, repeat)).toFixed(2)}`);
  }
  return path.join(' ');
}
const once = curve(false);
const twice = curve(true);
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
      <Show when={props.item.halfLife}>
        {(halfLife) => (
          <section class="narco__body">
            <strong class="narco__label">Выведение · T½ {halfLife()}</strong>
            <svg
              class="narco__chart"
              role="img"
              aria-label="Условная концентрация исходного вещества после пика. После одного периода полувыведения остаётся половина, после пяти около трёх процентов. Пунктир показывает наложение второй экспозиции."
              viewBox="0 0 312 142"
            >
              <path class="narco__grid" d="M30 20H294 M30 52H294 M30 84H294 M30 116H294" />
              <For each={[150, 100, 50, 0]}>
                {(v, i) => (
                  <text class="narco__tick" x="25" y={24 + i() * 32} text-anchor="end">
                    {v}%
                  </text>
                )}
              </For>
              <For each={[0, 1, 2, 3, 4, 5, 6]}>
                {(v) => (
                  <text class="narco__tick" x={30 + v * 44} y="133" text-anchor="middle">
                    {v === 6 ? '6 T½' : v}
                  </text>
                )}
              </For>
              <path class="narco__curve narco__curve--repeat" d={twice} />
              <path class="narco__curve" d={once} />
              <circle class="narco__dot" cx="74" cy="20" r="3.5" />
            </svg>
            <span class="narco__legend">Сплошная — один эпизод. Пунктир — повторный.</span>
            <span class="narco__meta">
              Учебная модель от пика концентрации. За 5 периодов остаётся около 3% исходного
              вещества. Активные метаболиты, всасывание и лечение меняют клиническую картину. По
              кривой нельзя определить время выписки.
            </span>
          </section>
        )}
      </Show>
    </>
  );
}
