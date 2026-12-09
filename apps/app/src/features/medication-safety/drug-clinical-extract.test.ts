import { describe, expect, it } from 'vitest';

import { extractDrugClinicalSignals } from '@/features/medication-safety/drug-clinical-extract';

describe('extractDrugClinicalSignals', () => {
  it('extracts cardiotoxicity, ototoxicity, permitted pediatric age, and dosing regimens from an instruction', () => {
    const result = extractDrugClinicalSignals([
      {
        type: 'contraindications',
        title: 'Противопоказания',
        chunks: [
          {
            text: 'Детский возраст до 6 лет; врождённое удлинение интервала QT; выраженная тугоухость.',
            anchor: 'sec-contra',
          },
        ],
      },
      {
        type: 'adverse-effects',
        title: 'Побочное действие',
        chunks: [
          {
            text: 'Редко: удлинение интервала QTc, желудочковая тахикардия типа пируэт (torsades de pointes), обратимая ототоксичность и шум в ушах при быстром введении.',
            anchor: 'sec-ae',
          },
        ],
      },
      {
        type: 'dosage',
        title: 'Способ применения и дозы',
        chunks: [
          {
            text: 'Взрослым внутрь по 500 мг 2 раза в сутки в течение 7 дней. Детям старше 6 лет назначают 15 мг/кг/сут в 2 приёма.',
            anchor: 'sec-dose',
          },
        ],
      },
    ]);

    expect(result.cardiotoxicity.level).toBe('contraindicated');
    expect(result.cardiotoxicity.mentions.length).toBeGreaterThanOrEqual(2);
    expect(result.ototoxicity.level).toBe('contraindicated');
    expect(result.ototoxicity.mentions.length).toBeGreaterThanOrEqual(2);

    expect(result.permittedAge.status).toBe('allowed');
    expect(result.permittedAge.badgeLabel).toBe('С 6 л');
    expect(result.permittedAge.summary).toContain('с 6 лет');
    expect(result.permittedAge.minAgeDays).toBeGreaterThan(2000);

    expect(result.regimens.length).toBeGreaterThanOrEqual(2);
    expect(result.regimens.some((item) => item.cohort === 'adult' && item.route === 'Внутрь')).toBe(
      true,
    );
    expect(result.regimens.some((item) => item.cohort === 'child')).toBe(true);
  });

  it('marks drugs contraindicated up to 18 years as adult-only (18+)', () => {
    const result = extractDrugClinicalSignals([
      {
        type: 'contraindications',
        title: 'Противопоказания',
        chunks: [
          {
            text: 'Детский возраст до 18 лет (эффективность и безопасность не установлены).',
            anchor: 'c1',
          },
        ],
      },
    ]);

    expect(result.permittedAge.status).toBe('adult-only');
    expect(result.permittedAge.badgeLabel).toBe('18+');
  });

  it('marks drugs allowed from birth cleanly', () => {
    const result = extractDrugClinicalSignals([
      {
        type: 'dosage',
        title: 'Способ применения и дозы',
        chunks: [
          {
            text: 'Новорождённым и детям с рождения назначают внутрь по 10 мг/кг 3 раза в сутки.',
            anchor: 'd1',
          },
        ],
      },
    ]);

    expect(result.permittedAge.status).toBe('allowed');
    expect(result.permittedAge.badgeLabel).toBe('С 0 л');
    expect(result.permittedAge.summary).toContain('с рождения');
    expect(result.permittedAge.minAgeDays).toBe(0);
  });

  it('treats negated age ranges in dosage section («не следует применять у детей в возрасте от 0 до 7 лет») as permitted from 7 years, not 0', () => {
    const result = extractDrugClinicalSignals([
      {
        type: 'dosage',
        title: 'Способ применения и дозы',
        chunks: [
          {
            text: 'Не следует применять у детей в возрасте от 0 до 7 лет. У детей старше 7 лет применяют при пролактиноме по 1,25 мг 2–3 раза в сутки.',
            anchor: 'd-bromo',
          },
        ],
      },
    ]);

    expect(result.permittedAge.badgeLabel).toBe('С 7 л');
    expect(result.permittedAge.minAgeDays).toBeGreaterThan(2500);
  });
});
