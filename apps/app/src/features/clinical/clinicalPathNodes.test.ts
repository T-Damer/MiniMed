import { describe, expect, it } from 'vitest';
import { buildKrCarePath, carePathDisplayText } from '@/features/clinical/clinicalPathNodes';

describe('clinical pathway branches', () => {
  it('explains off-label markers and leaves numeric references and hashes intact', () => {
    expect(carePathDisplayText('Рекомендуется # рисперидон [31]')).toBe(
      'Рекомендуется (вне инструкции) рисперидон [31]',
    );
    expect(carePathDisplayText('#препарат, #12, C#')).toBe('(вне инструкции) препарат, #12, C#');
  });
  const section = {
    stage: 'treatment' as const,
    sectionId: 'section',
    sourceTitle: 'Лечение',
    paragraphs: [],
  };
  const point = (topic: string, condition?: string) => ({
    text: [topic, condition].join(' '),
    quote: [topic, condition].join(' '),
    mapCaption: topic,
    ...(condition && { mapCondition: condition }),
  });

  it('keeps choices under their source condition and leaves other topics independent', () => {
    const points = [
      point('Общий порядок'),
      point('Наблюдение', 'При условии А'),
      point('Наблюдение', 'При условии Б'),
      point('Контроль', 'При условии А'),
    ];
    const path = buildKrCarePath({
      schemeSections: [{ ...section, points: [...points, point('Общий порядок')] }],
      treatmentLines: [],
    });
    expect(path[0]?.groups.map((g) => [g.condition, g.nodes.map((node) => node.label)])).toEqual([
      ['При условии А', ['Наблюдение', 'Контроль']],
      ['При условии Б', ['Наблюдение']],
      [undefined, ['Общий порядок']],
    ]);
    expect(path[0]?.groups.flatMap((g) => g.nodes.flatMap((n) => n.statements))).toHaveLength(4);
  });

  it('omits a classification pointer when the source contains no diagram item', () => {
    const path = buildKrCarePath({
      schemeSections: [
        {
          ...section,
          stage: 'classification',
          points: [point('Классификация подробно приведена в исходном разделе КР.')].map(
            (entry) => ({ ...entry, text: entry.text.trim() }),
          ),
        },
      ],
      treatmentLines: [],
    });
    expect(path).toEqual([]);
  });

  it('requires evidence for extra lines when the edition contains prepared labels', () => {
    const path = buildKrCarePath({
      schemeSections: [{ ...section, points: [point('Осмотр')] }],
      treatmentLines: [
        {
          line: 'other',
          drugs: [],
          sectionId: 'section',
          summary: 'Без цитаты',
          mapCaption: 'Пример',
        },
      ],
    });
    expect(path[0]?.groups).toHaveLength(1);
  });
});
