import { describe, expect, it } from 'vitest';
import {
  parseClinicalAspectQuery,
  shouldAutoEnableRazbor,
} from '@/features/search/clinical-aspect-query';

describe('clinical-aspect-query', () => {
  it('parses and normalizes every clinical aspect + topic example accurately', () => {
    expect(parseClinicalAspectQuery('Симптомы шизофрении')).toMatchObject({
      aspect: 'symptoms',
      preferredSectionType: 'clinical-picture',
      topic: 'шизофрении',
      expandedTopic: 'шизофрения',
      searchQuery: 'шизофрения',
      autoRazbor: true,
    });
    expect(parseClinicalAspectQuery('Критерии шизофрении')).toMatchObject({
      aspect: 'criteria',
      preferredSectionType: 'diagnostics',
      topic: 'шизофрении',
      expandedTopic: 'шизофрения',
      searchQuery: 'шизофрения',
      autoRazbor: true,
    });
    expect(parseClinicalAspectQuery('Лечение подагры')).toMatchObject({
      aspect: 'treatment',
      preferredSectionType: 'treatment',
      topic: 'подагры',
      expandedTopic: 'подагра',
      searchQuery: 'подагра',
      autoRazbor: true,
    });
    expect(parseClinicalAspectQuery('Расчет СКФ')).toMatchObject({
      aspect: 'calculator',
      isCalculatorRequest: true,
      autoRazbor: false,
      expandedTopic: 'Расчетная СКФ',
      searchQuery: 'Расчетная СКФ',
    });
    expect(parseClinicalAspectQuery('Классификация БАР')).toMatchObject({
      aspect: 'classification',
      preferredSectionType: 'classification',
      topic: 'БАР',
      expandedTopic: 'биполярное аффективное расстройство',
      searchQuery: 'биполярное аффективное расстройство',
      autoRazbor: true,
    });
    expect(parseClinicalAspectQuery('Помощь при колите')).toMatchObject({
      aspect: 'treatment',
      preferredSectionType: 'treatment',
      topic: 'колите',
      expandedTopic: 'колит',
      searchQuery: 'колит',
      autoRazbor: true,
    });
    expect(parseClinicalAspectQuery('Патогенез гонореи')).toMatchObject({
      aspect: 'pathogenesis',
      preferredSectionType: 'definition',
      topic: 'гонореи',
      expandedTopic: 'гонококковая инфекция',
      searchQuery: 'гонококковая инфекция',
      autoRazbor: true,
    });
    expect(parseClinicalAspectQuery('Антибиотики при стрептококке у ребенка')).toMatchObject({
      aspect: 'antibiotics',
      preferredSectionType: 'treatment',
      topic: 'стрептококке',
      expandedTopic: 'стрептококк',
      searchQuery: 'стрептококк',
      audience: 'children',
      audienceLabel: 'Дети',
      autoRazbor: true,
    });
  });

  it('auto-enables Razbor for clinical aspect queries and vignettes, but not plain lookups or calculators', () => {
    expect(shouldAutoEnableRazbor('Симптомы шизофрении')).toBe(true);
    expect(shouldAutoEnableRazbor('Классификация БАР')).toBe(true);
    expect(shouldAutoEnableRazbor('Антибиотики при стрептококке у ребенка')).toBe(true);
    expect(shouldAutoEnableRazbor('Мальчик 5 лет, 3 дня назад появилась сыпь и температура')).toBe(
      true,
    );
    expect(shouldAutoEnableRazbor('Расчет СКФ')).toBe(false);
    expect(shouldAutoEnableRazbor('Шизофрения')).toBe(false);
    expect(shouldAutoEnableRazbor('Амоксициллин')).toBe(false);
  });
});
