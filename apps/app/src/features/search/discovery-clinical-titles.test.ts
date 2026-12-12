import { describe, expect, it } from 'vitest';

import { BASE_MODULE_CATALOG } from '@/features/modules/module-catalog';
import { parseClinicalAspectQuery } from '@/features/search/clinical-aspect-query';
import {
  clinicalSectionTarget,
  clinicalTitleCandidates,
  clinicalTopicTarget,
} from '@/features/search/discovery-clinical-titles';

describe('early clinical titles', () => {
  it('recognises a misspelled title without guessing between close alternatives', () => {
    expect(clinicalTopicTarget(BASE_MODULE_CATALOG, 'Шизофриния')?.documentIds.sort()).toEqual([
      'kr.rf.451_3',
      'kr.rf.674_3',
    ]);
    expect(clinicalTopicTarget(BASE_MODULE_CATALOG, 'Шизофриния при беременности')).toBeUndefined();
  });
  it('keeps both audiences for an unqualified title and respects an explicit audience', () => {
    expect(
      clinicalTitleCandidates(BASE_MODULE_CATALOG, 'Мигрень')
        .map(({ id }) => id)
        .sort(),
    ).toEqual(['kr.rf.169_2', 'kr.rf.295_4']);
    expect(
      clinicalTitleCandidates(BASE_MODULE_CATALOG, 'мигрень у детей').map(({ id }) => id),
    ).toEqual(['kr.rf.169_2']);
    expect(
      clinicalTitleCandidates(BASE_MODULE_CATALOG, 'мигрень у взрослых').map(({ id }) => id),
    ).toEqual(['kr.rf.295_4']);
  });

  it('leaves symptom descriptions and evidence queries to full search', () => {
    expect(clinicalTitleCandidates(BASE_MODULE_CATALOG, 'мигрень лечение')).toEqual([]);
  });
});

describe('clinical section targeting', () => {
  function target(query: string) {
    const aspect = parseClinicalAspectQuery(query);
    return aspect && clinicalSectionTarget(BASE_MODULE_CATALOG, aspect);
  }
  it('matches the requested section and population even with a misspelling', () => {
    expect(target('Лечение шизофрении')?.documentIds.sort()).toEqual([
      'kr.rf.451_3',
      'kr.rf.674_3',
    ]);
    expect(target('Лечение шизофринии у детей')).toMatchObject({
      section: 'treatment',
      documentIds: ['kr.rf.674_3'],
    });
    expect(target('Диагностика болезни Лайма')).toMatchObject({
      section: 'diagnostics',
      documentIds: ['kr.rf.566_2'],
    });
    expect(target('Диагностика болезнии Лайма')).toEqual(target('Диагностика болезни Лайма'));
    expect(target('Диагностка болезни Лайма')).toEqual(target('Диагностика болезни Лайма'));
    expect(target('Течение шизофрении')).toBeUndefined();
    expect(target('Лечение шизофрении при беременности')).toBeUndefined();
  });
});
