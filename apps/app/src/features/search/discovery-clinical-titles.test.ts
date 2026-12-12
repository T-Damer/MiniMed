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
  it('includes the same type-specific titles in early discovery as in the treatment search', () => {
    const ids = (query: string) =>
      clinicalTitleCandidates(BASE_MODULE_CATALOG, query)
        .map(({ id }) => id)
        .sort();
    expect(ids('сахарный диабет')).toEqual([
      'kr.rf.286_3',
      'kr.rf.287_3',
      'kr.rf.290_2',
      'kr.rf.622_5',
    ]);
    expect(ids('сахарный диабет 2 типа у детей')).toEqual(['kr.rf.622_5']);
    const aspect = parseClinicalAspectQuery('Лечение диабета у детей');
    if (!aspect) throw new Error('Expected a treatment query');
    expect(
      clinicalTitleCandidates(BASE_MODULE_CATALOG, aspect.searchQuery, aspect.audience)
        .map(({ id }) => id)
        .sort(),
    ).toEqual(['kr.rf.287_3', 'kr.rf.622_5']);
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

it('targets both diabetes types without confusing complications or selecting a type for the reader', () => {
  const ids = (query: string) => {
    const aspect = parseClinicalAspectQuery(query);
    return aspect && clinicalSectionTarget(BASE_MODULE_CATALOG, aspect)?.documentIds.sort();
  };
  expect(ids('Лечение диабета')).toEqual([
    'kr.rf.286_3',
    'kr.rf.287_3',
    'kr.rf.290_2',
    'kr.rf.622_5',
  ]);
  expect(ids('Лечение сахарного диабета у детей')).toEqual(['kr.rf.287_3', 'kr.rf.622_5']);
  expect(ids('Лечение СД 2 типа у взрослых')).toEqual(['kr.rf.290_2']);
  expect(ids('Лечение диабета 1 типа')).toEqual(['kr.rf.286_3', 'kr.rf.287_3']);
  expect(ids('Лечение диабетической гангрены')).toBeUndefined();
  expect(ids('Лечение несахарного диабета')).toBeUndefined();
});
