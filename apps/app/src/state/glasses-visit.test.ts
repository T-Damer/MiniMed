import { describe, expect, it } from 'vitest';
import { acceptGlassesDraft, glassesExcerpt } from '@/state/glasses-visit';
import {
  createPatientProfile,
  emptyPatientVaultSnapshot,
  normalizePatientVaultSnapshot,
  type PatientVaultSnapshot,
} from '@/state/patient-domain';

describe('patient-bound glasses notes', () => {
  const a = createPatientProfile({ displayName: 'A' }).profile;
  const b = createPatientProfile({ displayName: 'B' }).profile;
  const base: PatientVaultSnapshot = { ...emptyPatientVaultSnapshot(), profiles: [a, b] };
  const draft = {
    id: 'a12540c7-5514-4f1f-9899-d1cd87f7122c',
    time: 1798000000000,
    text: 'Диктовка, без правки.',
  };
  it('saves a note once and does not change the patient on retry', () => {
    const result = normalizePatientVaultSnapshot(acceptGlassesDraft(base, a.id, draft));
    expect(result.events).toHaveLength(1);
    expect(result.events[0]?.text).toBe(draft.text);
    expect(acceptGlassesDraft(result, a.id, draft)).toBe(result);
    expect(() => acceptGlassesDraft(result, b.id, draft)).toThrow();
    expect(() => acceptGlassesDraft(base, 'missing', draft)).toThrow();
    expect(() => acceptGlassesDraft(base, a.id, draft, 'wrong-visit')).toThrow();
    expect(glassesExcerpt(result, b.id)).toEqual({ visit: '', medications: '' });
    expect(glassesExcerpt(result, a.id).visit).toContain(draft.text);
  });
});
