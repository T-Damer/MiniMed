import type { PassiveDailySummary } from '@localmed/contracts';
import { describe, expect, it } from 'vitest';

import type { DoctorPatient } from '@/features/diary/connected/doctor-workspace';
import {
  lastPatientEntry,
  orderPatients,
  patientPassiveShiftCount,
  patientPassiveSourceTag,
} from '@/features/diary/dashboard/patient-order';
import { generateDemoPassiveTelemetry } from '@/features/diary/telemetry/demo-telemetry';

function patient(
  label: string,
  options: {
    alerts?: number;
    issuedAt?: string;
    entries?: [string, string][];
    passiveDaily?: readonly PassiveDailySummary[];
  } = {},
): DoctorPatient {
  const entries = (options.entries ?? []).map(([id, at]) => ({ id, at, values: {} }));
  const passiveDaily = options.passiveDaily
    ? Object.fromEntries(options.passiveDaily.map((item) => [String(item.dayStartMs), item]))
    : undefined;
  return {
    summary: { id: label, openAlerts: options.alerts ?? 0, createdAt: '2026-10-01T00:00:00Z' },
    replica: {
      profile: { label },
      invitation: options.issuedAt ? { issuedAt: options.issuedAt } : undefined,
      entries: new Map(entries.map((entry) => [entry.id, entry])),
      entryAuthors: new Map(
        entries.map((entry) => [entry.id, entry.id.startsWith('d') ? 'd:1' : 'p:1']),
      ),
      ...(passiveDaily ? { passiveDaily } : {}),
    },
    refused: 0,
  } as unknown as DoctorPatient;
}

describe('patient list order', () => {
  const a = patient('Анна', {
    issuedAt: '2026-10-20T00:00:00Z',
    entries: [['p1', '2026-10-25T00:00:00Z']],
  });
  const b = patient('Борис', {
    issuedAt: '2026-10-26T00:00:00Z',
    entries: [
      ['p2', '2026-10-21T00:00:00Z'],
      ['d3', '2026-10-27T00:00:00Z'],
    ],
  });
  const c = patient('Вера', { alerts: 1 });

  it('keeps urgent patients on top in every order', () => {
    expect(orderPatients([a, b, c], 'name').map((one) => one.summary.id)).toEqual([
      'Вера',
      'Анна',
      'Борис',
    ]);
  });

  it('orders by the patient’s own latest entry, ignoring doctor corrections', () => {
    expect(lastPatientEntry(b)).toBe('2026-10-21T00:00:00Z');
    expect(orderPatients([b, a], 'patient').map((one) => one.summary.id)).toEqual([
      'Анна',
      'Борис',
    ]);
  });

  it('orders by the doctor’s latest plan change', () => {
    expect(orderPatients([a, b], 'doctor').map((one) => one.summary.id)).toEqual(['Борис', 'Анна']);
  });

  it('orders sustained passive regime shifts first in shift mode while keeping urgent alerts on top', () => {
    const now = new Date(2026, 10, 29, 14, 0);
    const stable = patient('Панда', {
      passiveDaily: generateDemoPassiveTelemetry({ pattern: 'stable', now, days: 30, seed: 7 }),
    });
    const shifted = patient('Сова', {
      passiveDaily: generateDemoPassiveTelemetry({
        pattern: 'sleep_shift',
        now,
        days: 35,
        seed: 19,
      }),
    });
    const phoneOnly = patient('Лиса', {
      passiveDaily: generateDemoPassiveTelemetry({
        pattern: 'phone_only_gap',
        now,
        days: 30,
        seed: 31,
      }),
    });
    expect(patientPassiveShiftCount(stable, now.getTime())).toBe(0);
    expect(patientPassiveShiftCount(shifted, now.getTime())).toBeGreaterThanOrEqual(1);
    expect(patientPassiveSourceTag(stable)).toBe('браслет');
    expect(patientPassiveSourceTag(phoneOnly)).toBe('только телефон');
    expect(
      orderPatients([stable, shifted, c], 'shift', now.getTime()).map((one) => one.summary.id),
    ).toEqual(['Вера', 'Сова', 'Панда']);
  });
});
