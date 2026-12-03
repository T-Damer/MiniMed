import { patientName } from '@/features/conversations/use-patient-snapshot';
import type { ConversationRecording } from '@/state/conversation-recordings';
import type { PatientVaultSnapshot } from '@/state/patient-domain';

export function recordingPatientId(recording: ConversationRecording): string {
  return recording.attachedTo?.patientId ?? recording.patientId ?? '';
}

export function recordingPatientSubtitle(
  recording: ConversationRecording,
  snapshot: PatientVaultSnapshot | null,
): string {
  const id = recordingPatientId(recording);
  return id ? patientName(snapshot, id) || 'Пациент · откройте хранилище' : 'Без пациента';
}
