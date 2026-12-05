import { describe, expect, it } from 'bun:test';
import { additionalCondition, mapCondition, sourceMapCaption } from 'scripts/compile-kr-briefings';

describe('source-bound clinical map captions', () => {
  it('labels explicit patient-care topics without opening an inferred alternative', () => {
    const conservative =
      'Рекомендуется консервативное лечение у пациентов с лёгким течением заболевания.';
    const surgical =
      'Рекомендуется всем пациентам с заболеванием в гнойной стадии выполнять хирургическое лечение.';
    expect(sourceMapCaption('treatment', '3. Лечение', conservative)).toBe(
      'Консервативное лечение',
    );
    expect(mapCondition(conservative)).toBe('у пациентов с лёгким течением заболевания');
    expect(sourceMapCaption('treatment', '3. Лечение', surgical)).toBe('Хирургическое лечение');
    expect(mapCondition(surgical)).toBe('пациентам с заболеванием в гнойной стадии');
  });

  it('retains commas, alternative clauses and all stage qualifiers', () => {
    expect(mapCondition('При стадии T1–2, N0, M0 рекомендуется обследование.')).toBe(
      'При стадии T1–2, N0, M0',
    );
    expect(
      mapCondition(
        'При стабильном переломе без смещения, либо скрытом переломе, рекомендуется наблюдение.',
      ),
    ).toBe('При стабильном переломе без смещения, либо скрытом переломе');
  });

  it('keeps the prerequisite after the action together with its patient group', () => {
    expect(
      additionalCondition(
        'Рекомендуется пациентам с заболеванием выполнять вмешательство при отсутствии эффекта от лечения [1,2].',
        'пациентам с заболеванием',
      ),
    ).toBe('при отсутствии эффекта от лечения');
  });

  it('does not treat an outcome or a former medication as a branch', () => {
    expect(
      mapCondition('При введении препарата возникает пауза ритма, однако она непродолжительна.'),
    ).toBeUndefined();
    expect(mapCondition('При наличии показаний проводится осмотр.')).toBeUndefined();
    expect(
      mapCondition('Рекомендуется пациенткам с заболеванием при наличии выполнить процедуру.'),
    ).toBeUndefined();
    expect(mapCondition('При наличии осложнений не рекомендуется вмешательство.')).toBe(
      'При наличии осложнений',
    );
  });

  it('names negative recommendations without presenting a directive', () => {
    expect(
      sourceMapCaption(
        'treatment',
        '3. Лечение',
        'При наличии осложнений не рекомендуется хирургическое лечение.',
      ),
    ).toMatch(/^Ограничения · /u);
    expect(
      sourceMapCaption(
        'diagnostics',
        '2. Диагностика',
        'Не рекомендуется проведение рентгенографии у пациентов без симптомов.',
      ),
    ).toBe('Ограничения · Проведение рентгенографии');
  });
});
