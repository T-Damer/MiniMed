import type { CompiledKrBriefing } from '@localmed/contracts';
import { describe, expect, it } from 'vitest';

import { krBriefingTabs } from './kr-briefing-tabs';

const sampleBriefing = (overrides: Partial<CompiledKrBriefing> = {}): CompiledKrBriefing => ({
  krId: 'kr.rf.1000_1',
  officialId: '1000_1',
  title: 'Эозинофильный эзофагит',
  population: 'both',
  year: 2024,
  icd10: ['K20'],
  icd11: [],
  definition: 'Хроническое иммуноопосредованное заболевание пищевода.',
  epidemiology: ['5,31 на 100 000 в год'],
  courseVariants: ['Без осложнений', 'Со стриктурами'],
  diagnostics: ['ЭГДС', 'Биопсия ≥15 эозинофилов'],
  treatmentLines: [
    { line: '1st', drugs: ['омепразол'], summary: 'ИПП 1-й линии', uur: 'A', udd: 1 },
  ],
  nonDrugAndUrgent: ['Элиминационная диета'],
  rehabilitation: ['Эндоскопический контроль'],
  crossLinks: [{ kind: 'drug', surface: 'омепразол', canonical: 'омепразол', targetId: 'drug.1' }],
  flaws: [],
  needsRepair: false,
  ...overrides,
});

describe('krBriefingTabs', () => {
  it('orders non-empty sections in clinical priority order', () => {
    const tabs = krBriefingTabs(sampleBriefing());
    expect(tabs.map((t) => t.id)).toEqual([
      'treatment',
      'diagnostics',
      'course',
      'urgent',
      'epidemiology',
      'rehabilitation',
      'drugs',
    ]);
    expect(tabs[0]).toEqual({ id: 'treatment', label: 'Лечение', count: 1 });
  });

  it('omits empty sections so only populated briefing buttons render', () => {
    const tabs = krBriefingTabs(
      sampleBriefing({
        treatmentLines: [],
        epidemiology: [],
        rehabilitation: [],
        crossLinks: [],
      }),
    );
    expect(tabs.map((t) => t.id)).toEqual(['diagnostics', 'course', 'urgent']);
  });
});
