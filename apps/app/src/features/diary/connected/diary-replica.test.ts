import { describe, expect, it } from 'vitest';

import {
  applyRevisions,
  EMPTY_REPLICA,
  isDiaryBirthDate,
  replicaResults,
} from '@/features/diary/connected/diary-replica';
import { DIARY_FORMAT_VERSION, diaryTemplate } from '@/features/diary/diary-model';

const template = diaryTemplate('care');
const invitation = {
  v: DIARY_FORMAT_VERSION,
  id: 'patient0000000000001',
  template: 'care',
  title: template?.title,
  issuedAt: '2026-10-20T08:00:00.000Z',
  fields: template?.fields,
  plan: [{ id: 'p1', name: 'Сертралин', times: [{ time: '08:00' }] }],
  planTitle: 'Лекарства',
};
const entry = (wellbeing: number) => ({
  id: 'entry000001',
  at: '2026-10-21T09:00:00.000Z',
  values: { wellbeing },
});

describe('patient birth date', () => {
  it('takes a real past day and nothing else', () => {
    const today = new Date(2026, 9, 28);
    expect(isDiaryBirthDate('1985-03-12', today)).toBe(true);
    expect(isDiaryBirthDate('2026-10-28', today)).toBe(true);
    expect(isDiaryBirthDate('2026-10-29', today)).toBe(false);
    expect(isDiaryBirthDate('1985-02-30', today)).toBe(false);
    expect(isDiaryBirthDate('1899-12-31', today)).toBe(false);
    expect(isDiaryBirthDate('12.03.1985', today)).toBe(false);
  });

  it('is kept in the profile only when valid', () => {
    const profile = (birthDate: unknown) =>
      applyRevisions(EMPTY_REPLICA, [
        {
          id: 'profile',
          rev: 1,
          author: 'd:doctor0000001',
          at: 't',
          payload: { kind: 'profile', label: 'Лиса', birthDate },
        },
      ]).profile;
    expect(profile('1985-03-12')).toEqual({ label: 'Лиса', birthDate: '1985-03-12' });
    expect(profile('not a date')).toEqual({ label: 'Лиса' });
  });
});

describe('connected diary replica', () => {
  it('keeps valid clinician-authored profile measurements', () => {
    const revision = (payload: object) => ({
      id: 'profile',
      rev: 1,
      author: 'd:doctor0000001',
      at: 't',
      payload: { kind: 'profile', label: 'Пациент', ...payload },
    });
    expect(
      applyRevisions(EMPTY_REPLICA, [
        revision({ biologicalSex: 'female', heightCm: 165, weightKg: 63.5 }),
      ]).profile,
    ).toEqual({ label: 'Пациент', biologicalSex: 'female', heightCm: 165, weightKg: 63.5 });
    expect(
      applyRevisions(EMPTY_REPLICA, [
        revision({ biologicalSex: 'bad', heightCm: '165', weightKg: -2 }),
      ]).profile,
    ).toEqual({ label: 'Пациент' });
  });

  it('builds the diary from the latest revision of each record', () => {
    const replica = applyRevisions(EMPTY_REPLICA, [
      {
        id: 'e-entry000001',
        rev: 1,
        author: 'p:device0000001',
        at: 't',
        payload: { kind: 'entry', entry: entry(4) },
      },
      {
        id: 'plan',
        rev: 1,
        author: 'd:doctor0000001',
        at: 't',
        payload: { kind: 'plan', invitation },
      },
      {
        id: 'profile',
        rev: 1,
        author: 'd:doctor0000001',
        at: 't',
        payload: { kind: 'profile', label: 'Лиса', emoji: '🦊' },
      },
      {
        id: 'e-entry000001',
        rev: 2,
        author: 'd:doctor0000001',
        at: 't',
        payload: { kind: 'entry', entry: { ...entry(5), corrected: true } },
      },
      {
        id: 'consent',
        rev: 1,
        author: 'p:device0000001',
        at: 't',
        payload: { kind: 'consent', at: '2026-10-20', version: 'x' },
      },
    ]);
    expect(replica.profile).toEqual({ label: 'Лиса', emoji: '🦊' });
    expect(replica.entries.get('entry000001')?.values['wellbeing']).toBe(5);
    expect(replica.entries.get('entry000001')?.corrected).toBe(true);
    expect(replica.entryAuthors.get('entry000001')).toBe('d:doctor0000001');
    expect(replica.consentAt).toBe('2026-10-20');
    expect(replicaResults(replica)?.entries).toHaveLength(1);

    // An older revision arriving late changes nothing; a deletion removes the entry.
    const stale = applyRevisions(replica, [
      {
        id: 'e-entry000001',
        rev: 1,
        author: 'p:device0000001',
        at: 't',
        payload: { kind: 'entry', entry: entry(1) },
      },
    ]);
    expect(stale.entries.get('entry000001')?.values['wellbeing']).toBe(5);
    const deleted = applyRevisions(replica, [
      {
        id: 'e-entry000001',
        rev: 3,
        author: 'p:device0000001',
        at: 't',
        payload: { kind: 'deleted' },
      },
    ]);
    expect(deleted.entries.size).toBe(0);
  });

  it('keeps every plan version with its author and time, oldest first', () => {
    const plan = (rev: number, author: string, dose: string) => ({
      id: 'plan',
      rev,
      author,
      at: `2026-10-2${rev}T10:00:00.000Z`,
      payload: {
        kind: 'plan',
        invitation: { ...invitation, plan: [{ ...invitation.plan[0], dose }] },
      },
    });
    const first = applyRevisions(EMPTY_REPLICA, [plan(1, 'd:doctor0000001', '50 мг')]);
    const replica = applyRevisions(first, [
      plan(1, 'd:doctor0000001', '50 мг'),
      plan(2, 'd:doctor0000002', '100 мг'),
    ]);
    expect(
      replica.planHistory.map((version) => [
        version.rev,
        version.author,
        version.invitation.plan?.[0]?.dose,
      ]),
    ).toEqual([
      [1, 'd:doctor0000001', '50 мг'],
      [2, 'd:doctor0000002', '100 мг'],
    ]);
    expect(replica.invitation?.plan?.[0]?.dose).toBe('100 мг');
  });

  it('refuses a plan written by a patient device and unreadable entries', () => {
    const replica = applyRevisions(EMPTY_REPLICA, [
      {
        id: 'plan',
        rev: 1,
        author: 'p:device0000001',
        at: 't',
        payload: { kind: 'plan', invitation },
      },
      {
        id: 'e-entry000001',
        rev: 1,
        author: 'p:device0000001',
        at: 't',
        payload: { kind: 'entry', entry: entry(4) },
      },
    ]);
    expect(replica.invitation).toBeUndefined();
    expect(replica.rejected).toBe(2);
  });

  it('does not let a refused revision hide the doctors’ later plans (SEC-AUDIT1)', () => {
    const poisoned = applyRevisions(EMPTY_REPLICA, [
      {
        id: 'plan',
        rev: 1_000_000,
        author: 'p:device0000001',
        at: 't',
        payload: { kind: 'plan', invitation },
      },
    ]);
    expect(poisoned.rejected).toBe(1);
    const fixed = applyRevisions(poisoned, [
      {
        id: 'plan',
        rev: 2,
        author: 'd:doctor000001',
        at: 't',
        payload: { kind: 'plan', invitation },
      },
    ]);
    expect(fixed.invitation).toBeDefined();
  });

  it('applies patient-authored passive daily summaries idempotently and rejects doctor/mismatched records', () => {
    const dayStartMs = Date.UTC(2026, 9, 21, 0, 0, 0) - 180 * 60_000;
    const otherDayStartMs = dayStartMs + 86_400_000;
    const summaryV1 = {
      kind: 'passive_daily' as const,
      dayStartMs,
      tzOffsetMin: 180,
      source: 'health_connect' as const,
      wearableConnected: true,
      deviceLabel: 'Xiaomi Smart Band 9',
      completeness: 0.75,
      sleep: {
        onsetMs: dayStartMs - 30 * 60_000,
        wakeMs: dayStartMs + 430 * 60_000,
        durationMin: 440,
      },
      activity: { steps: 5100 },
      capturedAtMs: dayStartMs + 8 * 3_600_000,
    };
    const summaryV2 = {
      ...summaryV1,
      completeness: 0.95,
      activity: { steps: 7420, nightSteps: 30 },
      cardio: { restingHr: 62, sleepMeanHr: 58 },
      capturedAtMs: dayStartMs + 23 * 3_600_000 + 50 * 60_000,
    };
    const replica = applyRevisions(EMPTY_REPLICA, [
      {
        id: 'plan',
        rev: 1,
        author: 'd:doctor0000001',
        at: 't',
        payload: { kind: 'plan', invitation },
      },
      {
        id: `pd-${dayStartMs}`,
        rev: 1,
        author: 'd:doctor0000001',
        at: 't',
        payload: { kind: 'passive_daily', summary: summaryV1 },
      },
      {
        id: `pd-${otherDayStartMs}`,
        rev: 1,
        author: 'p:device0000001',
        at: 't',
        payload: { kind: 'passive_daily', summary: summaryV1 },
      },
      {
        id: `pd-${dayStartMs}`,
        rev: 1,
        author: 'p:device0000001',
        at: 't',
        payload: { kind: 'passive_daily', summary: summaryV1 },
      },
      {
        id: `pd-${dayStartMs}`,
        rev: 2,
        author: 'p:device0000001',
        at: 't',
        payload: { kind: 'passive_daily', summary: summaryV2 },
      },
    ]);
    // Doctor-authored and dayStartMs-mismatched records were rejected; rev 2 superseded rev 1 cleanly.
    expect(replica.rejected).toBe(2);
    expect(replica.passiveDaily?.[String(dayStartMs)]?.activity?.steps).toBe(7420);
    expect(replica.passiveDaily?.[String(dayStartMs)]?.cardio?.sleepMeanHr).toBe(58);
    expect(replicaResults(replica)?.passiveDaily).toEqual([summaryV2]);
  });
});
