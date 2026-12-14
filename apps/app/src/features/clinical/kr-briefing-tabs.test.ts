import type { CompiledKrBriefing, MedicalDocumentSummary } from '@localmed/contracts';
import { describe, expect, it } from 'vitest';
import { loadToolModuleRecords } from '@/features/calculators/tool-module-test-helpers';
import {
  krBriefingTabs,
  krDrugLinks,
  krIcd10Codes,
  krIcd10Titles,
  krRelatedInterviews,
  krSickLeaveResults,
} from '@/features/clinical/kr-briefing-tabs';
import { loadSickLeaveData } from '@/features/sick-leave/sick-leave-data';

it('links the PTSD briefing to a clinician interview with a matching clinical-context source', () => {
  const [interview] = krRelatedInterviews('kr.rf.753_1');
  expect(interview).toMatchObject({ bankId: 'psychiatry', slug: 'scid-d' });
  const record = loadToolModuleRecords(['content/tool-modules/psychology.json']).find(
    (item) => item.id === interview?.id,
  );
  expect(record?.sources).toContainEqual(
    expect.objectContaining({ documentId: 'kr.rf.753_1', relation: 'clinical-context' }),
  );
  expect(krRelatedInterviews('kr.rf.753_2')).toEqual([]);
  expect(krRelatedInterviews('kr.rf.451_3')).toEqual([]);
});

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
  it('orders non-empty sections in clinical priority order with semantic icon badges', () => {
    const tabs = krBriefingTabs(sampleBriefing());
    expect(tabs.map((t) => t.id)).toEqual([
      'icd',
      'treatment',
      'drugs',
      'diagnostics',
      'urgent',
      'rehabilitation',
      'course',
      'epidemiology',
    ]);
    expect(tabs[0]).toEqual({
      id: 'icd',
      label: 'Диагнозы МКБ',
      count: 1,
      icon: 'list-checks',
      tone: 'accent',
    });
    expect(tabs[2]).toMatchObject({ id: 'drugs', count: 1, icon: 'pill' });
  });

  it('omits empty sections and the sick-leave button without matches', () => {
    const tabs = krBriefingTabs(
      sampleBriefing({
        icd10: [],
        treatmentLines: [],
        epidemiology: [],
        rehabilitation: [],
        crossLinks: [],
      }),
    );
    expect(tabs.map((t) => t.id)).toEqual(['diagnostics', 'urgent', 'course']);
  });

  it('retains every linked drug, filters non-drug links and includes unlinked treatment drugs', () => {
    const briefing = sampleBriefing({
      crossLinks: [
        ...Array.from({ length: 14 }, (_, index) => ({
          kind: 'drug' as const,
          canonical: `Препарат ${index}`,
          surface: `Препарат ${index}`,
        })),
        { kind: 'scale', canonical: 'Шкала', surface: 'Шкала' },
      ],
    });
    expect(krDrugLinks(briefing)).toHaveLength(15);
    expect(krBriefingTabs(briefing).find((tab) => tab.id === 'drugs')?.count).toBe(15);
  });
});

describe('КР diagnosis and sick-leave matching', () => {
  it('normalizes duplicates and preserves every supplied distinct code', () => {
    const briefing = sampleBriefing({ icd10: [' а00.0 ', 'A00.0', 'K20', 'G40-G47', ''] });
    const codes = krIcd10Codes(briefing);
    expect(codes).toEqual(['A00.0', 'K20', 'G40-G47']);
    expect(krBriefingTabs(briefing)[0]?.count).toBe(3);
  });

  it('uses titles of exact ICD-10 catalog records and never a sibling diagnosis', () => {
    const document = (code: string, title: string): MedicalDocumentSummary => ({
      id: `rls.mkb.node.${code}`,
      title,
      shortTitle: null,
      sourceType: 'rls_mkb_reference',
      status: 'active',
      specialties: [],
      metadata: { mkbCode: code },
      versionId: 'v1',
      versionLabel: '1',
      effectiveFrom: null,
    });
    const titles = krIcd10Titles(
      ['K20', 'A00.0'],
      [
        document('K20', 'K20 Эзофагит'),
        document('А00.0', 'А00.0 Холера'),
        document('A00.1', 'A00.1 Другая холера'),
      ],
    );
    expect([...titles]).toEqual([
      ['K20', 'Эзофагит'],
      ['A00.0', 'Холера'],
    ]);
  });

  it('offers sick-leave periods from any matching diagnosis and counts distinct matching rows', async () => {
    const letter = await loadSickLeaveData();
    const briefing = sampleBriefing({ icd10: ['Z00.0', 'A00', 'а00.0', 'A00'] });
    const results = krSickLeaveResults(briefing, letter);
    expect(results.map((result) => result.code)).toEqual(['A00', 'A00.0']);
    expect(results[0]?.entries.length).toBeGreaterThan(0);
    expect(krBriefingTabs(briefing, results).find((tab) => tab.id === 'sick-leave')?.count).toBe(
      results[0]?.entries.length,
    );
    expect(krSickLeaveResults(sampleBriefing({ icd10: ['Z00.0'] }), letter)).toEqual([]);
  });
});
