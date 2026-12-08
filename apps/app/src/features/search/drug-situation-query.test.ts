import type { MedicalDocument } from '@localmed/contracts';
import { describe, expect, it } from 'vitest';

import doseRulesJson from '@/features/prescription/data/dose-rules-index.json';
import { createDoseIndex, trustBundledDoseRuleIndex } from '@/features/prescription/dose-index';
import {
  extractSituationDosingPassages,
  parseDrugSituationQuery,
} from '@/features/search/drug-situation-query';

const doseIndex = createDoseIndex(trustBundledDoseRuleIndex(doseRulesJson as unknown));

describe('parseDrugSituationQuery', () => {
  it('parses «Диазепам судорожный припадок» and prioritizes parenteral solution instructions', () => {
    const parsed = parseDrugSituationQuery('Диазепам судорожный припадок', doseIndex);
    expect(parsed).not.toBeNull();
    expect(parsed?.slug).toBe('диазепам');
    expect(parsed?.situation).toBe('судорожный припадок');
    expect(parsed?.preferParenteral).toBe(true);
    expect(parsed?.situationStems).toEqual(
      expect.arrayContaining(['судорож', 'судорог', 'эпилепт', 'статус']),
    );
    const firstDocId = parsed?.documentIds[0];
    expect(firstDocId).toBeDefined();
    expect(doseIndex.asset.documents[firstDocId ?? '']?.f).toMatch(/раствор/iu);
  });

  it('supports trade names and prepositional phrasing («Сибазон при судорогах»)', () => {
    const parsed = parseDrugSituationQuery('Сибазон при судорогах', doseIndex);
    expect(parsed).not.toBeNull();
    expect(parsed?.slug).toBe('диазепам');
    expect(parsed?.situation).toBe('судорогах');
  });

  it('ignores single-word drug lookups, meta queries, and comparisons', () => {
    expect(parseDrugSituationQuery('Диазепам', doseIndex)).toBeNull();
    expect(parseDrugSituationQuery('Диазепам инструкция', doseIndex)).toBeNull();
    expect(parseDrugSituationQuery('Ибупрофен или парацетамол', doseIndex)).toBeNull();
    expect(parseDrugSituationQuery('Лечение шизофрении', doseIndex)).toBeNull();
  });
});

describe('extractSituationDosingPassages', () => {
  it('extracts verbatim dosing paragraphs matching seizure synonyms from official instruction', () => {
    const parsed = parseDrugSituationQuery('Диазепам судорожный припадок', doseIndex);
    expect(parsed).not.toBeNull();
    const doc: MedicalDocument = {
      id: 'drug.rf.test.diazepam',
      title: 'Сибазон (раствор для в/в и в/м введения)',
      shortTitle: 'Сибазон',
      sourceType: 'official_drug_instruction',
      status: 'active',
      specialties: [],
      versionId: 'v1',
      versionLabel: '1',
      effectiveFrom: null,
      metadata: {},
      sections: [
        {
          id: 'sec-ind',
          documentVersionId: 'v1',
          parentSectionId: null,
          title: 'Показания к применению',
          sectionPath: ['Показания к применению'],
          sectionType: 'indications',
          depth: 0,
          orderIndex: 0,
          pageStart: null,
          pageEnd: null,
          anchor: 'ind',
          chunks: [],
        },
        {
          id: 'sec-dose',
          documentVersionId: 'v1',
          parentSectionId: null,
          title: 'Способ применения и дозы',
          sectionPath: ['Способ применения и дозы'],
          sectionType: 'dosage',
          depth: 0,
          orderIndex: 1,
          pageStart: null,
          pageEnd: null,
          anchor: 'dose',
          chunks: [
            {
              id: 'c1',
              sectionId: 'sec-dose',
              documentVersionId: 'v1',
              orderIndex: 0,
              anchor: 'dose-c1',
              originalText:
                'При тревожных расстройствах вводят внутримышечно по 5–10 мг.\n' +
                'При эпилептическом статусе и тяжёлых судорожных состояниях взрослым вводят в/в медленно 10–20 мг, при необходимости повторно через 30–60 минут.',
              metadata: {},
              pageStart: null,
              pageEnd: null,
            },
          ],
        },
      ],
    };

    if (!parsed) throw new Error('Expected parsed drug situation query');
    const match = extractSituationDosingPassages(doc, parsed, 'раствор для в/в и в/м введения');
    expect(match).not.toBeNull();
    expect(match?.matchedSituation).toBe(true);
    expect(match?.anchor).toBe('dose-c1');
    expect(match?.passages[0]).toContain('10–20 мг');
    expect(match?.passages[0]).toContain('в/в медленно');
  });
});
