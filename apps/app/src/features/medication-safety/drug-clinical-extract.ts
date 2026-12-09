import type { MedicalDocument } from '@localmed/contracts';

import { splitSentenceSpans } from '@/features/drug-interactions/interaction-text';
import { repairWrappedInstructionText } from '@/features/library/instruction-text-repair';
import {
  CHILD_AGE_LIMIT_DAYS,
  extractAmountLimits,
  extractCategoryLimits,
  formatAgeDays,
  formatCompactMinAgeBadge,
  normalizeForLimits,
} from '@/features/medication-safety/age-limits';
import type {
  ConditionLevel,
  ConditionMention,
  ConditionSectionInput,
} from '@/features/medication-safety/drug-conditions';

/**
 * Deterministic extractor for additional clinical signals from any official drug instruction
 * (Задача 1.6):
 * - Cardiotoxicity (QTc prolongation, torsades, arrhythmia, cardiomyopathy, AV block, myocarditis)
 * - Ototoxicity (hearing loss, tinnitus, vestibulotoxicity, cochlear/CN VIII toxicity)
 * - Permitted pediatric age (min age in days, concise badge like «С 6 л» / «18+» / «С 0 л»)
 * - Extracted dosing regimens (cohorts, routes, dose phrases with verbatim anchor links)
 *
 * Pure and verbatim-quoted: every finding cites the exact instruction section and anchor.
 */

export type ToxicityKind = 'cardiotoxicity' | 'ototoxicity';

export interface ToxicityFinding {
  readonly kind: ToxicityKind;
  readonly level: ConditionLevel;
  readonly summary: string;
  readonly mentions: readonly ConditionMention[];
}

export type PediatricAgeStatus = 'allowed' | 'caution' | 'adult-only' | 'unknown';

export interface PermittedAgeFinding {
  readonly status: PediatricAgeStatus;
  /** Minimum permitted age in days when deterministically extracted (0 = from birth). */
  readonly minAgeDays: number | null;
  /** Short badge for icon pills & table chips: «С 6 л», «С 0 л», «18+», «Нет данных». */
  readonly badgeLabel: string;
  /** Concise 1-line verdict for the drug sheet. */
  readonly summary: string;
  readonly mentions: readonly ConditionMention[];
}

export type ExtractedRegimenCohort = 'adult' | 'child' | 'elderly' | 'renal-hepatic' | 'general';

export interface ExtractedInstructionRegimen {
  readonly cohort: ExtractedRegimenCohort;
  readonly cohortLabel: string;
  readonly route: string | null;
  readonly text: string;
  readonly sectionTitle: string;
  readonly anchor: string | null;
}

export interface DrugClinicalExtraction {
  readonly cardiotoxicity: ToxicityFinding;
  readonly ototoxicity: ToxicityFinding;
  readonly permittedAge: PermittedAgeFinding;
  readonly regimens: readonly ExtractedInstructionRegimen[];
}

const NOT_LETTER = '(?<!\\p{L})';

const CARDIOTOXICITY_RE = new RegExp(
  `${NOT_LETTER}(?:кардиотокс\\p{L}*|удлинени\\p{L}*\\s+(?:интервал\\p{L}*\\s+)?qtc?|пируэтн\\p{L}*\\s+тахикарди|torsades\\s+de\\s+pointes|кардиомиопат\\p{L}*|миокардит\\p{L}*|ав-?блокад\\p{L}*|атриовентрикулярн\\p{L}*\\s+блокад|желудочков\\p{L}*\\s+(?:тахикард|аритм|фибрилл)|фибрилляци\\p{L}*\\s+желудочков|остановк\\p{L}*\\s+сердц|снижени\\p{L}*\\s+фракции\\s+выброс|токсич\\p{L}*\\s+(?:действ\\p{L}*\\s+на\\s+)?миокард)`,
  'u',
);

const CARDIO_SEVERE_RE =
  /противопоказ|torsades|пируэтн|фибрилляц\p{L}*\s+желудочк|остановк\p{L}*\s+сердц|кардиомиопат|миокардит|ав-?блокад\p{L}*\s+(?:ii|iii|2|3)|удлинени\p{L}*\s+(?:интервал\p{L}*\s+)?qtc?\s*(?:>|≥|свыше|более)/u;

const OTOTOXICITY_RE = new RegExp(
  `${NOT_LETTER}(?:ототокс\\p{L}*|вестибулотокс\\p{L}*|тугоухост\\p{L}*|глухот\\p{L}*|потер\\p{L}*\\s+слух|снижени\\p{L}*\\s+слух|нарушени\\p{L}*\\s+слух|шум\\p{L}*\\s+в\\s+ушах|звон\\p{L}*\\s+в\\s+ушах|тиннитус|поражени\\p{L}*\\s+(?:слухов\\p{L}*\\s+нерв|кортиев|viii\\s+пар))`,
  'u',
);

const OTO_SEVERE_RE =
  /необратим\p{L}*\s+(?:глухот|потер\p{L}*\s+слух|тугоухост|ототокс)|противопоказ|ототокс|вестибулотокс|глухот/u;

const ROUTE_PATTERNS: readonly { readonly pattern: RegExp; readonly label: string }[] = [
  { pattern: /внутривенн|в\/в(?![\p{L}])/u, label: 'В/в' },
  { pattern: /внутримышечн|в\/м(?![\p{L}])/u, label: 'В/м' },
  { pattern: /подкожн|п\/к(?![\p{L}])/u, label: 'П/к' },
  { pattern: /ингаляционн|ингаляц/u, label: 'Ингаляционно' },
  {
    pattern: /внутрь|пероральн|таблетк|капсул|суспенз|сироп|капл\p{L}*\s+для\s+приема\s+внутрь/u,
    label: 'Внутрь',
  },
  { pattern: /наружн|местн|маз[ьи]|крем|гел[яь]|глазн|ушн|назальн/u, label: 'Местно' },
  { pattern: /ректальн|суппозитор/u, label: 'Ректально' },
];

const DOSE_UNIT_RE =
  /\d+(?:[.,]\d+)?\s*(?:мкг|мг|г|мл|ме|ед|кап(?:ел|л)|таб|капс|доз|%|мг\/кг|мкг\/кг)/u;

/** Sentences forbidding or contraindicating pediatric use inside dosage/indications sections. */
const PEDIATRIC_NEGATION_RE =
  /(?:не\s+(?:следует|рекоменду\p{L}*|применя\p{L}*|назнача\p{L}*|использу\p{L}*|разреш\p{L}*)|противопоказ\p{L}*|запрещ\p{L}*|нельзя|безопасност\p{L}*\s+(?:и\s+эффективност\p{L}*\s+)?[^.]{0,50}не\s+(?:установлен|изучен|доказан))/u;

const COHORT_LABELS: Readonly<Record<ExtractedRegimenCohort, string>> = {
  adult: 'Взрослые',
  child: 'Дети',
  elderly: 'Пожилые',
  'renal-hepatic': 'Почки / печень',
  general: 'Общая схема',
};

const MAX_TOXICITY_MENTIONS = 8;
const MAX_AGE_MENTIONS = 8;
const MAX_REGIMENS = 8;

function clausesOf(text: string): readonly string[] {
  return repairWrappedInstructionText(text)
    .split(/\n\s*\n|\n(?=\s*[-–—•*]\s)/u)
    .map((paragraph) =>
      paragraph
        .replace(/(\p{Ll})-\n(\p{Ll})/gu, '$1$2')
        .replace(/\s*\n\s*/gu, ' ')
        .replace(/^\s*[-–—•*]\s+/u, '')
        .trim(),
    )
    .filter((paragraph) => paragraph.length > 0)
    .flatMap((paragraph) =>
      splitSentenceSpans(paragraph).map((span) => paragraph.slice(span.start, span.end).trim()),
    )
    .filter((sentence) => sentence.length > 0);
}

function classifyCohort(normalizedSentence: string): ExtractedRegimenCohort {
  if (/(?:дет(?!ородн)|ребен|подрост|новорожд|младен|мг\/кг)/u.test(normalizedSentence)) {
    return 'child';
  }
  if (/(?:пожил|старше\s+6[05]|гериатр)/u.test(normalizedSentence)) return 'elderly';
  if (/(?:почечн|печеночн|клиренс|скф|гемодиализ|чайлд)/u.test(normalizedSentence)) {
    return 'renal-hepatic';
  }
  if (/(?:взросл|старше\s+18)/u.test(normalizedSentence)) return 'adult';
  return 'general';
}

function detectRoute(normalizedText: string): string | null {
  for (const candidate of ROUTE_PATTERNS) {
    if (candidate.pattern.test(normalizedText)) return candidate.label;
  }
  return null;
}

function isToxicitySection(section: ConditionSectionInput): boolean {
  if (
    section.type === 'storage' ||
    section.type === 'dispensing' ||
    section.type === 'registration'
  ) {
    return false;
  }
  return true;
}

function isDosageSection(section: ConditionSectionInput): boolean {
  if (section.type === 'dosage') return true;
  const title = normalizeForLimits(section.title);
  return /способ\s+применени|режим\s+дозиров|дозировк/u.test(title);
}

function isContraindicationsSection(section: ConditionSectionInput): boolean {
  if (section.type === 'contraindications') return true;
  return /противопоказ/u.test(normalizeForLimits(section.title));
}

function isCautionSection(section: ConditionSectionInput): boolean {
  if (section.type === 'caution' || section.type === 'special-instructions') return true;
  return /осторожн|особ\p{L}*\s+указан/u.test(normalizeForLimits(section.title));
}

function formatMinAgeProse(days: number): string {
  if (days <= 0) return 'с рождения';
  return `с ${formatAgeDays(days, 'genitive')}`;
}

/**
 * Extracts cardiotoxicity, ototoxicity, permitted pediatric age, and dosing regimens from
 * instruction sections.
 */
export function extractDrugClinicalSignals(
  sections: readonly ConditionSectionInput[],
): DrugClinicalExtraction {
  const cardioMentions: ConditionMention[] = [];
  const otoMentions: ConditionMention[] = [];
  const ageMentions: ConditionMention[] = [];
  const regimens: ExtractedInstructionRegimen[] = [];

  let cardioSevere = false;
  let otoSevere = false;

  let contraMaxBelowDays: number | null = null;
  let contraAllChildren = false;
  let dosageMinFromDays: number | null = null;
  let dosageAllowsNewborn = false;
  let hasPediatricDosage = false;
  let hasPediatricCaution = false;

  for (const section of sections) {
    const contra = isContraindicationsSection(section);
    const caution = isCautionSection(section);
    const dosage = isDosageSection(section);
    const toxicityAllowed = isToxicitySection(section);

    for (const chunk of section.chunks) {
      for (const sentence of clausesOf(chunk.text)) {
        const lower = normalizeForLimits(sentence);

        // 1. Cardiotoxicity
        if (
          toxicityAllowed &&
          cardioMentions.length < MAX_TOXICITY_MENTIONS &&
          CARDIOTOXICITY_RE.test(lower)
        ) {
          const severe = contra || CARDIO_SEVERE_RE.test(lower);
          if (severe) cardioSevere = true;
          cardioMentions.push({
            sectionTitle: section.title,
            origin: contra ? 'contraindications' : caution ? 'caution' : 'other',
            text: sentence,
            anchor: chunk.anchor,
            level: severe ? 'contraindicated' : 'caution',
            partial: !contra,
          });
        }

        // 2. Ototoxicity
        if (
          toxicityAllowed &&
          otoMentions.length < MAX_TOXICITY_MENTIONS &&
          OTOTOXICITY_RE.test(lower)
        ) {
          const severe = contra || OTO_SEVERE_RE.test(lower);
          if (severe) otoSevere = true;
          otoMentions.push({
            sectionTitle: section.title,
            origin: contra ? 'contraindications' : caution ? 'caution' : 'other',
            text: sentence,
            anchor: chunk.anchor,
            level: severe ? 'contraindicated' : 'caution',
            partial: !contra,
          });
        }

        // 3. Permitted pediatric age
        if (contra || caution || dosage || section.type === 'indications') {
          const amounts = extractAmountLimits(sentence).filter((item) => item.dimension === 'age');
          const categories = extractCategoryLimits(sentence);
          const mentionsChild =
            amounts.length > 0 ||
            categories.length > 0 ||
            /(?:дет(?!ородн)|ребен|подрост|новорожд)/u.test(lower);

          if (mentionsChild) {
            const negatedInSection = !contra && PEDIATRIC_NEGATION_RE.test(lower);
            if (contra || negatedInSection) {
              for (const limit of amounts) {
                if (
                  (limit.operator === 'below' || limit.operator === 'range') &&
                  limit.upper !== null
                ) {
                  if (limit.upper >= CHILD_AGE_LIMIT_DAYS) {
                    contraAllChildren = true;
                  } else {
                    contraMaxBelowDays =
                      contraMaxBelowDays === null
                        ? limit.upper
                        : Math.max(contraMaxBelowDays, limit.upper);
                  }
                }
              }
              if (
                contra &&
                amounts.length === 0 &&
                categories.some((cat) => cat.category === 'children') &&
                !/до\s+\d+/u.test(lower)
              ) {
                contraAllChildren = true;
              }
            } else if (dosage || section.type === 'indications') {
              if (/(?:новорожденн|с\s+рождени|с\s+первых\s+дней)/u.test(lower)) {
                dosageAllowsNewborn = true;
                hasPediatricDosage = true;
              }
              for (const limit of amounts) {
                if (
                  limit.operator === 'from' &&
                  limit.lower !== null &&
                  limit.lower < CHILD_AGE_LIMIT_DAYS
                ) {
                  hasPediatricDosage = true;
                  dosageMinFromDays =
                    dosageMinFromDays === null
                      ? limit.lower
                      : Math.min(dosageMinFromDays, limit.lower);
                } else if (
                  limit.operator === 'range' &&
                  limit.lower !== null &&
                  limit.lower < CHILD_AGE_LIMIT_DAYS
                ) {
                  hasPediatricDosage = true;
                  dosageMinFromDays =
                    dosageMinFromDays === null
                      ? limit.lower
                      : Math.min(dosageMinFromDays, limit.lower);
                }
              }
              if (
                dosage &&
                DOSE_UNIT_RE.test(lower) &&
                /(?:дет(?!ородн)|ребен|мг\/кг)/u.test(lower)
              ) {
                hasPediatricDosage = true;
              }
            } else if (caution) {
              hasPediatricCaution = true;
            }

            if (
              ageMentions.length < MAX_AGE_MENTIONS &&
              (amounts.length > 0 || categories.length > 0 || (dosage && DOSE_UNIT_RE.test(lower)))
            ) {
              ageMentions.push({
                sectionTitle: section.title,
                origin: contra
                  ? 'contraindications'
                  : dosage
                    ? 'dosage'
                    : caution
                      ? 'caution'
                      : 'other',
                text: sentence,
                anchor: chunk.anchor,
                level:
                  contra || negatedInSection ? 'contraindicated' : dosage ? 'allowed' : 'caution',
                partial: (contra || negatedInSection) && !contraAllChildren,
              });
            }
          }
        }

        // 4. Dosing regimens from dosage section
        if (
          dosage &&
          regimens.length < MAX_REGIMENS &&
          DOSE_UNIT_RE.test(lower) &&
          sentence.length >= 18
        ) {
          const cohort = classifyCohort(lower);
          const duplicateCohortCount = regimens.filter((item) => item.cohort === cohort).length;
          if (duplicateCohortCount < 2) {
            regimens.push({
              cohort,
              cohortLabel: COHORT_LABELS[cohort],
              route: detectRoute(lower),
              text: sentence.length > 260 ? `${sentence.slice(0, 257)}…` : sentence,
              sectionTitle: section.title,
              anchor: chunk.anchor,
            });
          }
        }
      }
    }
  }

  // Synthesize permitted pediatric age verdict deterministically
  let permittedAge: PermittedAgeFinding;
  if (contraAllChildren) {
    permittedAge = {
      status: 'adult-only',
      minAgeDays: CHILD_AGE_LIMIT_DAYS,
      badgeLabel: '18+',
      summary: 'Противопоказан детям до 18 лет по тексту инструкции',
      mentions: ageMentions,
    };
  } else if (contraMaxBelowDays !== null) {
    const minDays =
      dosageMinFromDays !== null
        ? Math.max(contraMaxBelowDays, dosageMinFromDays)
        : contraMaxBelowDays;
    permittedAge = {
      status: hasPediatricCaution ? 'caution' : 'allowed',
      minAgeDays: minDays,
      badgeLabel: formatCompactMinAgeBadge(minDays),
      summary: `Разрешён детям ${formatMinAgeProse(minDays)} (противопоказан младше ${formatAgeDays(contraMaxBelowDays, 'genitive')})`,
      mentions: ageMentions,
    };
  } else if (dosageAllowsNewborn) {
    permittedAge = {
      status: hasPediatricCaution ? 'caution' : 'allowed',
      minAgeDays: 0,
      badgeLabel: formatCompactMinAgeBadge(0),
      summary: 'Применяется у детей с рождения по инструкции',
      mentions: ageMentions,
    };
  } else if (dosageMinFromDays !== null) {
    permittedAge = {
      status: hasPediatricCaution ? 'caution' : 'allowed',
      minAgeDays: dosageMinFromDays,
      badgeLabel: formatCompactMinAgeBadge(dosageMinFromDays),
      summary: `Применяется у детей ${formatMinAgeProse(dosageMinFromDays)} по разделу дозирования`,
      mentions: ageMentions,
    };
  } else if (hasPediatricDosage) {
    permittedAge = {
      status: hasPediatricCaution ? 'caution' : 'allowed',
      minAgeDays: null,
      badgeLabel: 'Детям',
      summary: 'В инструкции приведены детские дозировки',
      mentions: ageMentions,
    };
  } else if (hasPediatricCaution) {
    permittedAge = {
      status: 'caution',
      minAgeDays: null,
      badgeLabel: 'Остор.',
      summary: 'Упоминается осторожность у детей; возрастной порог уточняйте в тексте',
      mentions: ageMentions,
    };
  } else {
    permittedAge = {
      status: 'unknown',
      minAgeDays: null,
      badgeLabel: 'Нет данных',
      summary: 'Явный возрастной порог для детей в инструкции не извлечён',
      mentions: ageMentions,
    };
  }

  const cardiotoxicity: ToxicityFinding =
    cardioMentions.length === 0
      ? {
          kind: 'cardiotoxicity',
          level: 'unknown',
          summary: 'Явных указаний на кардиотоксичность / QTc не найдено',
          mentions: [],
        }
      : {
          kind: 'cardiotoxicity',
          level: cardioSevere ? 'contraindicated' : 'caution',
          summary: cardioSevere
            ? 'Есть выраженные кардиориски / QTc — см. цитаты инструкции'
            : 'Упоминаются кардиориски — требуется контроль ЭКГ / ЧСС',
          mentions: cardioMentions,
        };

  const ototoxicity: ToxicityFinding =
    otoMentions.length === 0
      ? {
          kind: 'ototoxicity',
          level: 'unknown',
          summary: 'Явных указаний на ототоксичность не найдено',
          mentions: [],
        }
      : {
          kind: 'ototoxicity',
          level: otoSevere ? 'contraindicated' : 'caution',
          summary: otoSevere
            ? 'Риск ототоксичности / поражения слуха — см. цитаты инструкции'
            : 'Упоминаются нежелательные реакции со стороны слуха / вестибулярного аппарата',
          mentions: otoMentions,
        };

  return {
    cardiotoxicity,
    ototoxicity,
    permittedAge,
    regimens,
  };
}

export function documentClinicalExtraction(
  document: MedicalDocument,
): DrugClinicalExtraction | null {
  if (document.sourceType !== 'official_drug_instruction') return null;
  return extractDrugClinicalSignals(
    document.sections.map((section) => ({
      type: section.sectionType,
      title: section.title,
      chunks: section.chunks
        .toSorted((left, right) => left.orderIndex - right.orderIndex)
        .map((chunk) => ({ text: chunk.originalText, anchor: chunk.anchor })),
    })),
  );
}
