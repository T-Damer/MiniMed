import { createSignal, Show } from 'solid-js';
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
    <>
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
      <Button disabled={busy()} onClick={() => void issue()}>
        {busy() ? 'Получаем код…' : receipt() ? 'Выдать ещё один код' : 'Получить код для семьи'}
      </Button>
      <small>Через интернет · 15 минут. На NFC-карту запишите только адрес входа</small>
      <a class="quick-plan__link" href={PATIENT_CODE_URL} target="_blank" rel="noreferrer">
        {PATIENT_CODE_URL}
      </a>
      <Show when={error()}>
        <p role="alert">{error()}</p>
      </Show>
    </>
  );
}
