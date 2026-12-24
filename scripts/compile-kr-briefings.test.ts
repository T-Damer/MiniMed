import { describe, expect, it } from 'bun:test';
import {
  additionalCondition,
  completeDraftPoint,
  isBriefText,
  mapCondition,
  sourceMapCaption,
  summarizeCompleteParagraph,
  treatmentSummary,
} from 'scripts/compile-kr-briefings';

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

describe('self-contained clinical briefs', () => {
  it('removes a terminal evidence block without breaking clinical qualifiers', () => {
    const text = 'Рекомендовано наблюдение (при отсутствии жалоб).';
    const grade = 'Уровень убедительности рекомендаций В (уровень достоверности доказательств 2)';
    expect(treatmentSummary(`${text} ${grade}.`)).toBe(text);
    expect(treatmentSummary(`${text} (${grade}).`)).toBe(text);
    const continued = `${text} ${grade}. При изменении состояния проводят повторную оценку.`;
    expect(treatmentSummary(continued)).toBe(continued);
  });

  it('preserves long qualifiers and a numbered list beyond the soft cap', () => {
    const text = `Показано наблюдение (${'контроль '.repeat(35)}показателей. При необходимости повторно).`;
    expect(summarizeCompleteParagraph(text, 40)).toBe(text);
    const list = 'Для наблюдения предусмотрены этапы: 1. Оценка состояния. 2. Контроль.';
    expect(summarizeCompleteParagraph(list, 20)).toBe(list);
  });

  it('rejects orphaned paragraphs and unclosed clauses without guessing their endings', () => {
    for (const s of [
      'Рекомендовано',
      'У пациентов (при',
      'Показано лечение или',
      'Контроль) позже (',
      'Первый этап…',
    ])
      expect(isBriefText(s)).toBe(false);
    expect(isBriefText('Диабет типа 1.')).toBe(true);
    expect(isBriefText('1 стадия')).toBe(true);
  });
});

it('retains complete source wording when a draft summary breaks off', () => {
  const quote = 'При наличии симптомов рекомендуется обследование.';
  expect(completeDraftPoint({ text: 'Обследование (при', quote })).toEqual({ text: quote, quote });
  expect(completeDraftPoint({ text: quote, quote: 'Обследование (при' })).toBeNull();
});
