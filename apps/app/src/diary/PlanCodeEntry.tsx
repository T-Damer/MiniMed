import { createSignal, Show } from 'solid-js';
import { Button } from '@/components/Button';
import { TextField } from '@/components/TextField';
import type { DiaryOpenResult, DiaryStore } from '@/features/diary/diary-storage';
import { normalizeCode, planCodeError, takePlan } from '@/features/diary/plan-code';

export function PlanCodeEntry(props: {
  store: DiaryStore;
  onOpened: (opened: DiaryOpenResult) => void;
}) {
  const [value, setValue] = createSignal('');
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');
  async function submit() {
    if (busy()) return;
    if (!normalizeCode(value())) {
      setError('Введите 12 латинских букв и цифр с карточки врача.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const invitation = await takePlan(value());
      try {
        props.onOpened(props.store.open(invitation));
      } catch {
        setError('Не удалось сохранить план. Освободите место и попросите новый код.');
      }
    } catch (cause) {
      setError(planCodeError(cause));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      class="diary-card"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <TextField
        label="Код от врача"
        autocomplete="off"
        autocapitalize="characters"
        spellcheck={false}
        placeholder="XXXX XXXX XXXX"
        value={value()}
        disabled={busy()}
        onInput={(e) => {
          setValue(e.currentTarget.value);
          setError('');
        }}
      />
      <Show when={error()}>
        <p class="diary-error" role="alert">
          {error()}
        </p>
      </Show>
      <Button
        class="diary-button"
        type="submit"
        variant="primary"
        disabled={busy() || !value().trim()}
      >
        {busy() ? 'Открываем…' : 'Открыть назначения'}
      </Button>
    </form>
  );
}
