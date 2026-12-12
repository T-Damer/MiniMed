import { expect, it } from 'vitest';
import {
  dosesAtAge,
  guideEntries,
  indicationsAtAge,
  lookupPediatricDrug,
  regimenFor,
  topics,
} from '@/features/medications/codebook/pediatric-guide';
import { pediatricRegimens } from '@/features/medications/codebook/pediatric-regimens';

it('maps all 33 chapters to ordered topic pages within the chapter', () => {
  expect(new Set(guideEntries.map((entry) => entry.name)).size).toBe(33);
  let previous = 0;
  for (const entry of guideEntries) {
    expect(entry.pages).toHaveLength(topics.length);
    for (const page of entry.pages) {
      expect(page).toBeGreaterThan(previous);
      expect(page).toBeLessThanOrEqual(entry.end);
      previous = page;
    }
    previous = entry.end;
  }
});
it('applies both age bounds per indication and never guesses a missing age', () => {
  for (const entry of guideEntries) {
    for (const indication of entry.indications) {
      expect(indicationsAtAge(entry, indication.min)).toContain(indication);
      expect(indicationsAtAge(entry, indication.min - 1)).not.toContain(indication);
      if (indication.max !== undefined)
        expect(indicationsAtAge(entry, indication.max + 1)).not.toContain(indication);
    }
    if (!entry.indications.length) expect(indicationsAtAge(entry, 10)).toEqual([]);
  }
});

it('resolves every pediatric record independently from regional registrations', () => {
  for (const entry of guideEntries) {
    expect(lookupPediatricDrug(entry.name.toUpperCase())).toBe(entry);
    expect(lookupPediatricDrug(entry.en)).toBe(entry);
    expect(entry.adverseEffects.length).toBeGreaterThan(0);
    expect(entry.indications.length || entry.offLabelTopics).toBeTruthy();
  }
  expect(lookupPediatricDrug('Лития карбонат')?.name).toBe('Литий');
  expect(lookupPediatricDrug('Вальпроевая кислота')?.name).toBe('Вальпроат');
  expect(lookupPediatricDrug('Флуоксетин + Оланзапин')).toBeUndefined();
});

it('pairs each chapter with its dose limits, selected interactions and traceable US labels', () => {
  expect(Object.keys(pediatricRegimens).sort()).toEqual(
    guideEntries.map((entry) => entry.en).sort(),
  );
  let numeric = 0;
  for (const entry of guideEntries) {
    const record = regimenFor(entry);
    expect(record.doses.length).toBeGreaterThan(0);
    expect(record.interactions.length).toBeGreaterThan(0);
    expect(record.sources.length).toBeGreaterThan(0);
    for (const source of record.sources) {
      expect(source.setId).toMatch(/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i);
      expect(source.version).toBeGreaterThan(0);
    }
    expect(Number(entry.pages[8]) + 3).toBeLessThan(Number(entry.pages[9]));
    if (record.doses.some((dose) => dose.kind !== 'missing')) numeric++;
    for (const dose of record.doses) {
      if (dose.kind !== 'missing') expect(dose.text).toMatch(/\d[\d,–]* мг/);
      for (let age = 0; age <= 17; age++) {
        const visible = dosesAtAge(entry, age).includes(dose);
        if (dose.kind === 'off-label' || dose.min === null || dose.max === null)
          expect(visible).toBe(false);
        else expect(visible).toBe(age >= Math.floor(dose.min) && age <= dose.max);
      }
    }
  }
  expect(numeric).toBe(32);
});

it('keeps pediatric age and weight boundaries distinct from adult and unknown regimens', () => {
  const doses = (name: string, age?: number) => {
    const entry = lookupPediatricDrug(name);
    if (!entry) throw new Error('Missing pediatric entry');
    return dosesAtAge(entry, age);
  };
  expect(doses('Сертралин', 5)).toEqual([]);
  expect(doses('Сертралин', 12).map((d) => d.text)).toEqual([
    expect.stringContaining('Начало 25 мг'),
  ]);
  expect(doses('Сертралин', 13).map((d) => d.text)).toEqual([
    expect.stringContaining('Начало 50 мг'),
  ]);
  expect(doses('Кломипрамин', 10)[0]?.text).toContain('3 мг/кг/сут и 200 мг/сут');
  expect(doses('Атомоксетин', 10).map((d) => d.title)).toEqual([
    'СДВГ · менее 70 кг',
    'СДВГ · от 70 кг',
  ]);
  expect(doses('Пимозид', 11)[0]?.kind).toBe('missing');
  expect(doses('Флуфеназин')[0]?.kind).toBe('missing');
  expect(doses('Хлорпромазин', 0)[0]?.min).toBe(0.5);
});
