import type { PassiveDailySummary } from '@localmed/contracts';
import { createSignal, type JSX, Show } from 'solid-js';
import { Button } from '@/components/Button';
import { shortcutSummary } from '@/features/diary/telemetry/apple-shortcut';

export function AppleHealthShortcut(props: {
  readonly enabled: boolean;
  readonly summaries: readonly PassiveDailySummary[];
  readonly save: (file: File) => Promise<string>;
}): JSX.Element {
  const [preview, setPreview] = createSignal<PassiveDailySummary>();
  const [message, setMessage] = createSignal('');
  const [running, setRunning] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const receive = (text: string) => {
    setMessage('');
    setPreview(undefined);
    try {
      setPreview(shortcutSummary(text, props.summaries));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Не удалось прочитать сводку.');
    }
  };
  const paste = async () => {
    try {
      receive(await navigator.clipboard.readText());
    } catch {
      setRunning(true);
      setMessage('Удерживайте поле ниже и выберите «Вставить».');
    }
  };
  const save = async () => {
    const day = preview();
    if (!day || busy()) return;
    setBusy(true);
    try {
      await props.save(
        new File([JSON.stringify([day])], 'signum.json', { type: 'application/json' }),
      );
      setPreview(undefined);
      setRunning(false);
      setMessage('Сводка сохранена. Замените данные в буфере обмена.');
    } catch {
      setMessage('Не удалось сохранить сводку. Повторите попытку.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section class="passive-telemetry__consent-card" aria-label="Здоровье Apple">
      <strong class="passive-telemetry__toggle-label">Из приложения «Здоровье»</strong>
      <Show
        when={preview()}
        fallback={
          <>
            <p class="passive-telemetry__status">
              Один раз откройте скачанный файл в «Командах» и добавьте Signum Health. При первом
              запуске выберите доступные показатели.
            </p>
            <a
              class="signum-shortcut__link"
              href="Signum%20Health.shortcut"
              download="Signum Health.shortcut"
            >
              Установить команду
            </a>
            <a
              class="signum-shortcut__link signum-shortcut__link--primary"
              href="shortcuts://run-shortcut?name=Signum%20Health"
              onClick={() => {
                setRunning(true);
                setMessage('');
              }}
            >
              Собрать данные
            </a>
            <p class="passive-telemetry__status">
              Команда скопирует записи за сутки в буфер обмена. Вернитесь сюда и вставьте их для
              проверки.
            </p>
            <Button onClick={() => void paste()}>Вставить</Button>
            <Show when={running()}>
              <input
                class="signum-shortcut__paste"
                placeholder="Вставить вручную"
                aria-label="Вставить вручную"
                onPaste={(e) => {
                  e.preventDefault();
                  receive(e.clipboardData?.getData('text/plain') ?? '');
                }}
                onBeforeInput={(e) => e.preventDefault()}
              />
            </Show>
            <details class="passive-telemetry__status">
              <summary class="signum-shortcut__example">Пример сводки</summary>Сон 7 ч 10 мин · 6
              834 шага · пульс в покое 62 уд/мин. Пример не сохраняется.
            </details>
          </>
        }
      >
        {(day) => (
          <>
            <strong>Сегодня · {day().deviceLabel}</strong>
            <Show when={day().sleep}>
              {(s) => (
                <span>
                  Сон · {Math.floor(s().durationMin / 60)} ч {s().durationMin % 60} мин
                </span>
              )}
            </Show>
            <Show when={day().activity}>{(a) => <span>Шаги · {a().steps}</span>}</Show>
            <Show when={day().cardio?.restingHr}>
              {(hr) => <span>Пульс в покое · {hr()} уд/мин</span>}
            </Show>
            <p class="passive-telemetry__status">
              {props.enabled ? 'Сводка будет передана врачу.' : 'Передача врачу выключена.'}
            </p>
            <Button variant="primary" disabled={busy()} onClick={() => void save()}>
              Сохранить в дневник
            </Button>
            <Button disabled={busy()} onClick={() => setPreview(undefined)}>
              Отмена
            </Button>
          </>
        )}
      </Show>
      <p class="passive-telemetry__status" role="status">
        {message()}
      </p>
    </section>
  );
}
