import type { MedicalDocumentSummary, SearchResultGroup } from '@localmed/contracts';
import { describe, expect, it } from 'vitest';

import {
  DEFAULT_HOME_HUB_ORDER,
  inferSpecialtyProfilesFromQuery,
  inferSpecialtyProfilesFromResults,
  normalizeSpecialtyProfiles,
  rankAssessmentSpecialtiesByProfile,
  rankCalculatorSectionsByProfile,
  rankDocumentsByProfile,
  rankHomeHubCardsByProfile,
  rankSearchGroupsByProfile,
  SPECIALTY_PROFILES,
  specialtyProfileSummary,
} from '@/state/specialty-profiles';

function makeSummary(id: string, specialties: readonly string[]): MedicalDocumentSummary {
  return {
    id,
    title: id,
    shortTitle: null,
    sourceType: 'clinical_recommendation_summary',
    status: 'active',
    specialties,
    versionId: 'v1',
    versionLabel: '1',
    effectiveFrom: null,
    metadata: {},
  };
}

function makeGroup(documentId: string, bestScore: number): SearchResultGroup {
  return {
    documentId,
    title: documentId,
    bestScore,
    categories: [],
    documentKind: 'clinical-recommendation',
    contentKind: 'full-text',
    results: [],
  };
}

describe('specialty profiles', () => {
  it('deduplicates and filters unknown ids', () => {
    expect(
      normalizeSpecialtyProfiles([
        'minimed.clinical.cardiology-vascular.ru',
        'unknown.id',
        'minimed.clinical.cardiology-vascular.ru',
        'minimed.clinical.psychiatry-addiction.ru',
        42,
      ]),
    ).toEqual([
      'minimed.clinical.cardiology-vascular.ru',
      'minimed.clinical.psychiatry-addiction.ru',
    ]);
  });

  it('formats concise Russian summaries for 0, 1, 2, and 3+ specialties', () => {
    expect(specialtyProfileSummary([])).toBe('Все разделы');
    expect(specialtyProfileSummary(['minimed.clinical.cardiology-vascular.ru'])).toBe(
      'Кардиология',
    );
    expect(
      specialtyProfileSummary([
        'minimed.clinical.cardiology-vascular.ru',
        'minimed.clinical.pediatrics-general.ru',
      ]),
    ).toBe('Кардиология, Педиатрия');
    expect(
      specialtyProfileSummary([
        'minimed.clinical.cardiology-vascular.ru',
        'minimed.clinical.pediatrics-general.ru',
        'minimed.clinical.neurology-neurosurgery.ru',
      ]),
    ).toBe('Кардиология и ещё 2');
  });

  it('ranks search groups gently by profile without hiding non-matching results or overriding strong exact leads', () => {
    const docs = new Map<string, MedicalDocumentSummary>([
      ['doc.surgery', makeSummary('doc.surgery', ['surgery'])],
      ['doc.cardio', makeSummary('doc.cardio', ['cardiology'])],
      ['doc.exact', makeSummary('doc.exact', ['dermatology'])],
    ]);
    const closeGroups = [makeGroup('doc.surgery', 10), makeGroup('doc.cardio', 9.2)];
    expect(
      rankSearchGroupsByProfile(closeGroups, docs, []).map((group) => group.documentId),
    ).toEqual(['doc.surgery', 'doc.cardio']);
    expect(
      rankSearchGroupsByProfile(closeGroups, docs, ['minimed.clinical.cardiology-vascular.ru']).map(
        (group) => group.documentId,
      ),
    ).toEqual(['doc.cardio', 'doc.surgery']);

    // Strong exact lead stays #1 even if a lower-ranked document matches specialty.
    const dominantLead = [makeGroup('doc.exact', 20), makeGroup('doc.cardio', 9)];
    expect(
      rankSearchGroupsByProfile(dominantLead, docs, [
        'minimed.clinical.cardiology-vascular.ru',
      ]).map((group) => group.documentId),
    ).toEqual(['doc.exact', 'doc.cardio']);
  });

  it('keeps exact-title schizophrenia guidelines above unrelated pediatric comorbidity hits', () => {
    const docs = new Map<string, MedicalDocumentSummary>([
      [
        'kr.schiz.adult',
        {
          ...makeSummary('kr.schiz.adult', ['psychiatry', 'addiction-medicine']),
          title: 'Шизофрения',
        },
      ],
      [
        'kr.schiz.child',
        {
          ...makeSummary('kr.schiz.child', ['psychiatry', 'child-psychiatry', 'pediatrics']),
          title: 'Шизофрения',
        },
      ],
      [
        'kr.nafld.child',
        {
          ...makeSummary('kr.nafld.child', ['pediatrics', 'gastroenterology']),
          title: 'Метаболически ассоциированная жировая болезнь печени у детей',
        },
      ],
      [
        'kr.scrotum.child',
        {
          ...makeSummary('kr.scrotum.child', ['pediatrics', 'urology']),
          title: 'Острые заболевания и травмы органов мошонки и полового члена у детей',
        },
      ],
    ]);
    const groups: SearchResultGroup[] = [
      { ...makeGroup('kr.schiz.adult', 1.0), title: 'Шизофрения' },
      { ...makeGroup('kr.schiz.child', 1.0), title: 'Шизофрения' },
      {
        ...makeGroup('kr.nafld.child', 1.15),
        title: 'Метаболически ассоциированная жировая болезнь печени у детей',
      },
      {
        ...makeGroup('kr.scrotum.child', 1.14),
        title: 'Острые заболевания и травмы органов мошонки и полового члена у детей',
      },
    ];
    const ranked = rankSearchGroupsByProfile(
      groups,
      docs,
      ['minimed.clinical.pediatrics-general.ru'],
      'шизофрения',
    );
    expect(ranked.slice(0, 2).map((group) => group.documentId)).toEqual([
      'kr.schiz.child',
      'kr.schiz.adult',
    ]);
    expect(inferSpecialtyProfilesFromQuery('Лечение шизофрении')).toEqual([
      'minimed.clinical.psychiatry-addiction.ru',
      'minimed.clinical.pediatrics-general.ru',
    ]);
    expect(inferSpecialtyProfilesFromResults(groups, docs, 'шизофрения')).toEqual([
      'minimed.clinical.psychiatry-addiction.ru',
      'minimed.clinical.pediatrics-general.ru',
    ]);
  });

  it('ranks home hub cards, calculator sections, assessment banks, and documents by profile', () => {
    expect(rankHomeHubCardsByProfile([])).toEqual(DEFAULT_HOME_HUB_ORDER);
    const psychHub = rankHomeHubCardsByProfile(['minimed.clinical.psychiatry-addiction.ru']);
    expect(psychHub[0]).toBe('knowledge');
    expect(psychHub[1]).toBe('assessments');

    const cardioCalcSections = rankCalculatorSectionsByProfile(
      [{ id: 'unit-conversion' }, { id: 'obstetrics' }, { id: 'cardiology' }, { id: 'emergency' }],
      ['minimed.clinical.cardiology-vascular.ru'],
    );
    expect(cardioCalcSections.map((section) => section.id)).toEqual([
      'cardiology',
      'emergency',
      'unit-conversion',
      'obstetrics',
    ]);

    const psychAssessments = rankAssessmentSpecialtiesByProfile(
      [{ id: 'pediatrics' }, { id: 'psychiatry' }, { id: 'psychology' }],
      ['minimed.clinical.psychiatry-addiction.ru'],
    );
    expect(psychAssessments.map((specialty) => specialty.id)).toEqual([
      'psychiatry',
      'psychology',
      'pediatrics',
    ]);

    const rankedDocs = rankDocumentsByProfile(
      [makeSummary('a', ['surgery']), makeSummary('b', ['neurology'])],
      ['minimed.clinical.neurology-neurosurgery.ru'],
    );
    expect(rankedDocs.map((doc) => doc.id)).toEqual(['b', 'a']);
    expect(SPECIALTY_PROFILES.length).toBeGreaterThanOrEqual(20);
  });
});
