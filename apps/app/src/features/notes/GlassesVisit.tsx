import { createSignal, type JSX, onCleanup, Show } from 'solid-js';
import { toast } from 'solid-sonner';
import { Button } from '@/components/Button';
import { TextArea } from '@/components/TextArea';
import { conversationSession } from '@/features/conversations/conversation-session';
import { listConversationRecordings } from '@/state/conversation-recordings';
import { acceptGlassesDraft, type GlassesDraft, glassesExcerpt } from '@/state/glasses-visit';
import type { PatientVaultSnapshot } from '@/state/patient-domain';
import { isPatientVaultUnlocked, updatePatientVault } from '@/state/patient-vault';
import {
  glassesAvailable,
  patientGlasses,
  pendingGlassesAction,
} from '@/state/patient-vault-native';

export function GlassesVisit(props: {
  readonly patient: string;
  readonly name: string;
  readonly episode: string | undefined;
  readonly snapshot: PatientVaultSnapshot;
  readonly onSaved: (snapshot: PatientVaultSnapshot) => void;
}): JSX.Element {
  const [draft, setDraft] = createSignal<GlassesDraft>();
  const [busy, setBusy] = createSignal(false);
  const [confirm, setConfirm] = createSignal(false);
  let mounted = true;
  onCleanup(() => {
    mounted = false;
  });
  const run = async (
    action: 'enable' | 'close' | 'next' | 'save' | 'request' | 'discard',
  ): Promise<void> => {
    if (busy() || !isPatientVaultUnlocked()) return;
    const patient = props.patient;
    const episode = props.episode;
    const current = () => mounted && isPatientVaultUnlocked() && props.patient === patient;
    setBusy(true);
    try {
      if (action === 'request') {
        if (
          conversationSession.recorder() ||
          conversationSession.starting() ||
          conversationSession.windowOpen()
        ) {
          toast('Сначала завершите открытую беседу.');
          return;
        }
        const request = await pendingGlassesAction(patient);
        if (!current()) return;
        if (!request) return void toast('Нет заданий с очков. Проверьте доступ к карте.');
        if (request === 'record') {
          conversationSession.prepare();
          toast('Получите согласие на запись и выберите пациента перед началом беседы.');
        } else {
          const latest = (await listConversationRecordings())
            .filter((item) => item.status !== 'recording' && item.attachedTo?.patientId === patient)
            .toSorted((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
          if (!current()) return;
          if (!latest) return void toast('В этой карте нет сохранённой беседы.');
          conversationSession.openFinished(latest);
          toast('Проверьте расшифровку и выберите «Заполнить форму».');
        }
        return;
      }
      if (action === 'enable' || action === 'close') {
        await patientGlasses({
          action,
          patient,
          ...(action === 'enable' ? glassesExcerpt(props.snapshot, patient) : {}),
        });
        setConfirm(false);
        toast(action === 'enable' ? 'Очки подключены на 15 минут.' : 'Доступ очков закрыт.');
        return;
      }
      const row = draft();
      if (action === 'save' && row) {
        const next = await updatePatientVault((snapshot) => {
          if (!current() || episode !== props.episode) throw new Error('Изменился осмотр.');
          return acceptGlassesDraft(snapshot, patient, row, episode);
        });
        if (!current()) return;
        props.onSaved(next);
        setDraft(undefined);
        toast('Заметка сохранена в карте.');
      }
      const next = await patientGlasses(
        (action === 'save' || action === 'discard') && row
          ? { action: 'ack', patient, id: row.id }
          : { action: 'next', patient },
      );
      if (!current()) return;
      setDraft(next);
      if (action === 'next' && !next) toast('У пациента нет черновиков с очков.');
    } catch {
      if (current()) toast('Не удалось завершить действие. Проверьте доступ к Капри и хранилищу.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Show when={glassesAvailable()}>
      <div class="patient-workspace__actions">
        <Button type="button" disabled={busy()} onClick={() => setConfirm(!confirm())}>
          Очки
        </Button>
        <Button type="button" disabled={busy()} onClick={() => void run('request')}>
          Задание с очков
        </Button>
        <Show when={!draft()}>
          <Button type="button" disabled={busy()} onClick={() => void run('next')}>
            Черновики с очков
          </Button>
        </Show>
      </div>
      <Show when={confirm()}>
        <p class="patient-workspace__event-text">
          Капри · {props.name}. На 15 минут разрешить диктовку и просмотр последней записи и истории
          препаратов, в том числе при блокировке телефона?
        </p>
        <div class="patient-workspace__actions">
          <Button type="button" disabled={busy()} onClick={() => void run('enable')}>
            Разрешить
          </Button>
          <Button type="button" disabled={busy()} onClick={() => void run('close')}>
            Закрыть доступ
          </Button>
        </div>
      </Show>
      <Show when={draft()}>
        {(row) => (
          <>
            <TextArea
              label={`Черновик · ${props.name} · ${new Date(row().time).toLocaleString('ru-RU')}`}
              rows={4}
              maxLength={2000}
              disabled={busy()}
              value={row().text}
              onInput={(event) => setDraft({ ...row(), text: event.currentTarget.value })}
            />
            <div class="patient-workspace__actions">
              <Button
                type="button"
                variant="primary"
                disabled={busy() || !row().text.trim()}
                onClick={() => void run('save')}
              >
                Сохранить в карту
              </Button>
              <Button type="button" disabled={busy()} onClick={() => void run('discard')}>
                Удалить черновик
              </Button>
              <Button type="button" disabled={busy()} onClick={() => setDraft(undefined)}>
                Отложить
              </Button>
            </div>
          </>
        )}
      </Show>
    </Show>
  );
}
