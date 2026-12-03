import { describe, expect, it } from 'vitest';
import { CARE_DOSE_FIELD } from '@/features/diary/diary-care';
import type { DiaryEntry, DiaryInvitation } from '@/features/diary/diary-model';
import {
  buildPrivateSignumWidgetSnapshot,
  pushPrivateSignumWidgetSnapshot,
} from './signum-widget-bridge';

describe('signum-widget-bridge privacy invariants', () => {
  const invitation: DiaryInvitation = {
    v: 2,
    id: 'widget-test',
    template: 'custom',
    title: 'Дневник',
    issuedAt: '2026-11-20T08:00:00+03:00',
    fields: [],
    plan: [
      {
        id: 'm1',
        name: 'Кветиапин',
        dose: '50 мг',
        times: [{ time: '09:00' }, { time: '21:00' }],
      },
    ],
  };

  it('produces progress counts and next check-in time without leaking drug names', async () => {
    const now = new Date('2026-12-01T10:30:00+03:00');
    const entries: DiaryEntry[] = [
      {
        id: 'e1',
        at: '2026-12-01T09:10:00+03:00',
        values: { [CARE_DOSE_FIELD]: { item: 'm1', slot: '09:00', done: true, dose: '50 мг' } },
      },
    ];
    const snap = buildPrivateSignumWidgetSnapshot(invitation, entries, now);
    expect(snap.privacyHidden).toBe(true);
    expect(snap.completedCount).toBe(1);
    expect(snap.totalCount).toBe(2);
    expect(snap.nextCheckInTime).toBe('21:00');
    expect(snap.observationEndsAtMs).toBeGreaterThan(now.getTime());

    // Serialized payload must NEVER contain the drug name or dosage.
    const raw = JSON.stringify(snap);
    expect(raw).not.toContain('Кветиапин');
    expect(raw).not.toContain('50 мг');

    // Web fallback gracefully returns false without throwing.
    expect(await pushPrivateSignumWidgetSnapshot(snap)).toBe(false);
  });
});
