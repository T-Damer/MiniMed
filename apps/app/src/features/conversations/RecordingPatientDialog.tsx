import { createSignal, type JSX, Show } from 'solid-js';
import { Button } from '@/components/Button';
import { OverlayDialog } from '@/components/OverlayDialog';
import { PatientPickerRow } from '@/components/PatientPickerRow';
import { attachConversation } from '@/features/conversations/conversation-session';
import { recordingPatientId } from '@/features/conversations/recording-patient';
import { usePatientSnapshot } from '@/features/conversations/use-patient-snapshot';
import type { ConversationRecording } from '@/state/conversation-recordings';

export function RecordingPatientDialog(props: {
  readonly recording: ConversationRecording;
  readonly onClose: () => void;
}): JSX.Element {
  const patients = usePatientSnapshot();
  const [id, setId] = createSignal(recordingPatientId(props.recording));
  const [saving, setSaving] = createSignal(false);
  const [error, setError] = createSignal('');
  const save = async () => {
    setSaving(true);
    try {
      await attachConversation(props.recording, id(), undefined);
      props.onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось добавить запись.');
    } finally {
      setSaving(false);
    }
  };
  return (
    <OverlayDialog open title="Пациент записи" onClose={props.onClose}>
      <PatientPickerRow
        profiles={patients.snapshot()?.profiles ?? []}
        patientId={id()}
        unlocked={patients.snapshot() !== null}
        allowNone={false}
        onPatientChange={setId}
        onSnapshotChange={patients.setSnapshot}
      />
      <Show when={error()}>
        <p class="recording-sheet__error" role="alert">
          {error()}
        </p>
      </Show>
      <Button
        variant="primary"
        disabled={
          !id() ||
          saving() ||
          !patients.snapshot() ||
          props.recording.attachedTo?.patientId === id()
        }
        onClick={() => void save()}
      >
        {saving()
          ? 'Сохраняем…'
          : props.recording.attachedTo
            ? 'Перенести запись'
            : 'Добавить в карту'}
      </Button>
    </OverlayDialog>
  );
}
