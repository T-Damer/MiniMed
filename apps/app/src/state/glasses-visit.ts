import { appendEvent, type PatientVaultSnapshot } from '@/state/patient-domain';

export interface GlassesDraft {
  readonly id: string;
  readonly time: number;
  readonly text: string;
}

export function glassesExcerpt(snapshot: PatientVaultSnapshot, patientId: string) {
  const events = snapshot.events
    .filter((event) => event.patientId === patientId && !event.supersededBy)
    .toSorted((left, right) => right.occurredAt.localeCompare(left.occurredAt));
  const visit = [
    ...snapshot.episodes
      .filter((item) => item.patientId === patientId && item.text?.trim())
      .map((item) => ({ at: item.updatedAt, text: item.text })),
    ...events
      .filter((item) => item.kind === 'note' && item.text?.trim())
      .map((item) => ({ at: item.occurredAt, text: item.text })),
  ].toSorted((a, b) => b.at.localeCompare(a.at))[0];
  const labels = {
    start: 'начало',
    stop: 'отмена',
    take: 'приём',
    'dose-change': 'изменение дозы',
  };
  const medications = events
    .filter((event) => event.kind === 'medication')
    .slice(0, 6)
    .map((event) =>
      [
        event.occurredAt.slice(0, 10),
        event.medicationKind && labels[event.medicationKind],
        event.title,
      ]
        .filter(Boolean)
        .join(' · '),
    )
    .join('\n');
  return {
    visit: visit ? [visit.at.slice(0, 10), visit.text].join('\n').slice(0, 2000) : '',
    medications: medications.slice(0, 1400),
  };
}

export function acceptGlassesDraft(
  snapshot: PatientVaultSnapshot,
  patient: string,
  draft: GlassesDraft,
  episodeId?: string,
): PatientVaultSnapshot {
  const id = `glasses-${draft.id}`;
  const text = draft.text.trim();
  if (
    !/^[a-f0-9-]{36}$/u.test(draft.id) ||
    !text ||
    text.length > 2000 ||
    !Number.isSafeInteger(draft.time)
  ) {
    throw new Error('Проверьте текст записи.');
  }
  const existing = snapshot.events.find((event) => event.id === id);
  if (existing) {
    if (existing.patientId !== patient || existing.text !== text || existing.kind !== 'note') {
      throw new Error('Этот черновик уже сохранён с другими данными.');
    }
    return snapshot;
  }
  return appendEvent(snapshot, {
    id,
    patientId: patient,
    ...(episodeId ? { episodeId } : {}),
    kind: 'note',
    title: 'Заметка с очков',
    text,
    occurredAt: new Date(draft.time).toISOString(),
    observations: [],
    immutable: false,
  });
}
