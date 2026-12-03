import { describe, expect, it } from 'vitest';
import {
  recordingPatientId,
  recordingPatientSubtitle,
} from '@/features/conversations/recording-patient';
import type { ConversationRecording } from '@/state/conversation-recordings';
import { createPatientProfile, emptyPatientVaultSnapshot } from '@/state/patient-domain';

const recording: ConversationRecording = {
  id: 'rec',
  startedAt: '2026-12-03T09:00:00Z',
  updatedAt: '2026-12-03T09:10:00Z',
  status: 'stopped',
  mimeType: 'audio/webm',
  durationMs: 600_000,
  chunkCount: 1,
  bytes: 1024,
};

describe('recording patient label', () => {
  it('distinguishes an unassigned recording from an assigned recording in a locked vault', () => {
    expect(recordingPatientSubtitle(recording, null)).toBe('Без пациента');
    expect(recordingPatientSubtitle({ ...recording, patientId: 'p1' }, null)).toContain('Пациент');
  });

  it('shows the attached patient name rather than a stale pre-recording choice', () => {
    const { profile } = createPatientProfile({ displayName: 'Анна С.' });
    const snapshot = { ...emptyPatientVaultSnapshot(), profiles: [profile] };
    const attached = {
      ...recording,
      patientId: 'old',
      attachedTo: { patientId: profile.id, eventId: 'event' },
    };
    expect(recordingPatientId(attached)).toBe(profile.id);
    expect(recordingPatientSubtitle(attached, snapshot)).toBe(profile.displayName);
  });
});
