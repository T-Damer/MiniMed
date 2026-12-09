import { describe, expect, it } from 'vitest';

import { segmentBriefText } from '@/features/medications/codebook/brief-linked-text';

describe('segmentBriefText', () => {
  it('links syndromes, English ICU abbreviations, and Russian ALL-CAPS abbreviations', () => {
    const tokens = segmentBriefText(
      'При CMV установить дыхательный объем и контролировать ЭКГ (Злокачественный нейролептический синдром)',
    );
    const terms = tokens.filter((t) => t.kind === 'term').map((t) => t.value);
    expect(terms).toContain('CMV');
    expect(terms).toContain('ЭКГ');
    expect(terms).toContain('Злокачественный нейролептический синдром');
  });

  it('never falsely links ordinary Russian word «Ваш» while linking ALL-CAPS «ВАШ»', () => {
    const plain = segmentBriefText('Ваш врач оценит состояние пациента');
    expect(plain.some((t) => t.value === 'Ваш' && t.kind !== 'text')).toBe(false);

    const upper = segmentBriefText('Оценка боли по шкале ВАШ');
    expect(upper.some((t) => t.value === 'ВАШ' && t.kind !== 'text')).toBe(true);
  });
});
