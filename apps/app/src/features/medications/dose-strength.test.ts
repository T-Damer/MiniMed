import { describe, expect, it } from 'vitest';
import {
  compareDoseStrengths,
  normalizeDoseUnitKey,
  uniqueDoseStrengths,
} from '@/features/medications/dose-strength';

describe('dose strength identity and sorting', () => {
  it('sorts Zuclopenthixol strengths numerically', () => {
    const doses = ['100 мг', '200 мг', '400 мг', '600 мг', '50 мг', '500 мг'];
    expect(uniqueDoseStrengths(doses)).toEqual([
      '50 мг',
      '100 мг',
      '200 мг',
      '400 мг',
      '500 мг',
      '600 мг',
    ]);
  });

  it('uses exact unit-normalized mass identity, regardless of language, spaces or decimal separator', () => {
    const equivalents = ['100 мг', '100mg', '100.0 мг', '0.1 г', '0,1 г', '0.1g'];
    expect(new Set(equivalents.map(normalizeDoseUnitKey)).size).toBe(1);
    expect(uniqueDoseStrengths(equivalents)).toEqual(['100 мг']);
    expect(
      uniqueDoseStrengths([
        '0,5 г',
        '500 мг',
        '500 мкг',
        '0.5 мг',
        '1000 мг',
        '1 г',
        '500µg',
        '25 mcg',
      ]),
    ).toEqual(['25 мкг', '500 мкг', '500 мг', '1 г']);
    expect(uniqueDoseStrengths(['0.000000001 mg'])).toEqual(['0,000001 мкг']);
    expect(normalizeDoseUnitKey('100.00001 мг')).not.toBe(normalizeDoseUnitKey('100 мг'));
  });

  it('normalizes equivalent physical concentrations without guessing the meaning of a percentage', () => {
    expect(normalizeDoseUnitKey('10 мг/мл')).toBe(normalizeDoseUnitKey('10 g/l'));
    expect(normalizeDoseUnitKey('10 мг/мл')).toBe(normalizeDoseUnitKey('1% w/v'));
    expect(normalizeDoseUnitKey('50 mg/5 ml')).toBe(normalizeDoseUnitKey('10 мг/мл'));
    expect(normalizeDoseUnitKey('10 мг/мл')).not.toBe(normalizeDoseUnitKey('1%'));
    expect(normalizeDoseUnitKey('10 мг/г')).not.toBe(normalizeDoseUnitKey('10 мг/мл'));
    expect(compareDoseStrengths('2 мг/мл', '10 г/л')).toBeLessThan(0);
  });

  it('sorts combination components in their declared order and does not merge reversed combinations', () => {
    expect(
      uniqueDoseStrengths(['10 мг + 5 мг', '5 мг + 20 мг', '5 мг + 10 мг', '0.005 g + 0.01 g']),
    ).toEqual(['5 мг + 10 мг', '5 мг + 20 мг', '10 мг + 5 мг']);
    expect(uniqueDoseStrengths(['1.05 мг + 2 мг'])).toEqual(['1,05 мг + 2 мг']);
    expect(normalizeDoseUnitKey('10 мг + 5 мг')).not.toBe(normalizeDoseUnitKey('5 мг + 10 мг'));
  });

  it('understands international-unit spellings without assuming different unit types are equivalent', () => {
    expect(normalizeDoseUnitKey('100 IU')).toBe(normalizeDoseUnitKey('100 МЕ'));
    expect(normalizeDoseUnitKey('100 U')).toBe(normalizeDoseUnitKey('100 ЕД'));
    expect(normalizeDoseUnitKey('100 МЕ')).not.toBe(normalizeDoseUnitKey('100 мг'));
    expect(normalizeDoseUnitKey('100 МЕ')).not.toBe(normalizeDoseUnitKey('100 ЕД'));
  });

  it('preserves unrecognized dimensions, ranges and unqualified strengths, and omits unstated values', () => {
    expect(normalizeDoseUnitKey('5–10 мг')).not.toBe(normalizeDoseUnitKey('5 мг'));
    expect(normalizeDoseUnitKey('10 мг/доза')).not.toBe(normalizeDoseUnitKey('10 мг'));
    expect(uniqueDoseStrengths(['НЕ УКАЗАНО', '~', '10 мг/доза', '10 мг/доза'])).toEqual([
      '10 мг/доза',
    ]);
  });
});
