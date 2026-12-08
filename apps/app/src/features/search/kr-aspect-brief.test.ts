import type { CompiledKrBriefing } from '@localmed/contracts';
import { describe, expect, it } from 'vitest';

import {
  extractKrAspectBrief,
  krOfficialIdFromDocumentId,
} from '@/features/search/kr-aspect-brief';

const SAMPLE_BRIEFING: CompiledKrBriefing = {
  krId: 'kr.rf.451_3',
  officialId: '451_3',
  title: 'Шизофрения',
  year: 2024,
  population: 'adult',
  icd10: ['F20'],
  icd11: ['6A20'],
  definition: 'Эндогенное прогредиентное психическое расстройство.',
  epidemiology: ['Распространённость около 1%.'],
  courseVariants: ['Параноидная шизофрения', 'Кататоническая шизофрения'],
  diagnostics: ['Длительность симптомов не менее 1 месяца по МКБ-10.'],
  treatmentLines: [
    {
      line: '1st',
      drugs: ['Оланзапин', 'Рисперидон', 'Галоперидол'],
      summary: 'Базовой терапией являются антипсихотические средства второго поколения.',
      sectionId: 'doc_3',
    },
    {
      line: 'rescue',
      drugs: ['Клозапин'],
      summary: 'Клозапин назначается при терапевтической резистентности.',
      sectionId: 'doc_3',
    },
  ],
  nonDrugAndUrgent: ['Когнитивно-поведенческая терапия и психообразование.'],
  rehabilitation: ['Диспансерное наблюдение и психосоциальная реабилитация.'],
  crossLinks: [],
  flaws: [],
  needsRepair: false,
  schemeSections: [
    {
      stage: 'treatment',
      sectionId: 'doc_3',
      sourceTitle: '3. Лечение',
      paragraphs: [],
      points: [
        {
          text: 'Всем пациентам с установленным диагнозом Ш рекомендуется психофармакологическое лечение антипсихотическими средствами [30, 39].',
          quote:
            'Всем пациентам с установленным диагнозом Ш рекомендуется психофармакологическое лечение.',
        },
      ],
    },
    {
      stage: 'diagnostics',
      sectionId: 'doc_diag_2_1',
      sourceTitle: '2.1 Жалобы и анамнез',
      paragraphs: ['Бред, галлюцинации, нарушения мышления и аффективное уплощение.'],
    },
  ],
};

describe('krOfficialIdFromDocumentId', () => {
  it('extracts officialId from direct kr.rf ids and catalog pointer targetDocumentId', () => {
    expect(krOfficialIdFromDocumentId('kr.rf.451_3')).toBe('451_3');
    expect(
      krOfficialIdFromDocumentId('pointer.kr.451_3', { targetDocumentId: 'kr.rf.451_3' }),
    ).toBe('451_3');
    expect(krOfficialIdFromDocumentId('esklp.mnn.диазепам')).toBeNull();
  });
});

describe('extractKrAspectBrief', () => {
  it('builds «Шизофрения · Лечение» snippet with КР scheme points, drugs, and section anchor', () => {
    const brief = extractKrAspectBrief(SAMPLE_BRIEFING, 'treatment');
    expect(brief).not.toBeNull();
    expect(brief?.heading).toBe('Шизофрения · Лечение');
    expect(brief?.sectionTitle).toBe('3. Лечение');
    expect(brief?.sectionAnchor).toBe('kr-section:3. Лечение');
    expect(brief?.points[0]).toContain('психофармакологическое лечение');
    expect(brief?.points[0]).not.toContain('[30, 39]');
    expect(brief?.drugs).toEqual(['Оланзапин', 'Рисперидон', 'Галоперидол', 'Клозапин']);
  });

  it('extracts symptoms, classification, and prevention blocks cleanly', () => {
    const symptoms = extractKrAspectBrief(SAMPLE_BRIEFING, 'symptoms');
    expect(symptoms?.heading).toBe('Шизофрения · Симптомы');
    expect(symptoms?.sectionAnchor).toBe('kr-section:2.1 Жалобы и анамнез');

    const classification = extractKrAspectBrief(SAMPLE_BRIEFING, 'classification');
    expect(classification?.heading).toBe('Шизофрения · Классификация');
    expect(classification?.points).toContain('Параноидная шизофрения');

    const prevention = extractKrAspectBrief(SAMPLE_BRIEFING, 'prevention');
    expect(prevention?.heading).toBe('Шизофрения · Профилактика');
    expect(prevention?.points[0]).toContain('реабилитация');
  });
});
