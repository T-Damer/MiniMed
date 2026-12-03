import { describe, expect, it } from 'vitest';
import {
  createComparisonIndex,
  createComparisonIndexSliced,
  parseComparisonIndex,
  parseComparisonIndexSliced,
  ROW_MASK,
  SECTION_BITS,
} from '@/features/drug-comparison/comparison-index';
import {
  type ComparisonBuildCard,
  type ComparisonBuildDocument,
  companyKey,
  createComparisonBuilder,
  normalizeStrength,
  registryFacts,
  sectionMask,
} from './comparison-build';

const normalizeRegistration = (value: string): string => value.replace(/\s+/gu, '').toLowerCase();

describe('registryFacts', () => {
  it('reads forms, strengths, ЖНВЛП flags and the counts of an ЕСКЛП card', () => {
    const facts = registryFacts(
      {
        smnnNodes: [
          {
            dosageForm: 'ТАБЛЕТКИ',
            strength: '200.0мг',
            essentialDrug: true,
            pharmacotherapeuticGroup: 'НПВП',
            tradeNames: [{ tradeName: 'Нурофен®', registrationNumber: 'ЛП-1' }],
            klpPositions: [
              {
                tradeName: 'Нурофен',
                registrationNumber: 'ЛП-1',
                manufacturer: 'ООО "Ромашка"',
                holder: 'АО Ромашка',
              },
              { tradeName: 'Ибупрофен', registrationNumber: 'ЛП-2', manufacturer: 'Ромашка Ltd.' },
            ],
          },
          { dosageForm: 'ТАБЛЕТКИ', strength: '400 мг', essentialDrug: false },
        ],
      },
      normalizeRegistration,
    );
    const tablets = facts.forms.get('таблетки');
    expect([...(tablets?.strengths ?? [])]).toEqual(['200 мг', '400 мг']);
    expect(tablets?.essential).toBe(3);
    expect(facts.registrations.size).toBe(2);
    expect(facts.tradeNames.size).toBe(2);
    expect(facts.manufacturers.size).toBe(1);
    expect([...facts.groups]).toEqual(['НПВП']);
  });

  it('normalises strengths and company names', () => {
    expect(normalizeStrength('1.0мг/мл')).toBe('1 мг/мл');
    expect(normalizeStrength('0.5 г')).toBe('0,5 г');
    expect(normalizeStrength('~')).toBeNull();
    expect(companyKey('ООО «Ромашка», Россия')).toBe(companyKey('Ромашка ООО россия'));
  });

  it('never carries the registry placeholder «1.0» or «НЕ УКАЗАНО» into a strength (DOSE1)', () => {
    // The raw strengths of QA 0.6.60 item 4, as an older module stored them.
    expect(normalizeStrength('1.0325 мг+10 мг+20 мг')).toBe('325 мг + 10 мг + 20 мг');
    expect(normalizeStrength('1.0 650 мг+10 мг+20 мг')).toBe('650 мг + 10 мг + 20 мг');
    expect(normalizeStrength('1.0250 мг+65 мг+250 мг')).toBe('250 мг + 65 мг + 250 мг');
    expect(normalizeStrength('1.01.42 мг+18.26 мг+20 мг/мл')).toBe('1,42 мг + 18,26 мг + 20 мг/мл');
    expect(normalizeStrength('1.025 мг+1 мг+0.4 мг/мл')).toBe('25 мг + 1 мг + 0,4 мг/мл');
    // A real 1 mg dosage keeps its quantity.
    expect(normalizeStrength('1.0 мг')).toBe('1 мг');
    expect(normalizeStrength('1.0~')).toBeNull();
    expect(normalizeStrength('1.0 ~')).toBeNull();
    expect(normalizeStrength('НЕ УКАЗАНО')).toBeNull();
  });
});

const facts = registryFacts(
  {
    smnnNodes: [
      {
        dosageForm: 'таблетки',
        strength: '200 мг',
        klpPositions: [{ registrationNumber: 'ЛП-1' }],
      },
    ],
  },
  normalizeRegistration,
);
const card = (id: string, name: string, keys: readonly string[]): ComparisonBuildCard => ({
  id: `esklp.mnn.${id}`,
  name,
  synonyms: [],
  components: [],
  atcCodes: ['M01AE01'],
  registrationKeys: keys,
  facts,
});
const document = (
  id: string,
  registrationKeys: readonly string[],
  types: readonly string[],
): ComparisonBuildDocument => ({
  id,
  kind: 'national-instruction',
  sourceClass: 'grls',
  tradeName: 'Нурофен',
  inn: null,
  dosageForm: 'Таблетки',
  registrationKeys,
  sections: types.map((type) => ({ type, title: type, hasText: true })),
});

describe('createComparisonBuilder', () => {
  it('maps documents to cards by registration, masks their sections and builds a valid asset', () => {
    const builder = createComparisonBuilder({
      cards: [
        card('ибупрофен', 'ИБУПРОФЕН', ['лп-1']),
        card('парацетамол', 'ПАРАЦЕТАМОЛ', ['лп-2']),
      ],
      register: new Map([
        ['лп-1', 'rx' as const],
        ['лп-2', 'otc' as const],
      ]),
      editions: { esklp: '2026-08-28', grls: '02.10.2026' },
    });
    builder.addModule({ id: 'm', version: '1', sha256: 'sha256:x' }, [
      document(
        'd1',
        ['лп-1'],
        [
          'indications',
          'contraindications',
          'dosage',
          'adverse-effects',
          'special-instructions',
          'overdose',
        ],
      ),
      document('d2', ['лп-2'], ['indications']),
      document('d3', ['лп-404'], ['indications']),
    ]);
    const { asset, report } = builder.finish();
    expect(report.summary).toMatchObject({
      documents: 3,
      documentsWithoutCard: 1,
      documentsIndexed: 2,
    });
    expect(asset.documents['d1']?.y).toBe(ROW_MASK);
    expect(asset.documents['d2']?.y).toBe(SECTION_BITS.indications);
    expect(asset.cards[0]?.x).toEqual([1, 0, 0, 0]);
    expect(asset.cards[1]?.x).toEqual([0, 1, 0, 0]);
    // The asset survives its own validation at the package boundary.
    expect(parseComparisonIndex(JSON.parse(JSON.stringify(asset))).cards).toHaveLength(2);
    expect(report.top200.withInstruction).toBe(2);
    expect(report.top200.allSixRowsInBestInstruction).toBe(1);
  });

  it('keeps the registry stub and the consensus code of a card side by side (ATC3)', () => {
    const builder = createComparisonBuilder({
      // `build-drug-comparison.ts` passes `atcCodes` followed by `atcConsensusCodes`
      cards: [{ ...card('умифеновир', 'УМИФЕНОВИР', ['лп-1']), atcCodes: ['L03AX', 'J05AX13'] }],
      register: new Map([['лп-1', 'rx' as const]]),
      editions: { esklp: '2026-08-28', grls: '02.10.2026' },
    });
    builder.addModule({ id: 'm', version: '1', sha256: 'sha256:x' }, [
      document('d1', ['лп-1'], ['indications']),
    ]);
    const { asset } = builder.finish();
    expect(asset.cards[0]?.a).toEqual(['J05AX13', 'L03AX']);
    // No agreed pair was given: the card has none.
    expect(asset.cards[0]?.q).toBeUndefined();
  });

  it('records which code is the agreed one beside the registry stub (ATC5)', () => {
    const builder = createComparisonBuilder({
      cards: [
        {
          ...card('умифеновир', 'УМИФЕНОВИР', ['лп-1']),
          atcCodes: ['L03AX', 'J05AX13'],
          atcAgreed: [{ code: 'J05AX13', registry: 'L03AX' }],
        },
      ],
      register: new Map([['лп-1', 'rx' as const]]),
      editions: { esklp: '2026-08-28', grls: '02.10.2026' },
    });
    builder.addModule({ id: 'm', version: '1', sha256: 'sha256:x' }, [
      document('d1', ['лп-1'], ['indications']),
    ]);
    const { asset } = builder.finish();
    expect(asset.cards[0]?.q).toEqual([['J05AX13', 'L03AX']]);
    // The pair survives the validation at the package boundary; a malformed pair does not.
    expect(parseComparisonIndex(JSON.parse(JSON.stringify(asset))).cards[0]?.q).toEqual([
      ['J05AX13', 'L03AX'],
    ]);
    const broken = JSON.parse(JSON.stringify(asset));
    broken.cards[0].q = [['J05AX13']];
    expect(() => parseComparisonIndex(broken)).toThrow(/agreed ATC codes/u);
  });

  it('marks the pharmacotherapeutic group and dispensing lines only on the matching titles', () => {
    expect(
      sectionMask([
        { type: 'pharmacology', title: 'Фармакотерапевтическая группа', hasText: true },
        { type: 'dispensing', title: 'Условия отпуска', hasText: true },
      ]),
    ).toBe(SECTION_BITS.group | SECTION_BITS.dispensing);
    expect(sectionMask([{ type: 'pharmacology', title: 'Фармакодинамика', hasText: true }])).toBe(
      0,
    );
    expect(sectionMask([{ type: 'dosage', title: 'Дозы', hasText: false }])).toBe(0);
  });
});

describe('parseComparisonIndex', () => {
  it('keeps the real bundled index identical across sliced and synchronous loaders', async () => {
    const { default: raw } = await import('@/features/drug-comparison/data/comparison-index.json');
    const parsed = parseComparisonIndex(raw);
    expect(await parseComparisonIndexSliced(raw)).toEqual(parsed);
    expect(await createComparisonIndexSliced(parsed)).toEqual(createComparisonIndex(parsed));
  });
  it('rejects a malformed asset instead of reading it as empty', () => {
    expect(() => parseComparisonIndex(null)).toThrow(/not an object/u);
    expect(() => parseComparisonIndex({ schemaVersion: 99 })).toThrow(/schema version/u);
  });
});
