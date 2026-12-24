import type { AliasRecord } from '@localmed/domain';
import { normalizeSurfaceText } from '@localmed/search-lexical';

export interface ColloquialSingleDrugEntry {
  readonly id: string;
  readonly alias: string;
  readonly canonicalTerm: string;
}

/**
 * Unambiguous Russian colloquial medication names mapped 1:1 to verified official ЕСКЛП МНН
 * titles present in the core catalog. Informal multi-ingredient mixtures without a single
 * standardized composition are intentionally excluded here and handled by {@link matchInformalMixtureQuery}.
 */
export const COLLOQUIAL_SINGLE_DRUG_ALIASES: readonly ColloquialSingleDrugEntry[] = [
  { id: 'colloquial.magnesia.1', alias: 'магнезия', canonicalTerm: 'МАГНИЯ СУЛЬФАТ' },
  { id: 'colloquial.magnesia.2', alias: 'магнезии', canonicalTerm: 'МАГНИЯ СУЛЬФАТ' },
  { id: 'colloquial.magnesia.3', alias: 'магнезией', canonicalTerm: 'МАГНИЯ СУЛЬФАТ' },
  { id: 'colloquial.saline.1', alias: 'физраствор', canonicalTerm: 'НАТРИЯ ХЛОРИД' },
  { id: 'colloquial.saline.2', alias: 'физраствора', canonicalTerm: 'НАТРИЯ ХЛОРИД' },
  { id: 'colloquial.saline.3', alias: 'физраствором', canonicalTerm: 'НАТРИЯ ХЛОРИД' },
  { id: 'colloquial.saline.4', alias: 'физ раствор', canonicalTerm: 'НАТРИЯ ХЛОРИД' },
  { id: 'colloquial.saline.5', alias: 'физиологический раствор', canonicalTerm: 'НАТРИЯ ХЛОРИД' },
  { id: 'colloquial.zelenka.1', alias: 'зеленка', canonicalTerm: 'БРИЛЛИАНТОВЫЙ ЗЕЛЕНЫЙ' },
  { id: 'colloquial.zelenka.2', alias: 'зеленки', canonicalTerm: 'БРИЛЛИАНТОВЫЙ ЗЕЛЕНЫЙ' },
  { id: 'colloquial.zelenka.3', alias: 'зеленкой', canonicalTerm: 'БРИЛЛИАНТОВЫЙ ЗЕЛЕНЫЙ' },
  { id: 'colloquial.permanganate.1', alias: 'марганцовка', canonicalTerm: 'КАЛИЯ ПЕРМАНГАНАТ' },
  { id: 'colloquial.permanganate.2', alias: 'марганцовки', canonicalTerm: 'КАЛИЯ ПЕРМАНГАНАТ' },
  { id: 'colloquial.permanganate.3', alias: 'марганцовкой', canonicalTerm: 'КАЛИЯ ПЕРМАНГАНАТ' },
  { id: 'colloquial.peroxide.2', alias: 'перекись водорода', canonicalTerm: 'ВОДОРОДА ПЕРОКСИД' },
  { id: 'colloquial.ammonia.2', alias: 'нашатырный спирт', canonicalTerm: 'АММИАК' },
  { id: 'colloquial.noshpa.1', alias: 'ношпа', canonicalTerm: 'ДРОТАВЕРИН' },
  { id: 'colloquial.noshpa.2', alias: 'ношпы', canonicalTerm: 'ДРОТАВЕРИН' },
  { id: 'colloquial.soda.1', alias: 'пищевая сода', canonicalTerm: 'НАТРИЯ ГИДРОКАРБОНАТ' },
  { id: 'colloquial.soda.2', alias: 'сода пищевая', canonicalTerm: 'НАТРИЯ ГИДРОКАРБОНАТ' },
  { id: 'colloquial.vitc.1', alias: 'витамин с', canonicalTerm: 'АСКОРБИНОВАЯ КИСЛОТА' },
  { id: 'colloquial.vitc.2', alias: 'витамин ц', canonicalTerm: 'АСКОРБИНОВАЯ КИСЛОТА' },
  { id: 'colloquial.vitd.2', alias: 'витамин д3', canonicalTerm: 'КОЛЕКАЛЬЦИФЕРОЛ' },
  { id: 'colloquial.vitd.4', alias: 'витамин d3', canonicalTerm: 'КОЛЕКАЛЬЦИФЕРОЛ' },
  { id: 'colloquial.vitb1.1', alias: 'витамин б1', canonicalTerm: 'ТИАМИН' },
  { id: 'colloquial.vitb1.2', alias: 'витамин в1', canonicalTerm: 'ТИАМИН' },
  { id: 'colloquial.vitb1.3', alias: 'витамин b1', canonicalTerm: 'ТИАМИН' },
  { id: 'colloquial.vitb2.1', alias: 'витамин б2', canonicalTerm: 'РИБОФЛАВИН' },
  { id: 'colloquial.vitb2.2', alias: 'витамин в2', canonicalTerm: 'РИБОФЛАВИН' },
  { id: 'colloquial.vitb2.3', alias: 'витамин b2', canonicalTerm: 'РИБОФЛАВИН' },
  { id: 'colloquial.vitb6.1', alias: 'витамин б6', canonicalTerm: 'ПИРИДОКСИН' },
  { id: 'colloquial.vitb6.2', alias: 'витамин в6', canonicalTerm: 'ПИРИДОКСИН' },
  { id: 'colloquial.vitb6.3', alias: 'витамин b6', canonicalTerm: 'ПИРИДОКСИН' },
  { id: 'colloquial.cagluc.1', alias: 'глюконат кальция', canonicalTerm: 'КАЛЬЦИЯ ГЛЮКОНАТ' },
  { id: 'colloquial.cacl.1', alias: 'хлористый кальций', canonicalTerm: 'КАЛЬЦИЯ ХЛОРИД' },
  {
    id: 'colloquial.thiosulfate.2',
    alias: 'тиосульфат натрия',
    canonicalTerm: 'НАТРИЯ ТИОСУЛЬФАТ',
  },
  {
    id: 'colloquial.charcoal.1',
    alias: 'активированный уголь',
    canonicalTerm: 'АКТИВИРОВАННЫЙ УГОЛЬ',
  },
  {
    id: 'colloquial.charcoal.2',
    alias: 'уголь активированный',
    canonicalTerm: 'АКТИВИРОВАННЫЙ УГОЛЬ',
  },
];

const SINGLE_DRUG_BY_ALIAS = new Map<string, string>(
  COLLOQUIAL_SINGLE_DRUG_ALIASES.map((entry) => [
    normalizeSurfaceText(entry.alias),
    entry.canonicalTerm,
  ]),
);

function normalizeColloquialKey(query: string): string {
  return normalizeSurfaceText(query).replace(/\./gu, ' ').replace(/\s+/gu, ' ').trim();
}

/**
 * Resolves an unambiguous colloquial drug name («магнезия», «физраствор», «зелёнка») to its
 * verified official ЕСКЛП МНН title, or undefined when the query is not an exact match.
 */
export function colloquialSingleCanonicalTerm(query: string): string | undefined {
  const key = normalizeColloquialKey(query);
  return key ? SINGLE_DRUG_BY_ALIAS.get(key) : undefined;
}

/** Returns colloquial single-drug AliasRecords not already present in `existingAliases`. */
export function colloquialSingleDrugAliasRecords(
  existingAliases: readonly AliasRecord[],
): readonly AliasRecord[] {
  const present = new Set(existingAliases.map((record) => normalizeSurfaceText(record.alias)));
  return COLLOQUIAL_SINGLE_DRUG_ALIASES.filter(
    (entry) => !present.has(normalizeSurfaceText(entry.alias)),
  ).map((entry) => ({
    id: `alias.${entry.id}`,
    canonicalTerm: entry.canonicalTerm,
    alias: entry.alias,
    category: 'medication',
    weight: 1,
  }));
}

export type InformalMixtureId = 'lytic-mixture' | 'popov-mixture' | 'troychatka';

export const INFORMAL_MIXTURE_BRANCH_LABEL = 'Неофициальное название смеси';

export interface InformalMixtureMatch {
  readonly id: InformalMixtureId;
  readonly label: string;
  readonly branchLabel: string;
  readonly ftsQuery: string;
  readonly terms: readonly string[];
  readonly requiredTermGroups: readonly (readonly string[])[];
  readonly note: string;
  readonly relatedDocumentId?: string;
  readonly relatedDocumentTitle?: string;
}

const INFORMAL_MIXTURES: readonly {
  readonly id: InformalMixtureId;
  readonly pattern: RegExp;
  readonly label: string;
  readonly ftsQuery: string;
  readonly terms: readonly string[];
  readonly requiredTermGroups: readonly (readonly string[])[];
  readonly note: string;
  readonly relatedDocumentId?: string;
  readonly relatedDocumentTitle?: string;
}[] = [
  {
    id: 'lytic-mixture',
    pattern:
      /^(?:литическ(?:ая|ой|ую|ие|их|им|ими)\s+(?:смес(?:ь|и|ью|ей|ям|ях)|коктейл(?:ь|я|ю|ем|е))|литичк(?:а|и|у|е|ой)|литик)$/iu,
    label: 'Литическая смесь',
    ftsQuery: '("литическ"* AND ("смес"* OR "коктейл"*))',
    terms: ['литическ', 'смес', 'коктейл'],
    requiredTermGroups: [['литическ'], ['смес', 'коктейл']],
    note: 'Под этим названием встречаются разные сочетания препаратов. Состав уточняйте по источнику.',
    relatedDocumentId: 'kr.rf.25_3',
    relatedDocumentTitle: 'Острая респираторная вирусная инфекция (ОРВИ)',
  },
  {
    id: 'popov-mixture',
    pattern:
      /^(?:(?:смес(?:ь|и|ью)|жидкост(?:ь|и|ью)|коктейл(?:ь|я|ем)|раствор(?:а|ом)?)\s+попова)$/iu,
    label: 'Смесь Попова',
    ftsQuery: '(("смес"* OR "жидкост"* OR "коктейл"* OR "раствор"*) AND "попов"*)',
    terms: ['смес', 'жидкост', 'коктейл', 'раствор', 'попов'],
    requiredTermGroups: [['попов'], ['смес', 'жидкост', 'коктейл', 'раствор']],
    note: 'Состав и дозы уточняйте по первоисточнику.',
  },
  {
    id: 'troychatka',
    pattern: /^(?:тройчатк(?:а|и|у|е|ой))$/iu,
    label: 'Тройчатка',
    ftsQuery: '"тройчатк"*',
    terms: ['тройчатк'],
    requiredTermGroups: [['тройчатк']],
    note: 'Название неоднозначно. Для поиска отдельного препарата введите МНН или торговое название.',
  },
];

/**
 * Detects informal/non-standardized mixture queries («литическая смесь», «литичка», «смесь Попова»,
 * «тройчатка») so search queries only verified source mentions and never invents an unverified
 * composition or triggers false-positive spelling rewrites.
 */
export function matchInformalMixtureQuery(query: string): InformalMixtureMatch | undefined {
  const normalized = normalizeColloquialKey(query);
  if (!normalized) return undefined;
  const matched = INFORMAL_MIXTURES.find((entry) => entry.pattern.test(normalized));
  if (!matched) return undefined;
  return {
    id: matched.id,
    label: matched.label,
    branchLabel: INFORMAL_MIXTURE_BRANCH_LABEL,
    ftsQuery: matched.ftsQuery,
    terms: matched.terms,
    requiredTermGroups: matched.requiredTermGroups,
    note: matched.note,
    ...(matched.relatedDocumentId ? { relatedDocumentId: matched.relatedDocumentId } : {}),
    ...(matched.relatedDocumentTitle ? { relatedDocumentTitle: matched.relatedDocumentTitle } : {}),
  };
}

/** Ensures every required term group of an informal mixture co-occurs in the candidate text. */
export function matchesInformalMixtureText(
  mixture: Pick<InformalMixtureMatch, 'requiredTermGroups'>,
  text: string,
): boolean {
  const normalized = normalizeSurfaceText(text);
  return mixture.requiredTermGroups.every((group) =>
    group.some((stem) => normalized.includes(stem)),
  );
}
