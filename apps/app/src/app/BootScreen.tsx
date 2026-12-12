import { createSignal, type JSX } from 'solid-js';

// Only the standby tab has no app shell. The active tab handles core setup inline.
export function BootScreen(props: { readonly onUseHere: () => void }): JSX.Element {
  const [takingOver, setTakingOver] = createSignal(false);
  return (
    <section class="boot-screen boot-screen--shell-booting archive-boot">
      <div class="boot-card paper-sheet">
        <p class="archive-kicker">Локальная медицинская база</p>
        <h1 class="boot-card__title">MiniMed открыт в другой вкладке</h1>
        <p class="boot-card__description">
          Локальную базу одновременно может открыть только одна вкладка. Закройте другую вкладку или
          окно MiniMed — или перенесите работу сюда.
        </p>
        <button
          type="button"
          class="boot-card__action"
          disabled={takingOver()}
          onClick={() => {
            setTakingOver(true);
            props.onUseHere();
          }}
        >
          {takingOver() ? 'Переключаем…' : 'Использовать здесь'}
        </button>
      </div>
    </section>
  );
}
