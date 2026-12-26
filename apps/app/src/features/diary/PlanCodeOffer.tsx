import { createSignal, Show } from 'solid-js';
import { AppGlyph } from '@/components/AppGlyph';
import { Button } from '@/components/Button';
import { PATIENT_CODE_URL } from '@/features/diary/diary-links';
import { depositPlan, planCodeError } from '@/features/diary/plan-code';

export function PlanCodeOffer(props: { link: string }) {
  const [receipt, setReceipt] = createSignal<Awaited<ReturnType<typeof depositPlan>>>();
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');
  async function issue() {
    if (busy()) return;
    setBusy(true);
    setError('');
    try {
      setReceipt(await depositPlan(props.link));
    } catch (cause) {
      setError(
        cause instanceof RangeError
          ? 'Большой план можно передать по ссылке.'
          : planCodeError(cause),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <details class="quick-plan__alternative">
      <summary class="quick-plan__summary">
        <AppGlyph name="device-mobile" class="quick-plan__glyph" />
        Передать одноразовый код
        <AppGlyph name="caret-down" class="quick-plan__glyph quick-plan__chevron" />
      </summary>
      <div class="quick-plan__instructions">
        <p class="quick-plan__hint">
          Если ссылку неудобно отправить, продиктуйте код. Пациент вводит его на странице входа.
          Нужен интернет.
        </p>
        <Show when={receipt()}>
          {(r) => (
            <>
              <strong class="quick-plan__code">{r().code}</strong>
              <span>
                До{' '}
                {new Date(r().expiresAt).toLocaleTimeString('ru-RU', {
                  hour: '2-digit',
                  minute: '2-digit',
                })}{' '}
                · одно открытие
              </span>
            </>
          )}
        </Show>
        <Button icon={<AppGlyph name="clock" />} pending={busy()} onClick={() => void issue()}>
          {receipt() ? 'Выдать ещё один код' : 'Создать код на 15 минут'}
        </Button>

        <a class="quick-plan__link" href={PATIENT_CODE_URL} target="_blank" rel="noreferrer">
          <AppGlyph name="arrow-square-out" class="quick-plan__glyph" /> Страница ввода кода
        </a>
        <p class="quick-plan__hint">
          На NFC-карту запишите только адрес этой страницы, без кода и данных пациента.
        </p>
        <span class="quick-plan__address">{PATIENT_CODE_URL}</span>
        <Show when={error()}>
          <p role="alert">{error()}</p>
        </Show>
      </div>
    </details>
  );
}
