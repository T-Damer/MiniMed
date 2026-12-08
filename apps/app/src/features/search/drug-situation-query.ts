import type { MedicalDocument } from '@localmed/contracts';

import type { DoseIndex } from '@/features/prescription/dose-index';

export interface ParsedDrugSituationQuery {
  readonly slug: string;
  readonly drugLabel: string;
  readonly cardIndex: number;
  readonly documentIds: readonly string[];
  readonly situation: string;
  readonly situationStems: readonly string[];
  /** True for acute/urgent situations where parenteral forms (раствор в/в, в/м) should lead. */
  readonly preferParenteral: boolean;
}

export interface SituationDosingMatch {
  readonly documentId: string;
  readonly title: string;
  readonly form: string | null;
  readonly sectionTitle: string;
  readonly anchor: string | null;
  readonly passages: readonly string[];
  readonly matchedSituation: boolean;
}

interface DrugLookupEntry {
  readonly cardIndex: number;
  readonly slug: string;
  readonly displayName: string;
  readonly documentIds: readonly string[];
}

const lookupCache = new WeakMap<DoseIndex, ReadonlyMap<string, DrugLookupEntry>>();

const META_ONLY_WORDS = new Set([
  'инструкция',
  'инструкции',
  'инструкцию',
  'официальная',
  'официальный',
  'аналоги',
  'аналог',
  'цена',
  'цены',
  'состав',
  'форма',
  'формы',
  'мнн',
  'атх',
  'рецепт',
  'побочные',
  'противопоказания',
  'взаимодействие',
  'взаимодействия',
  'совместимость',
  'сравнение',
  'сравнить',
  'или',
]);

const LEADING_PREPOSITIONS =
  /^(?:при|от|для|по|при\s+лечении|для\s+купирования|при\s+купировании)\s+/iu;
const STOP_WORDS = new Set([
  'при',
  'от',
  'для',
  'по',
  'в',
  'во',
  'на',
  'с',
  'со',
  'у',
  'и',
  'или',
  'как',
  'чем',
  'какая',
  'какие',
  'нужна',
  'нужно',
  'доза',
  'дозы',
  'дозировка',
  'введение',
  'введения',
  'метод',
  'способ',
  'применения',
]);

const EMERGENCY_SITUATION_RE =
  /(?:судорож|припад|эпистатус|эпилепт|анафилак|шок|отек\s+легк|криз|остановк|аритм|кома|статус|неотложн|купирован|экстрен)/iu;

const SITUATION_SYNONYMS: readonly {
  readonly pattern: RegExp;
  readonly stems: readonly string[];
}[] = [
  {
    pattern: /(?:судорож|судорог|припад|эпилепт|эпистатус)/iu,
    stems: ['судорож', 'судорог', 'эпилепт', 'припад', 'приступ', 'статус'],
  },
  {
    pattern: /(?:анафилак|шок)/iu,
    stems: ['анафилакт', 'анафилакс', 'шок', 'отек квинке', 'ангионеврот'],
  },
  {
    pattern: /(?:лихорад|температур|жар|гипертерм)/iu,
    stems: ['лихорад', 'температур', 'жар', 'гипертерм'],
  },
  {
    pattern: /(?:гипертонич|гипертенз|криз|давлен)/iu,
    stems: ['гипертенз', 'гипертонич', 'криз', 'артериальн'],
  },
  {
    pattern: /(?:бронхоспазм|астм|удушь)/iu,
    stems: ['бронхоспазм', 'астм', 'бронхиальн', 'обструкц'],
  },
  {
    pattern: /(?:отек\s+легк|отеке\s+легк)/iu,
    stems: ['отек легк', 'отеке легк', 'отека легк'],
  },
  {
    pattern: /(?:рвот|тошнот)/iu,
    stems: ['рвот', 'тошнот'],
  },
  {
    pattern: /(?:боль|боли|болев|колик)/iu,
    stems: ['бол', 'колик', 'обезбол', 'аналгез'],
  },
  {
    pattern: /(?:бессонниц|нарушени\p{L}*\s+сна)/iu,
    stems: ['бессонниц', 'нарушен', 'сна', 'засыпан'],
  },
  {
    pattern: /(?:тревог|тревожн|возбужден|психоз|делири)/iu,
    stems: ['тревож', 'тревог', 'возбужден', 'психоз', 'делири', 'абстинент'],
  },
  {
    pattern: /(?:спазм|спастич|мышечн)/iu,
    stems: ['спазм', 'спастич', 'мышечн', 'гипертонус'],
  },
  {
    pattern: /(?:премедикац|седац)/iu,
    stems: ['премедикац', 'седац', 'оперативн', 'диагностическ'],
  },
  {
    pattern: /(?:менингит)/iu,
    stems: ['менингит'],
  },
  {
    pattern: /(?:пневмон)/iu,
    stems: ['пневмон'],
  },
  {
    pattern: /(?:ангин|тонзиллит|фарингит)/iu,
    stems: ['тонзиллит', 'фарингит', 'ангин', 'стрептококк'],
  },
  {
    pattern: /(?:отит)/iu,
    stems: ['отит'],
  },
  {
    pattern: /(?:синусит|гайморит)/iu,
    stems: ['синусит', 'гайморит'],
  },
  {
    pattern: /(?:цистит|пиелонефрит|мочевывод)/iu,
    stems: ['цистит', 'пиелонефрит', 'мочевывод', 'мочевых'],
  },
  {
    pattern: /(?:сепсис|септич)/iu,
    stems: ['сепсис', 'септич'],
  },
];

const DOSING_SECTION_TITLE_RE = /(?:способ\s+применения|дозиров|режим\s+дозир|дозы)/iu;
const ROUTE_OR_DOSE_CUE_RE =
  /(?:в\/в|в\/м|внутривен|внутримыш|ректальн|внутрь|пероральн|подкожн|ингаляц|\d+\s*(?:мг|мкг|мл|г|ед|ме|кап)\b|мг\/кг|в\s+сутки|раз[а]?\s+в\s+сутки|каждые\s+\d)/iu;
const PARENTERAL_FORM_RE = /(?:раствор|инъекц|инфуз|внутривен|внутримыш|ампул|лиофилизат)/iu;

function normalizeKey(value: string): string {
  return value
    .toLocaleLowerCase('ru-RU')
    .replaceAll('ё', 'е')
    .replace(/[^\p{L}\p{N}\s-]+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
}

function titleCaseDrug(name: string): string {
  const lower = name.toLocaleLowerCase('ru-RU').trim();
  return lower ? lower.slice(0, 1).toLocaleUpperCase('ru-RU') + lower.slice(1) : name;
}

function lightStem(word: string): string {
  const clean = normalizeKey(word);
  if (clean.length <= 4) return clean;
  return (
    clean.replace(
      /(?:иями|ями|ами|ого|его|ому|ему|ыми|ими|ое|ее|ые|ие|ой|ей|ий|ый|ая|яя|ую|юю|ом|ем|ах|ях|ов|ев|ей|ам|ям|ия|ии|ию|ие|ье|ья|ок|ек|а|я|у|ю|е|и|ы|о)$/u,
      '',
    ) || clean.slice(0, 4)
  );
}

function buildDrugNameLookup(index: DoseIndex): ReadonlyMap<string, DrugLookupEntry> {
  const cached = lookupCache.get(index);
  if (cached) return cached;
  const map = new Map<string, DrugLookupEntry>();
  index.asset.cards.forEach((card, cardIndex) => {
    const documentIds = index.documentsOfCard.get(cardIndex) ?? [];
    const entry: DrugLookupEntry = {
      cardIndex,
      slug: card.s,
      displayName: titleCaseDrug(card.n || card.s),
      documentIds,
    };
    const mnnKeys = [normalizeKey(card.s), normalizeKey(card.n)];
    for (const key of mnnKeys) {
      if (key.length >= 3 && !map.has(key)) map.set(key, entry);
    }
    for (const trade of card.t ?? []) {
      const key = normalizeKey(trade);
      if (key.length >= 4 && !map.has(key)) {
        map.set(key, { ...entry, displayName: trade.trim() || entry.displayName });
      }
    }
  });
  // Common clinical alias: «адреналин» → «эпинефрин» when present in the dose index.
  const epinephrine = map.get('эпинефрин');
  if (epinephrine && !map.has('адреналин')) {
    map.set('адреналин', { ...epinephrine, displayName: 'Эпинефрин (Адреналин)' });
  }
  lookupCache.set(index, map);
  return map;
}

function buildSituationStems(situation: string): readonly string[] {
  const normalized = normalizeKey(situation);
  const stems = new Set<string>();
  for (const synonym of SITUATION_SYNONYMS) {
    if (synonym.pattern.test(normalized)) {
      for (const stem of synonym.stems) stems.add(stem);
    }
  }
  for (const token of normalized.split(/\s+/u)) {
    if (token.length < 4 || STOP_WORDS.has(token)) continue;
    const stemmed = lightStem(token);
    if (stemmed.length >= 4) stems.add(stemmed);
    stems.add(token);
  }
  return [...stems];
}

function orderDocumentsForSituation(
  index: DoseIndex,
  documentIds: readonly string[],
  preferParenteral: boolean,
): readonly string[] {
  if (!preferParenteral || documentIds.length <= 1) return documentIds;
  return documentIds.toSorted((left, right) => {
    const leftParenteral = Number(PARENTERAL_FORM_RE.test(index.asset.documents[left]?.f ?? ''));
    const rightParenteral = Number(PARENTERAL_FORM_RE.test(index.asset.documents[right]?.f ?? ''));
    return rightParenteral - leftParenteral;
  });
}

/**
 * Recognizes a clinician query pairing a known drug name with a clinical situation or indication
 * (e.g. «Диазепам судорожный припадок», «Адреналин при анафилактическом шоке», «Цефтриаксон
 * менингит») so the search can surface verbatim dosing & administration routes directly from the
 * official drug instruction without waiting for a full-corpus lexical scan.
 */
export function parseDrugSituationQuery(
  rawQuery: string,
  index: DoseIndex,
): ParsedDrugSituationQuery | null {
  const normalized = normalizeKey(rawQuery);
  if (!normalized || normalized.length > 140) return null;
  const tokens = normalized.split(/\s+/u).filter(Boolean);
  if (tokens.length < 2 || tokens.length > 8) return null;

  // Reject queries that are clearly comparisons or interactions.
  if (tokens.includes('или') || tokens.includes('против') || tokens.includes('взаимодействие')) {
    return null;
  }

  const lookup = buildDrugNameLookup(index);

  let matched: DrugLookupEntry | undefined;
  let remainderTokens: readonly string[] = [];

  // Try leading 2-word drug name first (e.g. «магния сульфат эклампсия»), then 1-word leading name.
  if (tokens.length >= 3) {
    const twoLead = `${tokens[0]} ${tokens[1]}`;
    const hit = lookup.get(twoLead);
    if (hit) {
      matched = hit;
      remainderTokens = tokens.slice(2);
    }
  }
  if (!matched) {
    const oneLead = tokens[0] ?? '';
    const hit = lookup.get(oneLead);
    if (hit) {
      matched = hit;
      remainderTokens = tokens.slice(1);
    }
  }
  // Also allow trailing 1-word drug name («при судорогах диазепам»).
  if (!matched && tokens.length >= 2) {
    const oneTrail = tokens[tokens.length - 1] ?? '';
    const hit = lookup.get(oneTrail);
    if (hit) {
      matched = hit;
      remainderTokens = tokens.slice(0, -1);
    }
  }
  if (!matched) return null;

  const meaningful = remainderTokens.filter(
    (token) => token.length >= 3 && !STOP_WORDS.has(token) && !META_ONLY_WORDS.has(token),
  );
  if (meaningful.length === 0) return null;

  const rawRemainder = remainderTokens.join(' ').replace(LEADING_PREPOSITIONS, '').trim();
  const situation = rawRemainder || meaningful.join(' ');
  const situationStems = buildSituationStems(situation);
  if (situationStems.length === 0) return null;

  const preferParenteral = EMERGENCY_SITUATION_RE.test(situation);
  const documentIds = orderDocumentsForSituation(index, matched.documentIds, preferParenteral);

  return {
    slug: matched.slug,
    drugLabel: matched.displayName,
    cardIndex: matched.cardIndex,
    documentIds,
    situation,
    situationStems,
    preferParenteral,
  };
}

function splitParagraphs(text: string): readonly string[] {
  return text
    .replaceAll('\r\n', '\n')
    .split(/\n+/u)
    .map((part) => part.replace(/\s+/gu, ' ').trim())
    .filter((part) => part.length >= 20);
}

function trimPassage(text: string, maxChars = 420): string {
  if (text.length <= maxChars) return text;
  const slice = text.slice(0, maxChars);
  const sentenceBreak = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('; '));
  if (sentenceBreak >= Math.floor(maxChars * 0.55)) {
    return `${slice.slice(0, sentenceBreak + 1).trim()}`;
  }
  return `${slice.replace(/\s+\S*$/u, '').trim()}…`;
}

/**
 * Extracts verbatim dosing & administration paragraphs from an official drug instruction that match
 * the requested clinical situation. Never fabricates or paraphrases clinical instructions.
 */
export function extractSituationDosingPassages(
  document: MedicalDocument,
  query: ParsedDrugSituationQuery,
  formHint?: string | null,
): SituationDosingMatch | null {
  const dosingSections = document.sections.filter(
    (section) =>
      section.sectionType === 'dosage' ||
      section.sectionType === 'treatment' ||
      DOSING_SECTION_TITLE_RE.test(section.title),
  );
  const sectionsToScan = dosingSections.length > 0 ? dosingSections : document.sections;
  if (sectionsToScan.length === 0) return null;

  interface CandidatePassage {
    readonly text: string;
    readonly anchor: string | null;
    readonly sectionTitle: string;
    readonly stemHits: number;
    readonly hasDoseCue: boolean;
    readonly order: number;
  }

  const candidates: CandidatePassage[] = [];
  let order = 0;

  for (const section of sectionsToScan) {
    for (const chunk of section.chunks) {
      for (const paragraph of splitParagraphs(chunk.originalText)) {
        const normalized = normalizeKey(paragraph);
        let stemHits = 0;
        for (const stem of query.situationStems) {
          if (normalized.includes(stem)) stemHits += 1;
        }
        const hasDoseCue = ROUTE_OR_DOSE_CUE_RE.test(paragraph);
        candidates.push({
          text: paragraph,
          anchor: chunk.anchor || section.anchor || null,
          sectionTitle: section.title,
          stemHits,
          hasDoseCue,
          order: order++,
        });
      }
    }
  }

  if (candidates.length === 0) return null;

  const matched = candidates
    .filter((candidate) => candidate.stemHits > 0)
    .toSorted(
      (left, right) =>
        Number(right.hasDoseCue) - Number(left.hasDoseCue) ||
        right.stemHits - left.stemHits ||
        left.order - right.order,
    );

  if (matched.length > 0) {
    const selected: CandidatePassage[] = [];
    const seen = new Set<string>();
    for (const item of matched) {
      const trimmed = trimPassage(item.text);
      if (seen.has(trimmed)) continue;
      seen.add(trimmed);
      selected.push({ ...item, text: trimmed });
      if (selected.length >= 2) break;
    }
    const lead = selected[0];
    if (!lead) return null;
    return {
      documentId: document.id,
      title: document.shortTitle ?? document.title,
      form: formHint ?? null,
      sectionTitle: lead.sectionTitle,
      anchor: lead.anchor,
      passages: selected.map((item) => item.text),
      matchedSituation: true,
    };
  }

  // Fallback: show the opening dosing paragraph with route/dose cues so the clinician still has
  // immediate route/dosing context + a 1-tap anchor straight into «Способ применения и дозы».
  const opening = candidates.find((candidate) => candidate.hasDoseCue) ?? candidates[0];
  if (!opening) return null;
  return {
    documentId: document.id,
    title: document.shortTitle ?? document.title,
    form: formHint ?? null,
    sectionTitle: opening.sectionTitle,
    anchor: opening.anchor,
    passages: [trimPassage(opening.text)],
    matchedSituation: false,
  };
}
