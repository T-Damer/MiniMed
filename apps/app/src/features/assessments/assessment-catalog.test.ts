import { afterEach, describe, expect, it } from 'vitest';

import {
  ASSESSMENT_CATALOG,
  clearDownloadedAssessments,
  getAssessmentCatalog,
  loadAssessmentDefinition,
  registerDownloadedAssessment,
  searchAssessments,
  visibleAssessmentSpecialties,
} from '@/features/assessments/assessment-catalog';
import { loadToolModuleRecords } from '@/features/calculators/tool-module-test-helpers';

const LIKERT_BATTERY_SLUGS = new Set([
  'braverman-behavioral-profile',
  'personal-egogram',
  'paei-work-style',
  'team-role-profile',
  'temperament-profile',
]);

function registerPsychologyAssessments(): void {
  for (const record of loadToolModuleRecords([
    'content/tool-modules/psychology.json',
    'content/tool-modules/mmpi.json',
  ])) {
    if (record.kind === 'assessment') registerDownloadedAssessment(record);
  }
}

afterEach(() => {
  clearDownloadedAssessments();
});

describe('assessment catalog', () => {
  it('keeps all core catalog entries visible before and after downloading a module', () => {
    expect(ASSESSMENT_CATALOG).toHaveLength(39);
    registerPsychologyAssessments();
    const catalog = getAssessmentCatalog();
    expect(catalog).toHaveLength(39);
    expect(new Set(catalog.map((item) => item.id)).size).toBe(39);
    expect(catalog.every((item) => item.aliases.length > 0)).toBe(true);
  });

  it('loads complete definitions from downloaded modules and validates identifiers', async () => {
    registerPsychologyAssessments();
    const catalog = getAssessmentCatalog();
    const definitions = await Promise.all(
      catalog
        .filter((entry) => entry.bankId === 'psychology' || entry.bankId === 'psychiatry')
        .map((entry) => loadAssessmentDefinition(entry.id)),
    );

    for (const assessment of definitions) {
      const scaleIds = new Set(assessment.scales.map((scale) => scale.id));
      if (LIKERT_BATTERY_SLUGS.has(assessment.slug)) {
        expect(assessment.questions.length).toBeGreaterThanOrEqual(20);
      } else if (assessment.slug === 'cgi-s' || assessment.slug === 'cgi-i') {
        expect(assessment.questions.length).toBe(1);
      } else {
        expect(assessment.questions.length).toBeGreaterThanOrEqual(2);
      }
      expect(new Set(assessment.questions.map((question) => question.id)).size).toBe(
        assessment.questions.length,
      );
      expect(assessment.questions.every((question) => scaleIds.has(question.scaleId))).toBe(true);
      expect(assessment.disclaimer.length).toBeGreaterThan(40);
      expect(assessment.license.notice.length).toBeGreaterThan(30);
    }
  });

  it('finds instruments by common names and aliases', () => {
    for (const alias of ['SCID-D', 'SCID D', 'SCIDD', 'СКИД-Д', 'диссоциации']) {
      expect(searchAssessments(alias).some((entry) => entry.slug === 'scid-d')).toBe(true);
    }
    registerPsychologyAssessments();
    expect(searchAssessments('Белбин')[0]?.slug).toBe('team-role-profile');
    expect(searchAssessments('нейромедиаторный профиль')[0]?.slug).toBe(
      'braverman-behavioral-profile',
    );
    expect(searchAssessments('Родитель Взрослый Ребёнок')[0]?.slug).toBe('personal-egogram');
    expect(searchAssessments('SHAS')[0]?.slug).toBe('asthenic-state-shas');
    expect(searchAssessments('Малкова')[0]?.bankId).toBe('psychiatry');
  });

  it('attributes established instruments without branding them as MiniMed inventions', async () => {
    registerPsychologyAssessments();
    const definitions = await Promise.all(
      getAssessmentCatalog()
        .filter((entry) => entry.bankId === 'psychology' || entry.bankId === 'psychiatry')
        .map((entry) => loadAssessmentDefinition(entry.id)),
    );
    const egogram = definitions.find((definition) => definition.slug === 'personal-egogram');
    expect(egogram?.description).not.toContain('Авторский');
    expect(egogram?.license.notice).not.toContain('Правовой статус:');
    expect(egogram?.license.notice).not.toContain('Авторская формулировка MiniMed');
    expect(
      definitions.every((definition) => definition.scales.every((scale) => scale.description)),
    ).toBe(true);
  });

  it('filters visible specialties by query and catalog availability', () => {
    registerPsychologyAssessments();
    const catalog = getAssessmentCatalog();
    expect(visibleAssessmentSpecialties('', catalog, []).map((specialty) => specialty.id)).toEqual(
      expect.arrayContaining(['psychology', 'pediatrics']),
    );

    const pediatricsQuery = visibleAssessmentSpecialties(
      'педиатрия',
      catalog,
      searchAssessments('педиатрия'),
    );
    expect(pediatricsQuery.some((specialty) => specialty.id === 'pediatrics')).toBe(true);

    const belbinQuery = visibleAssessmentSpecialties(
      'Белбин',
      catalog,
      searchAssessments('Белбин'),
    );
    // Specialty descriptions also use fuzzy matching; exact instrument matches must stay visible.
    expect(belbinQuery.map((specialty) => specialty.id)).toContain('psychology');
    expect(
      visibleAssessmentSpecialties('ШАС', catalog, searchAssessments('ШАС')).map(
        (specialty) => specialty.id,
      ),
    ).toContain('psychiatry');
  });
});
