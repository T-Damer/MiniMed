import { classifyMedicalQueryIntent, levenshteinDistance } from '@localmed/search-lexical';
import { parseDrugClassSafetyQuery } from '@/features/search/drug-class-safety-query';

export type ClinicalAspectKind =
  | 'symptoms'
  | 'criteria'
  | 'treatment'
  | 'antibiotics'
  | 'classification'
  | 'pathogenesis'
  | 'calculator'
  | 'prevention';

export type ClinicalAspectAudience = 'children' | 'adults';

export interface ParsedClinicalAspectQuery {
  readonly aspect: ClinicalAspectKind;
  readonly aspectLabel: string;
  readonly preferredSectionType:
    | 'clinical-picture'
    | 'diagnostics'
    | 'treatment'
    | 'classification'
    | 'definition'
    | 'follow-up'
    | null;
  readonly topic: string;
  readonly expandedTopic: string;
  readonly audience?: ClinicalAspectAudience | undefined;
  readonly audienceLabel?: string | undefined;
  /** True when the query is a meaningful clinical question that should auto-engage «Разбор». */
  readonly autoRazbor: boolean;
  /** True when the user explicitly asks to calculate a score/formula (e.g. «Расчёт СКФ»). */
  readonly isCalculatorRequest: boolean;
  /**
   * Clean topic-focused query sent to `core.search` so meta-aspect words («симптомы», «критерии»,
   * «антибиотики», «помощь», «у ребенка») never pollute FTS5 document retrieval with unrelated
   * titles (e.g. «Y40 Антибиотики» or «F23.0 без симптомов шизофрении»).
   */
  readonly searchQuery: string;
}

interface AspectRule {
  readonly kind: ClinicalAspectKind;
  readonly label: string;
  readonly preferredSectionType: ParsedClinicalAspectQuery['preferredSectionType'];
  readonly pattern: RegExp;
  readonly stripPattern: RegExp;
}

const ASPECT_RULES: readonly AspectRule[] = [
  {
    kind: 'calculator',
    label: 'Расчёт и калькулятор',
    preferredSectionType: null,
    pattern:
      /(?:^|[^\p{L}])(?:расч[её]т[а-яё]*|рассчитат[ьи]|посчитат[ьи]|калькулятор)(?:$|[^\p{L}])/iu,
    stripPattern:
      /(?:^|[^\p{L}])(?:расч[её]т[а-яё]*|рассчитат[ьи]|посчитат[ьи]|калькулятор)(?:$|[^\p{L}])/giu,
  },
  {
    kind: 'antibiotics',
    label: 'Антибактериальная терапия',
    preferredSectionType: 'treatment',
    pattern:
      /(?:^|[^\p{L}])(?:антибиотик[а-яё]*|антибактериальн[а-яё]*(?:\s+терапи[а-яё]*)?)(?:$|[^\p{L}])/iu,
    stripPattern:
      /(?:^|[^\p{L}])(?:антибиотик[а-яё]*|антибактериальн[а-яё]*(?:\s+терапи[а-яё]*)?)(?:$|[^\p{L}])/giu,
  },
  {
    kind: 'criteria',
    label: 'Критерии диагноза',
    preferredSectionType: 'diagnostics',
    pattern:
      /(?:^|[^\p{L}])(?:критери[йяеию][а-яё]*(?:\s+установления)?(?:\s+диагноза)?|диагностик[а-яё]*)(?:$|[^\p{L}])/iu,
    stripPattern:
      /(?:^|[^\p{L}])(?:критери[йяеию][а-яё]*(?:\s+установления)?(?:\s+диагноза)?|диагностик[а-яё]*)(?:$|[^\p{L}])/giu,
  },
  {
    kind: 'symptoms',
    label: 'Симптомы и клиника',
    preferredSectionType: 'clinical-picture',
    pattern:
      /(?:^|[^\p{L}])(?:симптом[а-яё]*|признак[иа][а-яё]*|проявлени[а-яё]*|клиническ[а-яё]*\s+картин[а-яё]*)(?:$|[^\p{L}])/iu,
    stripPattern:
      /(?:^|[^\p{L}])(?:симптом[а-яё]*|признак[иа][а-яё]*|проявлени[а-яё]*|клиническ[а-яё]*\s+картин[а-яё]*)(?:$|[^\p{L}])/giu,
  },
  {
    kind: 'classification',
    label: 'Классификация',
    preferredSectionType: 'classification',
    pattern:
      /(?:^|[^\p{L}])(?:классификац[а-яё]*|степен[ьи]\s+тяжест[а-яё]*|стади[ияю])(?:$|[^\p{L}])/iu,
    stripPattern:
      /(?:^|[^\p{L}])(?:классификац[а-яё]*|степен[ьи]\s+тяжест[а-яё]*|стади[ияю])(?:$|[^\p{L}])/giu,
  },
  {
    kind: 'pathogenesis',
    label: 'Этиология и патогенез',
    preferredSectionType: 'definition',
    pattern: /(?:^|[^\p{L}])(?:патогенез[а-яё]*|этиологи[а-яё]*)(?:$|[^\p{L}])/iu,
    stripPattern: /(?:^|[^\p{L}])(?:патогенез[а-яё]*|этиологи[а-яё]*)(?:$|[^\p{L}])/giu,
  },
  {
    kind: 'treatment',
    label: 'Лечение и тактика',
    preferredSectionType: 'treatment',
    pattern:
      /(?:^|[^\p{L}])(?:лечени[ея]|лечить|терапи[яию]|тактик[а-яё]*|помощ[ьи]\s+при|неотложн[а-яё]*\s+помощ[ьи]|чем\s+лечить)(?:$|[^\p{L}])/iu,
    stripPattern:
      /(?:^|[^\p{L}])(?:лечени[ея]|лечить|терапи[яию]|тактик[а-яё]*|неотложн[а-яё]*\s+помощ[ьи]|помощ[ьи]|чем\s+лечить)(?:$|[^\p{L}])/giu,
  },
  {
    kind: 'prevention',
    label: 'Профилактика и реабилитация',
    preferredSectionType: 'follow-up',
    pattern: /(?:^|[^\p{L}])(?:профилактик[а-яё]*|реабилитац[а-яё]*)(?:$|[^\p{L}])/iu,
    stripPattern: /(?:^|[^\p{L}])(?:профилактик[а-яё]*|реабилитац[а-яё]*)(?:$|[^\p{L}])/giu,
  },
];

const CLINICAL_TOPIC_SYNONYMS: Readonly<Record<string, string>> = {
  бар: 'биполярное аффективное расстройство',
  скф: 'Расчетная СКФ',
  хобл: 'хроническая обструктивная болезнь легких',
  ибс: 'ишемическая болезнь сердца',
  гэрб: 'гастроэзофагеальная рефлюксная болезнь',
  срк: 'синдром раздраженного кишечника',
  няк: 'язвенный колит',
  хбп: 'хроническая болезнь почек',
  хсн: 'хроническая сердечная недостаточность',
  окс: 'острый коронарный синдром',
  тэла: 'тромбоэмболия легочной артерии',
  онмк: 'инсульт',
  жда: 'железодефицитная анемия',
  имп: 'инфекция мочевыводящих путей',
  аг: 'артериальная гипертензия',
  гб: 'артериальная гипертензия',
  сд: 'сахарный диабет',
  фп: 'фибрилляция предсердий',
  орви: 'острая респираторная вирусная инфекция',
  гонорея: 'гонококковая инфекция',
  гонореи: 'гонококковая инфекция',
  гонорее: 'гонококковая инфекция',
  гонорею: 'гонококковая инфекция',
  ангина: 'острый тонзиллит и фарингит',
  ангины: 'острый тонзиллит и фарингит',
  ангине: 'острый тонзиллит и фарингит',
  ветрянка: 'ветряная оспа',
  ветрянки: 'ветряная оспа',
  ветрянке: 'ветряная оспа',
};

const CHILD_AUDIENCE_RE =
  /(?:^|[^\p{L}])(?:у\s+реб[её]нк[а-яё]*|реб[её]нк[уа]|у\s+детей|детям|детск[а-яё]*|грудничк[а-яё]*|новорожденн[а-яё]*|младенц[а-яё]*)(?:$|[^\p{L}])/iu;
const ADULT_AUDIENCE_RE = /(?:^|[^\p{L}])(?:у\s+взрослы?х|взрослому|взрослым)(?:$|[^\p{L}])/iu;
const PREPOSITIONAL_PREFIX_RE = /(?:^|[^\p{L}])(?:при|о|об|в)(?:$|[^\p{L}])/iu;

function cleanTopic(raw: string): string {
  return raw
    .replace(CHILD_AUDIENCE_RE, ' ')
    .replace(ADULT_AUDIENCE_RE, ' ')
    .replace(/(?:^|[^\p{L}])(?:при|для|от|у|по|в|и|на|о|об)(?:$|[^\p{L}])/giu, ' ')
    .replace(/[^\p{L}\p{N}-]+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
}

/**
 * Normalizes oblique Russian medical noun forms («шизофрении», «подагры», «колите»,
 * «стрептококке», «гастрита», «пневмонии») back toward their nominative lemma so FTS5 title
 * matching hits the canonical Clinical Recommendation directly.
 */
function normalizeRussianClinicalWord(word: string, prepositional: boolean): string {
  const lower = word.toLocaleLowerCase('ru').replaceAll('ё', 'е');
  const direct = CLINICAL_TOPIC_SYNONYMS[lower];
  if (direct) return direct;
  if (lower.length < 5) return word;

  if (lower.endsWith('ии')) {
    return `${word.slice(0, -2)}ия`;
  }
  if (lower.endsWith('нии') && prepositional) {
    return `${word.slice(0, -1)}е`;
  }
  if (lower.endsWith('ы')) {
    return `${word.slice(0, -1)}а`;
  }
  if (prepositional && lower.endsWith('е') && !lower.endsWith('ие') && !lower.endsWith('ье')) {
    return word.slice(0, -1);
  }
  if (
    /(?:ит|оз|изм|ом|арт|инсульт|инфаркт|диабет|кокк|сепсис|гепатит|панкреатит|бронхит|цистит|гастрит|артрит|колит|отит|синусит|дерматит|псориаз|менингит|энцефалит)а$/u.test(
      lower,
    )
  ) {
    return word.slice(0, -1);
  }
  return word;
}

function expandClinicalTopic(topic: string, prepositional: boolean): string {
  if (!topic) return topic;
  // Keep the type when the topic is a disease family, without expanding complications.
  const diabetes =
    /^(?:сахарн(?:ый|ого|ом)\s+)?(?:диабет[ае]?|сд)(?:\s*[- ]?([12])(?:-?го)?(?:\s+типа)?)?$/iu.exec(
      topic,
    );
  if (diabetes) return diabetes[1] ? 'сахарный диабет ' + diabetes[1] + ' типа' : 'сахарный диабет';
  // A disease name in the genitive keeps its eponym («болезни Лайма»).
  const [noun, ...name] = topic.split(/\s+/u);
  if (noun && name.length && levenshteinDistance(noun.toLowerCase(), 'болезни', 1) <= 1) {
    return ['болезнь', ...name].join(' ');
  }
  const fullKey = topic.toLocaleLowerCase('ru').replaceAll('ё', 'е');
  const fullDirect = CLINICAL_TOPIC_SYNONYMS[fullKey];
  if (fullDirect) return fullDirect;
  return topic
    .split(/\s+/u)
    .map((word) => normalizeRussianClinicalWord(word, prepositional))
    .join(' ');
}

/**
 * Parses Russian clinical aspect-plus-topic queries such as:
 * - «Симптомы шизофрении»
 * - «Критерии шизофрении»
 * - «Лечение подагры»
 * - «Расчет СКФ»
 * - «Классификация БАР»
 * - «Помощь при колите»
 * - «Патогенез гонореи»
 * - «Антибиотики при стрептококке у ребенка»
 */
export function parseClinicalAspectQuery(query: string): ParsedClinicalAspectQuery | undefined {
  const trimmed = query.trim();
  const wordCount = trimmed.match(/[\p{L}\p{N}]+/gu)?.length ?? 0;
  if (wordCount < 2) return undefined;
  if (parseDrugClassSafetyQuery(trimmed)) return undefined;

  let parsedText = trimmed;
  let matchedRule = ASPECT_RULES.find((rule) => rule.pattern.test(trimmed));
  if (!matchedRule) {
    const first = trimmed.split(/\s+/u, 1)[0]?.toLowerCase();
    if (!first || first.length < 6) return undefined;
    // Keep the prefix distinct: «течение» and «лечение» ask different questions.
    const aspect = ['лечение', 'диагностика', 'профилактика', 'симптомы', 'классификация'].find(
      (word) => word.startsWith(first.slice(0, 2)) && levenshteinDistance(first, word, 1) === 1,
    );
    if (!aspect) return undefined;
    parsedText = aspect + trimmed.slice(first.length);
    matchedRule = ASPECT_RULES.find((rule) => rule.pattern.test(parsedText));
  }
  if (!matchedRule) return undefined;

  const audience: ClinicalAspectAudience | undefined = CHILD_AUDIENCE_RE.test(trimmed)
    ? 'children'
    : ADULT_AUDIENCE_RE.test(trimmed)
      ? 'adults'
      : undefined;
  const audienceLabel =
    audience === 'children' ? 'Дети' : audience === 'adults' ? 'Взрослые' : undefined;

  const stripped = parsedText.replace(matchedRule.stripPattern, ' ');
  const prepositional = PREPOSITIONAL_PREFIX_RE.test(stripped);
  const topic = cleanTopic(stripped);
  if (!topic) return undefined;

  const expandedTopic = expandClinicalTopic(topic, prepositional);
  const isCalculatorRequest = matchedRule.kind === 'calculator';

  return {
    aspect: matchedRule.kind,
    aspectLabel: matchedRule.label,
    preferredSectionType: matchedRule.preferredSectionType,
    topic,
    expandedTopic,
    audience,
    audienceLabel,
    autoRazbor: !isCalculatorRequest,
    isCalculatorRequest,
    searchQuery: expandedTopic,
  };
}

/**
 * Decides whether a free-text query from «Все источники» or «Клинические рекомендации» should
 * automatically engage «Разбор» (structured clinical breakdown).
 * Plain 1-word drug/condition names and explicit calculator queries stay in direct lookup.
 */
export function shouldAutoEnableRazbor(query: string): boolean {
  const trimmed = query.trim();
  const words = trimmed.match(/[\p{L}\p{N}]+/gu) ?? [];
  if (words.length < 2) return false;

  if (parseDrugClassSafetyQuery(trimmed)) return true;

  const aspect = parseClinicalAspectQuery(trimmed);
  if (aspect) return aspect.autoRazbor;

  // Multi-word clinical vignettes (e.g. «Мальчик 5 лет, 3 дня назад появилась сыпь»).
  if (words.length >= 4) {
    const intent = classifyMedicalQueryIntent(trimmed);
    if (
      (intent.primary === 'diagnosis' ||
        intent.primary === 'treatment' ||
        intent.primary === 'mixed') &&
      intent.confidence >= 0.72
    ) {
      return true;
    }
  }
  return false;
}
