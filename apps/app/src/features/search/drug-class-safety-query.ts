import type { CompiledDrugCodebookPack, CompiledDrugRecord } from '@localmed/contracts';

export type SafetyConstraintKind = 'pregnancy' | 'lactation' | 'children' | 'renal' | 'hepatic';
export type SafetyQueryPolarity = 'allowed' | 'contraindicated' | 'both';

export interface ParsedDrugClassSafetyQuery {
  readonly classLabel: string;
  readonly atcPrefixes: readonly string[];
  readonly constraint: SafetyConstraintKind;
  readonly constraintLabel: string;
  readonly polarity: SafetyQueryPolarity;
  readonly polarityLabel: string;
}

export interface DrugSafetyEntry {
  readonly slug: string;
  readonly inn: string;
  readonly atc: string;
  readonly note?: string | undefined;
}

export interface EvaluatedDrugClassSafety {
  readonly query: ParsedDrugClassSafetyQuery;
  readonly allowed: readonly DrugSafetyEntry[];
  readonly caution: readonly DrugSafetyEntry[];
  readonly contraindicated: readonly DrugSafetyEntry[];
}

interface ClassRule {
  readonly label: string;
  readonly atcPrefixes: readonly string[];
  readonly stems: readonly string[];
}

const DRUG_CLASS_RULES: readonly ClassRule[] = [
  {
    label: 'Антибиотики',
    atcPrefixes: ['J01'],
    stems: ['антибиотик', 'антибактериальн', 'абт'],
  },
  {
    label: 'Пенициллины',
    atcPrefixes: ['J01C'],
    stems: ['пенициллин'],
  },
  {
    label: 'Цефалоспорины',
    atcPrefixes: ['J01D'],
    stems: ['цефалоспорин'],
  },
  {
    label: 'Макролиды',
    atcPrefixes: ['J01FA'],
    stems: ['макролид'],
  },
  {
    label: 'Фторхинолоны',
    atcPrefixes: ['J01MA'],
    stems: ['фторхинолон', 'хинолон'],
  },
  {
    label: 'Тетрациклины',
    atcPrefixes: ['J01AA'],
    stems: ['тетрациклин'],
  },
  {
    label: 'Аминогликозиды',
    atcPrefixes: ['J01G'],
    stems: ['аминогликозид'],
  },
  {
    label: 'Противогрибковые',
    atcPrefixes: ['J02', 'D01'],
    stems: ['противогрибков', 'антимикотик'],
  },
  {
    label: 'Противовирусные',
    atcPrefixes: ['J05'],
    stems: ['противовирусн'],
  },
  {
    label: 'НПВС',
    atcPrefixes: ['M01A'],
    stems: ['нпвс', 'нпвп', 'нестероидн'],
  },
  {
    label: 'Обезболивающие и жаропонижающие',
    atcPrefixes: ['N02B', 'M01A'],
    stems: ['обезболива', 'анальгетик', 'жаропонижа'],
  },
  {
    label: 'Антигистаминные',
    atcPrefixes: ['R06A'],
    stems: ['антигистамин'],
  },
  {
    label: 'Антигипертензивные',
    atcPrefixes: ['C02', 'C03', 'C07', 'C08', 'C09'],
    stems: ['антигипертензив', 'гипотензив'],
  },
  {
    label: 'Бета-блокаторы',
    atcPrefixes: ['C07'],
    stems: ['бетаблокатор', 'блокатор'],
  },
  {
    label: 'Ингибиторы АПФ',
    atcPrefixes: ['C09A', 'C09B'],
    stems: ['иапф'],
  },
  {
    label: 'Сартаны (БРА)',
    atcPrefixes: ['C09C', 'C09D'],
    stems: ['сартан'],
  },
  {
    label: 'Диуретики',
    atcPrefixes: ['C03'],
    stems: ['диуретик', 'мочегонн'],
  },
  {
    label: 'Статины',
    atcPrefixes: ['C10AA'],
    stems: ['статин'],
  },
  {
    label: 'Антикоагулянты',
    atcPrefixes: ['B01A'],
    stems: ['антикоагулянт'],
  },
  {
    label: 'Антидепрессанты',
    atcPrefixes: ['N06A'],
    stems: ['антидепрессант', 'сиозс'],
  },
  {
    label: 'Антипсихотики',
    atcPrefixes: ['N05A'],
    stems: ['антипсихотик', 'нейролептик'],
  },
  {
    label: 'Бензодиазепины и анксиолитики',
    atcPrefixes: ['N05BA', 'N05CD', 'N03AE'],
    stems: ['бензодиазепин', 'анксиолитик', 'транквилизатор'],
  },
  {
    label: 'Противоэпилептические',
    atcPrefixes: ['N03A'],
    stems: ['противоэпилептич', 'антиконвульсант', 'противосудорож'],
  },
  {
    label: 'Глюкокортикоиды',
    atcPrefixes: ['H02AB'],
    stems: ['глюкокортикоид', 'кортикостероид', 'стероид'],
  },
  {
    label: 'Ингибиторы протонной помпы',
    atcPrefixes: ['A02BC'],
    stems: ['ипп', 'ингибитор'],
  },
  {
    label: 'Противорвотные',
    atcPrefixes: ['A04A'],
    stems: ['противорвотн'],
  },
  {
    label: 'Слабительные',
    atcPrefixes: ['A06A'],
    stems: ['слабительн'],
  },
  {
    label: 'Муколитики и от кашля',
    atcPrefixes: ['R05C'],
    stems: ['муколитик', 'отхаркива'],
  },
  {
    label: 'Сахароснижающие',
    atcPrefixes: ['A10'],
    stems: ['сахароснижа', 'гипогликемич'],
  },
];

interface ConstraintRule {
  readonly kind: SafetyConstraintKind;
  readonly label: string;
  readonly stems: readonly string[];
}

const CONSTRAINT_RULES: readonly ConstraintRule[] = [
  {
    kind: 'pregnancy',
    label: 'при беременности',
    stems: ['беременн', 'гестац', 'триместр'],
  },
  {
    kind: 'lactation',
    label: 'при грудном вскармливании',
    stems: ['лактац', 'гв', 'кормлен', 'кормящ', 'вскармливан'],
  },
  {
    kind: 'children',
    label: 'у детей',
    stems: ['детям', 'детск', 'ребенк', 'детей', 'новорожден', 'грудничк', 'педиатр'],
  },
  {
    kind: 'renal',
    label: 'при болезни почек / ХБП',
    stems: ['почечн', 'почк', 'хбп', 'скф', 'гемодиализ'],
  },
  {
    kind: 'hepatic',
    label: 'при болезни печени',
    stems: ['печеночн', 'печен', 'цирроз', 'гепатит'],
  },
];

const ALLOWED_STEMS = ['можно', 'разрешен', 'безопасн', 'допустим', 'выбор', 'предпочтительн'];
const CONTRA_STEMS = ['нельзя', 'противопоказ', 'запрещ', 'опасн', 'тератоген', 'нежелательн'];

function fold(value: string): string {
  return value.toLocaleLowerCase('ru-RU').replaceAll('ё', 'е');
}

/** Bounded Damerau-Levenshtein edit distance for typo-tolerant Russian clinical query matching. */
function editDistance(a: string, b: string, maxDist: number): number {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > maxDist) return maxDist + 1;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i += 1) {
    const row = dp[i];
    if (row) row[0] = i;
  }
  const firstRow = dp[0];
  for (let j = 0; j <= n; j += 1) {
    if (firstRow) firstRow[j] = j;
  }
  for (let i = 1; i <= m; i += 1) {
    let rowMin = maxDist + 1;
    const row = dp[i];
    const prevRow = dp[i - 1];
    const prev2Row = dp[i - 2];
    if (!row || !prevRow) continue;
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        (prevRow[j] ?? maxDist + 1) + 1,
        (row[j - 1] ?? maxDist + 1) + 1,
        (prevRow[j - 1] ?? maxDist + 1) + cost,
      );
      if (i > 1 && j > 1 && prev2Row && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, (prev2Row[j - 2] ?? maxDist + 1) + 1);
      }
      row[j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
  }
  return dp[m]?.[n] ?? maxDist + 1;
}

function tokenMatchesStem(token: string, stem: string): boolean {
  if (token.startsWith(stem)) return true;
  if (stem.length <= 3) return token === stem;
  const prefixLen = Math.min(token.length, stem.length);
  if (prefixLen < stem.length - 1) return false;
  const slice = token.slice(0, stem.length);
  const maxDist = stem.length >= 7 ? 2 : 1;
  return editDistance(slice, stem, maxDist) <= maxDist;
}

const FILLER_TOKENS = new Set([
  'при',
  'для',
  'во',
  'время',
  'в',
  'у',
  'на',
  'и',
  'или',
  'какие',
  'какой',
  'какая',
  'каких',
  'препараты',
  'лекарства',
  'средства',
  'таблетки',
  'пить',
  'принимать',
  'назначать',
  'использовать',
  'применять',
  'применение',
  'лечение',
  'терапия',
  'ли',
  'не',
  'без',
]);

/**
 * Parses clinical drug-class safety queries such as «Антибиотики беременность»,
 * «антибиотики можно при беременности», «антибеотики нельзя при беремености» (typo-tolerant).
 * Leaves disease-specific queries like «Антибиотики при стрептококке у ребенка» to clinical aspect search.
 */
export function parseDrugClassSafetyQuery(rawQuery: string): ParsedDrugClassSafetyQuery | null {
  const folded = fold(rawQuery);
  const tokens = folded.match(/[а-яa-z0-9-]+/gu) ?? [];
  if (tokens.length < 2) return null;

  let matchedClass: ClassRule | undefined;
  let classIdx = -1;
  for (const rule of DRUG_CLASS_RULES) {
    const idx = tokens.findIndex((tok) => rule.stems.some((stem) => tokenMatchesStem(tok, stem)));
    if (idx >= 0) {
      matchedClass = rule;
      classIdx = idx;
      break;
    }
  }
  if (!matchedClass) return null;

  let matchedConstraint: ConstraintRule | undefined;
  let constraintIdx = -1;
  for (const rule of CONSTRAINT_RULES) {
    const idx = tokens.findIndex((tok) => rule.stems.some((stem) => tokenMatchesStem(tok, stem)));
    if (idx >= 0) {
      matchedConstraint = rule;
      constraintIdx = idx;
      break;
    }
  }
  if (!matchedConstraint) return null;

  // Reject queries that also name a specific disease/pathogen (e.g. «Антибиотики при стрептококке у ребенка»).
  const unmatchedSubstantive = tokens.filter((tok, idx) => {
    if (idx === classIdx || idx === constraintIdx) return false;
    if (tok.length <= 2 || FILLER_TOKENS.has(tok)) return false;
    if (ALLOWED_STEMS.some((s) => tokenMatchesStem(tok, s))) return false;
    if (CONTRA_STEMS.some((s) => tokenMatchesStem(tok, s))) return false;
    if (matchedClass.stems.some((s) => tokenMatchesStem(tok, s))) return false;
    if (matchedConstraint.stems.some((s) => tokenMatchesStem(tok, s))) return false;
    return true;
  });
  if (unmatchedSubstantive.length > 0) return null;

  const asksAllowed = tokens.some((tok) => ALLOWED_STEMS.some((s) => tokenMatchesStem(tok, s)));
  const asksContra = tokens.some((tok) => CONTRA_STEMS.some((s) => tokenMatchesStem(tok, s)));
  const polarity: SafetyQueryPolarity =
    asksAllowed && !asksContra
      ? 'allowed'
      : asksContra && !asksAllowed
        ? 'contraindicated'
        : 'both';
  const polarityLabel =
    polarity === 'allowed'
      ? 'Разрешённые и с осторожностью'
      : polarity === 'contraindicated'
        ? 'Противопоказанные'
        : 'Профиль безопасности';

  return {
    classLabel: matchedClass.label,
    atcPrefixes: matchedClass.atcPrefixes,
    constraint: matchedConstraint.kind,
    constraintLabel: matchedConstraint.label,
    polarity,
    polarityLabel,
  };
}

function classifyDrugForConstraint(
  drug: CompiledDrugRecord,
  constraint: SafetyConstraintKind,
): { bucket: 'allowed' | 'caution' | 'contraindicated'; note?: string } | null {
  const s = drug.safety;
  switch (constraint) {
    case 'pregnancy': {
      const val = s.pregnancy?.toLowerCase();
      if (!val) return null;
      const tri =
        s.pregAvoidTri && s.pregAvoidTri.length > 0
          ? `избегать: ${s.pregAvoidTri.join(', ')} трим.`
          : undefined;
      if (val === 'contraindicated' || val === 'avoid') {
        return { bucket: 'contraindicated', ...(tri ? { note: tri } : {}) };
      }
      if (val === 'caution' || val === 'trimester' || val === 'reduce') {
        return { bucket: 'caution', ...(tri ? { note: tri } : {}) };
      }
      if (val === 'allowed' || val === 'safe' || val === 'none') {
        return { bucket: 'allowed' };
      }
      return null;
    }
    case 'lactation': {
      const val = s.lactation?.toLowerCase();
      if (!val) return null;
      if (val === 'contraindicated' || val === 'avoid') return { bucket: 'contraindicated' };
      if (val === 'caution' || val === 'reduce') return { bucket: 'caution' };
      if (val === 'allowed' || val === 'safe' || val === 'none') return { bucket: 'allowed' };
      return null;
    }
    case 'children': {
      const minAge = drug.children?.minAgeY ?? s.minAgeY;
      if (minAge == null) return null;
      if (minAge >= 18) return { bucket: 'contraindicated', note: '18+' };
      if (minAge <= 1) return { bucket: 'allowed', note: minAge === 0 ? 'с рождения' : 'с 1 года' };
      return { bucket: 'caution', note: `с ${minAge} лет` };
    }
    case 'renal': {
      const val = s.renalAdj?.toLowerCase();
      if (!val) return null;
      const egfr = s.renalContraEgfr ? `СКФ < ${s.renalContraEgfr}` : undefined;
      if (val === 'contraindicated' || val === 'avoid') {
        return { bucket: 'contraindicated', ...(egfr ? { note: egfr } : {}) };
      }
      if (val === 'reduce' || val === 'caution' || val === 'adjust') {
        return { bucket: 'caution', ...(egfr ? { note: egfr } : { note: 'коррекция дозы' }) };
      }
      if (val === 'none' || val === 'allowed') return { bucket: 'allowed' };
      return null;
    }
    case 'hepatic': {
      const val = s.hepaticAdj?.toLowerCase();
      if (!val) return null;
      const cp = s.hepaticCpContra ? `Чайлд-Пью ${s.hepaticCpContra}` : undefined;
      if (val === 'contraindicated' || val === 'avoid') {
        return { bucket: 'contraindicated', ...(cp ? { note: cp } : {}) };
      }
      if (val === 'reduce' || val === 'caution' || val === 'adjust') {
        return { bucket: 'caution', ...(cp ? { note: cp } : { note: 'коррекция дозы' }) };
      }
      if (val === 'none' || val === 'allowed') return { bucket: 'allowed' };
      return null;
    }
  }
}

/**
 * Evaluates all drugs of the matched ATC class(es) against the requested clinical safety constraint
 * using the offline verified `CompiledDrugCodebookPack`.
 */
export function evaluateDrugClassSafety(
  pack: CompiledDrugCodebookPack,
  parsed: ParsedDrugClassSafetyQuery,
): EvaluatedDrugClassSafety {
  const allowed: DrugSafetyEntry[] = [];
  const caution: DrugSafetyEntry[] = [];
  const contraindicated: DrugSafetyEntry[] = [];

  for (const drug of pack.drugs) {
    // Prefer single-ingredient INNs for clear clinical lists; keep combos only if few single INNs exist.
    if (drug.inn.includes('+')) continue;
    const matchedAtc = drug.atc.find((code) =>
      parsed.atcPrefixes.some((prefix) => code.toUpperCase().startsWith(prefix)),
    );
    if (!matchedAtc) continue;
    const verdict = classifyDrugForConstraint(drug, parsed.constraint);
    if (!verdict) continue;
    const entry: DrugSafetyEntry = {
      slug: drug.slug,
      inn: drug.inn,
      atc: matchedAtc,
      ...(verdict.note ? { note: verdict.note } : {}),
    };
    if (verdict.bucket === 'allowed') allowed.push(entry);
    else if (verdict.bucket === 'caution') caution.push(entry);
    else contraindicated.push(entry);
  }

  const byInn = (a: DrugSafetyEntry, b: DrugSafetyEntry) => a.inn.localeCompare(b.inn, 'ru-RU');
  allowed.sort(byInn);
  caution.sort(byInn);
  contraindicated.sort(byInn);

  return { query: parsed, allowed, caution, contraindicated };
}
