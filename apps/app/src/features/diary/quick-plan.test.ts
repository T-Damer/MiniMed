import { expect, it, vi } from 'vitest';
import { addDays, dayKey, dayPlan } from '@/features/diary/diary-care';
import { diaryInvitationLink, readInvitationFragment } from '@/features/diary/diary-codec';
import { pediatricPlans } from '@/features/diary/pediatric-plans';
import { depositPlan, takePlan } from '@/features/diary/plan-code';
import { doseForPlan, issueQuickPlan, planPresets } from '@/features/diary/quick-plan';

const drug = { name: 'Учебный препарат', dose: 'Тестовая доза', times: '08:00, 20:00', days: '2' };
const plan = { title: 'Тест', note: 'Вопросы к приёму', drugs: [drug] };
it('issues a distinct standalone diary with scheduled doses and no account identifiers', async () => {
  const invitation = issueQuickPlan(plan);
  const url = new URL(await diaryInvitationLink(invitation, 'https://example.org/diary/'));
  expect(url.search).toBe('');
  expect(await readInvitationFragment(url.hash)).toEqual(invitation);
  expect(invitation.id).not.toBe(issueQuickPlan(plan).id);
  expect(invitation.consent).toBeUndefined();
  expect(invitation.plan?.[0]?.course?.[0]?.to).toBe(addDays(dayKey(new Date()), 1));
  expect(dayPlan(invitation, [], dayKey(new Date()), new Date()).doses).toHaveLength(2);
  expect(issueQuickPlan(planPresets[0]).checkpoints?.length).toBe(1);
});
it('rejects invalid schedules instead of turning them into as-needed doses', () => {
  for (const times of ['', '24:00', '09:00,09:00'])
    expect(() => issueQuickPlan({ ...plan, drugs: [{ ...drug, times }] })).toThrow();
});
it('uses both patient facts and never treats the age in months as years', () => {
  expect(doseForPlan('Амоксициллин', '18', '10,5')).toMatchObject({ weightKg: 10.5, ageDays: 548 });
  expect(doseForPlan('Амоксициллин', '18', '')).toBeNull();
});

it('hands off a plan without giving the server the code, URL or plaintext', async () => {
  const invitation = issueQuickPlan(plan);
  const url = await diaryInvitationLink(invitation, 'https://example.org/diary/');
  const envelopes = new Map<string, string>();
  const requests: string[] = [];
  vi.stubGlobal('window', { location: { hostname: 'localhost' } });
  vi.stubGlobal('fetch', async (path: string, options: RequestInit) => {
    const body = String(options.body);
    requests.push(body);
    const { lookup, sealed } = JSON.parse(body);
    if (path.endsWith('/deposit')) {
      envelopes.set(lookup, sealed);
      return Response.json({ expiresAt: new Date(Date.now() + 900000).toISOString() });
    }
    const value = envelopes.get(lookup);
    envelopes.delete(lookup);
    return value
      ? Response.json({ sealed: value })
      : Response.json({ error: 'spent' }, { status: 404 });
  });
  try {
    const { code } = await depositPlan(url);
    expect(code).toMatch(/^[A-Z2-9]{4} [A-Z2-9]{4} [A-Z2-9]{4}$/u);
    await expect(takePlan('123')).rejects.toThrow();
    expect(requests).toHaveLength(1);
    expect(await takePlan(code.toLowerCase().replaceAll(' ', '-'))).toEqual(invitation);
    await expect(takePlan(code)).rejects.toMatchObject({ status: 404 });
    for (const request of requests) {
      for (const fragment of [
        new URL(url).hash,
        plan.note,
        code.replaceAll(' ', ''),
        invitation.id,
      ])
        expect(request).not.toContain(fragment);
    }
  } finally {
    vi.unstubAllGlobals();
  }
});
it.each(pediatricPlans)(
  'keeps the full family note without scheduling optional drugs for $title',
  async (plan) => {
    const invitation = issueQuickPlan(plan);
    const url = new URL(await diaryInvitationLink(invitation, 'https://example.org/diary/'));
    const received = await readInvitationFragment(url.hash);
    expect(received?.note).toBe(plan.note);
    expect(dayPlan(invitation, [], dayKey(new Date()), new Date()).doses).toHaveLength(0);
  },
);
