import { expect, it } from 'vitest';
import { isReaderLinkCaseAllowed } from '@/features/library/reader-link-case';
import { segmentReaderToolLinks } from '@/features/library/reader-tool-links';

it('does not link Russian possessive pronouns in prose', () => {
  for (const text of [
    'Ваш врач',
    'ваш врач',
    'ваша карта',
    'ваши данные',
    'вашего врача',
    'шкала Ваш',
  ]) {
    expect(segmentReaderToolLinks(text).every((segment) => segment.kind === 'text')).toBe(true);
  }
  expect(isReaderLinkCaseAllowed('«Ваш»')).toBe(false);
  expect(segmentReaderToolLinks('шкала ВАШ').some((segment) => segment.kind !== 'text')).toBe(true);
});
it('requires uppercase for ambiguous short acronyms', () => {
  for (const acronym of ['ВАШ', 'ВОЗ', 'РОЭ', 'СОЭ', 'АД', 'ИМТ', 'ШКГ', 'ОАК', 'ОАМ']) {
    expect(isReaderLinkCaseAllowed(acronym)).toBe(true);
    expect(isReaderLinkCaseAllowed(acronym.toLowerCase())).toBe(false);
  }
});

it.each([
  ['SCID-D', 'minimed.assessment.scid-d'],
  ['PCL-5', 'minimed.assessment.pcl-5'],
  ['BPRS-18', 'minimed.assessment.bprs-18'],
  ['SSS-8', 'minimed.assessment.sss-8'],
  ['Hamilton Anxiety Rating Scale', 'minimed.assessment.hamilton-anxiety'],
  ['HAM-A', 'minimed.assessment.hamilton-anxiety'],
  ['Подсчёт HAM-A', 'minimed.calculator.hama-score'],
  ['MADRS', 'minimed.calculator.madrs-score'],
  ['Шкала Янга для оценки выраженности маниакальной симптоматики', 'minimed.calculator.ymrs-score'],
  ['Шкала тревоги А. Бека', 'minimed.calculator.bai-score'],
  ['STAI-T', 'minimed.calculator.stai-t-score'],
  ['MDQ', 'minimed.calculator.mdq-screen'],
  ['SCID‑D', 'minimed.assessment.scid-d'],
  ['СКИД-Д', 'minimed.assessment.scid-d'],
  ['Шкала оценки позитивных и негативных симптомов (PANSS)', 'minimed.calculator.panss-score'],
  ['Шкала депрессии Калгари (CDSS)', 'minimed.calculator.cdss-score'],
  ['Шкала М. Гамильтона для оценки тревоги', 'minimed.assessment.hamilton-anxiety'],
  ['Шкала общего клинического впечатления (CGI)', 'minimed.assessment.cgi-s'],
  ['CGI-I', 'minimed.assessment.cgi-i'],
  [
    'Шкала индивидуальной оценки риска развития венозных тромбоэмболических осложнений по Каприни',
    'minimed.calculator.caprini-vte-2005',
  ],
])('links the clinical recommendation heading %s', (text, id) => {
  expect(segmentReaderToolLinks(text).some((part) => part.kind !== 'text' && part.id === id)).toBe(
    true,
  );
});

it('does not conflate other SCID interviews or dissociation scales with SCID-D', () => {
  const parts = segmentReaderToolLinks('SCID, SCID-I, SCID-II, SCID-5, СКИД, ШД, DES, PDEQ');
  expect(parts.some((part) => part.kind === 'assessment' && part.slug === 'scid-d')).toBe(false);
});
