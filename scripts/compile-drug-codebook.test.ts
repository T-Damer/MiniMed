import { describe, expect, it } from 'bun:test';
import {
  cleanEffectLabel,
  cleanTargetZone,
  extractInstructionSectionBody,
  extractPharmacodynamicsSection,
  extractSectionClauses,
  extractSourceConfirmedEffectTargets,
  fullInstructionSection,
  hasUnclosedParen,
  isIngredientLabel,
  matchReceptorIds,
  repairClippedCodebookText,
} from 'scripts/compile-drug-codebook';

describe('matchReceptorIds', () => {
  it('excludes stray ingredient labels, preserving biochemical targets and longer labels', () => {
    expect(isIngredientLabel(' Амлодипин ')).toBe(true);
    expect(isIngredientLabel('индапамид')).toBe(true);
    expect(isIngredientLabel('Антитромбин III')).toBe(false);
    expect(isIngredientLabel('Кальциевые каналы')).toBe(false);
  });
  it('handles Cyrillic boundaries, Cyrillic abbreviations, and OCR variants', () => {
    expect(matchReceptorIds('АПФ')).toEqual(['R_ACE']);
    expect(matchReceptorIds('Фактор Ха')).toEqual(['R_FXA']);
    expect(matchReceptorIds('5НТ3-рецепторы')).toEqual(['R_5HT3']);
    expect(matchReceptorIds('β₂-адренорецепторы')).toEqual(['R_BETA2']);
    expect(matchReceptorIds('бетаг-адренорецепторы')).toEqual([]);
    expect(matchReceptorIds('дофаминовые D3-рецепторы')).toEqual([]);
    expect(matchReceptorIds('κ-опиоидные рецепторы')).toEqual([]);
    expect(matchReceptorIds('α2δ-субъединица кальциевого канала')).toEqual([]);
    expect(matchReceptorIds('антитромбин')).toEqual([]);
    expect(matchReceptorIds('P2Y12 рецептор тромбоцитов')).toEqual(['R_P2Y12']);
    expect(matchReceptorIds('5-HT (серотонин)', 'обратный захват в нейронах')).toEqual(['R_SERT']);
    expect(
      matchReceptorIds(
        'система транспорта ионов натрия, калия, хлора',
        'толстый сегмент восходящего колена петли Генле',
      ),
    ).toEqual(['R_NKCC2']);
    expect(matchReceptorIds('Натрийзависимый переносчик глюкозы 2')).toEqual(['R_SGLT2']);
  });

  it('distinguishes nicotinic vs muscarinic cholinergic targets and preserves dual COX targets', () => {
    expect(matchReceptorIds('н-холинорецепторы вегетативных ганглиев')).toEqual(['R_N_CHOL']);
    expect(matchReceptorIds('м-холинорецепторы гладкой мускулатуры бронхов')).toEqual(['R_M_CHOL']);
    expect(matchReceptorIds('ЦОГ-1 и ЦОГ-2')).toEqual(['R_COX1', 'R_COX2']);
    expect(matchReceptorIds('ЦОГ')).toEqual(['R_COX']);
    expect(matchReceptorIds('подавление овуляции')).toEqual([]);
  });
});

describe('repairClippedCodebookText', () => {
  it('drops unfinished warnings when the instruction cannot supply the continuation', () => {
    for (const text of [
      'Длительное лечение — не рекомендуется одновременное назы',
      'Управление транспортными средствами и механизмами в перв',
      'Длительное лечение — не принимать одновременно с другими',
    ]) {
      expect(repairClippedCodebookText(text, 'test.doc', null)).toBeNull();
    }
  });
  it('repairs nested unclosed parens from source and never leaves outer paren open', () => {
    const source =
      'Если у Вас экзема (покраснение и высыпания в виде маленьких пузырьков с жидкостью (экзема)), не применяйте препарат.';
    expect(
      repairClippedCodebookText(
        'экзема (покраснение и высыпания в виде маленьких пузырь',
        'test.doc',
        source,
      ),
    ).toBe('экзема (покраснение и высыпания в виде маленьких пузырьков с жидкостью (экзема))');

    const stripped = repairClippedCodebookText(
      'Дисбактериоз и его проявления (диарея («понос»), запор, мете',
      'test.doc',
      null,
    );
    expect(stripped).toBeNull();
    expect(stripped ? hasUnclosedParen(stripped) : false).toBe(false);
  });

  it('repairs or strips ellipses, LLM truncation markers, and orphan closing parens', () => {
    const source =
      'Препараты для лечения рака молочной железы (лапатиниб, рибоциклиб) усиливают риск токсичности.';
    expect(
      repairClippedCodebookText(
        'Препараты для лечения рака молочной железы (лапатиниб, риб...)',
        'test.doc',
        source,
      ),
    ).toBe('Препараты для лечения рака молочной железы (лапатиниб, рибоциклиб)');

    expect(
      repairClippedCodebookText(
        'Состояния, известные как генетически обу... (обрыв',
        'test.doc',
        null,
      ),
    ).toBeNull();
    expect(
      repairClippedCodebookText('побочные действия зависят от дозы; при ... (', 'test.doc', null),
    ).toBe('побочные действия зависят от дозы');
    expect(repairClippedCodebookText('Антиагреганты и другие)', 'test.doc', null)).toBeNull();
    expect(
      repairClippedCodebookText(
        ') Повышенная индивидуальная чувствительность к препарату',
        'test.doc',
        null,
      ),
    ).toBe('Повышенная индивидуальная чувствительность к препарату');
  });

  it('preserves meaningful single-word diagnoses/symptoms while dropping clipped stubs and schema leaks', () => {
    const source = 'Возможны зуд, сыпь, акне, ринит, кома, миоз; препарат содержит этанол.';
    for (const term of [
      'Зуд',
      'Шок',
      'Боль',
      'Акне',
      'Сыпь',
      'Ринит',
      'Кома',
      'Миоз',
      'ХОБЛ',
      'Этанол',
    ]) {
      expect(repairClippedCodebookText(term, 'test.doc', source)).toBe(term);
    }

    for (const junk of [
      'Ности',
      'Ение',
      'Арее',
      'Фект',
      'Ците',
      'Фари',
      'Алле',
      'Врача',
      'Недель',
      'Caution_in',
      'Doc_flaws',
      'Stages',
      'high',
      'ЦО',
      'Повыше...',
    ]) {
      expect(repairClippedCodebookText(junk, 'test.doc', source)).toBeNull();
    }
  });

  it('repairs single clipped words from source only when unambiguous', () => {
    const source = 'Препарат ингибирует активность протромбиназы и карбоангидразы.';
    expect(repairClippedCodebookText('карбоангид', 'test.doc', source)).toBe('карбоангидразы');
    expect(repairClippedCodebookText('протромбиназ', 'test.doc', source)).toBe('протромбиназы');
  });
});

describe('cleanTargetZone and cleanEffectLabel', () => {
  it('repairs clipped zones/effects from PD text, localizes English leaks, and drops noise', () => {
    const pd =
      'Фуросемид блокирует систему транспорта ионов натрия, калия, хлора в толстом сегменте восходящего колена петли Генле. ' +
      'Метформин повышает чувствительность периферических рецепторов к инсулину; отмечается задержка всасывания глюкозы в кишечнике.';

    expect(cleanTargetZone('толстый сегмент восходящего колена петли Ген', 'test.doc', pd)).toBe(
      'толстый сегмент восходящего колена петли Генле',
    );
    expect(cleanTargetZone('CNS', 'test.doc', null)).toBe('ЦНС');
    expect(cleanTargetZone('high', 'test.doc', null)).toBeNull();
    expect(cleanTargetZone('?', 'test.doc', null)).toBeNull();

    expect(cleanEffectLabel('повышение чувствительности к инсули', 'test.doc', pd)).toBe(
      'повышение чувствительности к инсулину',
    );
    expect(cleanEffectLabel('задержка в', 'test.doc', pd)).toBe(
      'задержка всасывания глюкозы в кишечнике',
    );
    expect(cleanEffectLabel('analgesic', 'test.doc', null)).toBe('Анальгетический');
    expect(cleanEffectLabel('doc_flaws', 'test.doc', null)).toBeNull();
  });
});

describe('extractInstructionSectionBody, extractSectionClauses, and fullInstructionSection', () => {
  it('supports numbered headings and splits long sections into balanced clauses', () => {
    const md = [
      '---',
      'id: drug.rf.test.instruction',
      '---',
      '# 4.1. Показания к применению',
      '• Шизофрения (острые и хронические психозы);',
      '• Биполярное аффективное расстройство...',
      '# 4.3. Противопоказания',
      'Гиперчувствительность к компонентам.',
    ].join('\n');

    const body = extractInstructionSectionBody(
      'drug.rf.test.instruction',
      /^(?:\d+(?:\.\d+)?\.?\s*)?Показания(?:\s+к\s+применению)?(?:\s*[:\n]|$)/iu,
      md,
    );
    expect(body).toBeDefined();
    const clauses = extractSectionClauses(body ?? '');
    expect(clauses).toEqual(['Шизофрения (острые и хронические психозы)']);

    const recovered = fullInstructionSection(
      {
        doc_id: 'drug.rf.test.instruction',
        tier: 1,
        data: { indications: ['Шизофрения (острые и хроничес'] },
      },
      'indications',
      /^(?:\d+(?:\.\d+)?\.?\s*)?Показания(?:\s+к\s+применению)?(?:\s*[:\n]|$)/iu,
      md,
    );
    expect(recovered).toContain('Шизофрения');
  });
});

describe('extractPharmacodynamicsSection and extractSourceConfirmedEffectTargets', () => {
  it('extracts confirmed direct links per causal clause without cross-contaminating other targets', () => {
    const md = [
      '# 5.1. Фармакодинамические свойства',
      'Седативное действие обусловлено блокадой α1-адренорецепторов ретикулярной формации ствола головного мозга; ' +
        'противорвотное действие - блокадой дофаминовых D2-рецепторов триггерной зоны рвотного центра; ' +
        'антипсихотическое действие обусловлено блокадой D2- и 5-HT2A-рецепторов.',
    ].join('\n');

    const pdText = extractPharmacodynamicsSection('test.doc', md);
    expect(pdText).toBeTruthy();

    const links = extractSourceConfirmedEffectTargets({
      pdText,
      targets: [
        { rid: 'R_ALPHA1', rawTarget: 'α1-адренорецепторы' },
        { rid: 'R_D2', rawTarget: 'D2-рецепторы' },
        { rid: 'R_5HT2A', rawTarget: '5-HT2A-рецепторы' },
      ],
      effects: ['седативный', 'противорвотный', 'антипсихотический'],
    });

    expect([...(links.get('седативный') ?? [])]).toEqual(['R_ALPHA1']);
    expect([...(links.get('противорвотный') ?? [])]).toEqual(['R_D2']);
    expect([...(links.get('антипсихотический') ?? [])].toSorted()).toEqual(['R_5HT2A', 'R_D2']);
  });

  it('handles explicit anaphoric links and guards against local target negation', () => {
    const md = [
      '# Фармакодинамика',
      'Обладает снотворным и седативным действием. ' +
        'Эти эффекты связаны со специфическим агонистическим действием на омега-рецепторы комплекса ГАМК-А. ' +
        'Благодаря селективному угнетению захвата 5-HT, препарат не обладает сродством к мускариновым и гистаминовым Н1-рецепторам и оказывает антидепрессивный эффект.',
    ].join('\n');

    const pdText = extractPharmacodynamicsSection('test.doc', md);
    const links = extractSourceConfirmedEffectTargets({
      pdText,
      targets: [
        { rid: 'R_GABA_A', rawTarget: 'ГАМК-А рецепторы' },
        { rid: 'R_SERT', rawTarget: 'SERT' },
        { rid: 'R_M_CHOL', rawTarget: 'М-холинорецепторы' },
        { rid: 'R_H1', rawTarget: 'H1-рецепторы' },
      ],
      effects: ['снотворный', 'седативный', 'антидепрессивный'],
    });

    expect([...(links.get('снотворный') ?? [])]).toEqual(['R_GABA_A']);
    expect([...(links.get('седативный') ?? [])]).toEqual(['R_GABA_A']);
    expect([...(links.get('антидепрессивный') ?? [])]).toEqual(['R_SERT']);
  });

  it('never guesses links by mere proximity or multi-target × multi-effect lists', () => {
    const md = [
      '# Фармакодинамика',
      'Ингибирует обратный захват норадреналина и серотонина. ' +
        'Оказывает антидепрессивное, седативное и анксиолитическое действие. ' +
        'Блокирует D2-, H1- и α1-рецепторы, оказывает антипсихотический, седативный и гипотензивный эффекты.',
    ].join('\n');

    const pdText = extractPharmacodynamicsSection('test.doc', md);
    const links = extractSourceConfirmedEffectTargets({
      pdText,
      targets: [
        { rid: 'R_SERT', rawTarget: 'SERT' },
        { rid: 'R_NET', rawTarget: 'NET' },
        { rid: 'R_D2', rawTarget: 'D2' },
        { rid: 'R_H1', rawTarget: 'H1' },
        { rid: 'R_ALPHA1', rawTarget: 'α1' },
      ],
      effects: [
        'антидепрессивный',
        'седативный',
        'анксиолитический',
        'антипсихотический',
        'гипотензивный',
      ],
    });

    expect(links.size).toBe(0);
  });
});

it('keeps a range, a parenthetical qualifier and a long complete item intact', () => {
  const item = 'Доза 5 - 10 мг (группа А; группа Б)';
  const long = 'Критерии '.repeat(45).trim();
  expect(extractSectionClauses(item + '; ' + long)).toEqual([item, long]);
  expect(repairClippedCodebookText('Гипертензия (кроме', '', null)).toBeNull();
  expect(repairClippedCodebookText('протромбин…', '', 'протромбиназы и протромбиназа')).toBeNull();
});

it('does not transfer effects to a different target or a more specific subtype', () => {
  for (const [rid, rawTarget, other] of [
    ['R_FIIA', 'тромбин', 'антитромбина'],
    ['R_ALPHA2', 'α2-адренорецепторы', 'α2δ-субъединицы'],
    ['R_ALPHA1', 'α1-адренорецепторы', 'α-адренорецепторов'],
    ['R_COX', 'ЦОГ', 'ЦОГ-2'],
    ['R_GABA_A', 'ГАМК-А', 'ГАМК-омега'],
    ['R_D2', 'дофаминовые рецепторы', 'дофаминовых D3-рецепторов'],
  ] as const) {
    const links = extractSourceConfirmedEffectTargets({
      pdText: 'Седативное действие обусловлено блокадой ' + other + '.',
      targets: [{ rid, rawTarget }],
      effects: ['седативный'],
    });
    expect(links.size).toBe(0);
  }
});
