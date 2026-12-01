import { CHILD_AGE_LIMIT_DAYS, formatAgeDays } from '@/features/medication-safety/age-limits';
import type { PediatricAgeStatus } from '@/features/medication-safety/drug-clinical-extract';
import { lookupPediatricOffLabel } from '@/features/medication-safety/pediatric-off-label';
import {
  ageSentences,
  flagsOrigin,
  LIMIT_AGE_BELOW,
  LIMIT_AGE_FROM,
  LIMIT_AGE_RANGE,
  LIMIT_CATEGORY,
  ORIGIN_CAUTION,
  ORIGIN_CONTRAINDICATIONS,
  ORIGIN_DOSAGE,
  ORIGIN_INDICATIONS,
  type SafetyIndex,
} from '@/features/medication-safety/safety-index';

export interface CatalogPediatricSummary {
  readonly status: PediatricAgeStatus;
  readonly label: string;
  readonly minAgeDays: number | null;
  readonly hasOffLabelPediatric: boolean;
}

const MNN_PREFIX = 'esklp.mnn.';

/**
 * Derives a compact pediatric-age summary for a catalog drug directly from the lazy `SafetyIndex`
 * (without opening the full instruction SQLite document) plus the pediatric off-label reference.
 */
export function pediatricSummaryFromSafetyIndex(
  index: SafetyIndex | null | undefined,
  mnnDocumentId: string | null | undefined,
  inn?: string | null,
  tradeName?: string | null,
): CatalogPediatricSummary {
  const hasOffLabelPediatric = Boolean(lookupPediatricOffLabel(inn, tradeName));
  if (!index || !mnnDocumentId) {
    return {
      status: 'unknown',
      label: hasOffLabelPediatric ? 'Off-label' : '—',
      minAgeDays: null,
      hasOffLabelPediatric,
    };
  }
  const slug = mnnDocumentId.startsWith(MNN_PREFIX)
    ? mnnDocumentId.slice(MNN_PREFIX.length)
    : mnnDocumentId;
  const cardIndex = index.cardBySlug.get(slug);
  if (cardIndex === undefined) {
    return {
      status: 'unknown',
      label: hasOffLabelPediatric ? 'Off-label' : '—',
      minAgeDays: null,
      hasOffLabelPediatric,
    };
  }
  const docIds = index.documentsOfCard.get(cardIndex);
  const bestDocId = docIds?.[0];
  if (!bestDocId) {
    return {
      status: 'unknown',
      label: hasOffLabelPediatric ? 'Off-label' : '—',
      minAgeDays: null,
      hasOffLabelPediatric,
    };
  }

  const sentences = ageSentences(index, bestDocId);
  let contraAllChildren = false;
  let contraMaxBelowDays: number | null = null;
  let dosageMinFromDays: number | null = null;
  let hasPediatricDosage = false;
  let hasCaution = false;

  for (const sentence of sentences) {
    const origin = flagsOrigin(sentence.flags);
    for (const limit of sentence.limits) {
      if (origin === ORIGIN_CONTRAINDICATIONS) {
        if (limit.code === LIMIT_AGE_BELOW) {
          if (limit.upper >= CHILD_AGE_LIMIT_DAYS) contraAllChildren = true;
          else if (limit.upper > 0) {
            contraMaxBelowDays =
              contraMaxBelowDays === null ? limit.upper : Math.max(contraMaxBelowDays, limit.upper);
          }
        } else if (limit.code === LIMIT_CATEGORY && limit.lower === 3) {
          // AGE_CATEGORIES[3] === 'children'
          contraAllChildren = true;
        }
      } else if (origin === ORIGIN_DOSAGE || origin === ORIGIN_INDICATIONS) {
        if (
          (limit.code === LIMIT_AGE_FROM || limit.code === LIMIT_AGE_RANGE) &&
          limit.lower < CHILD_AGE_LIMIT_DAYS
        ) {
          hasPediatricDosage = true;
          dosageMinFromDays =
            dosageMinFromDays === null ? limit.lower : Math.min(dosageMinFromDays, limit.lower);
        } else if (limit.code === LIMIT_CATEGORY) {
          hasPediatricDosage = true;
        }
      } else if (origin === ORIGIN_CAUTION) {
        hasCaution = true;
      }
    }
  }

  if (contraAllChildren) {
    return {
      status: 'adult-only',
      label: '18+',
      minAgeDays: CHILD_AGE_LIMIT_DAYS,
      hasOffLabelPediatric,
    };
  }
  if (contraMaxBelowDays !== null) {
    const minDays =
      dosageMinFromDays !== null
        ? Math.max(contraMaxBelowDays, dosageMinFromDays)
        : contraMaxBelowDays;
    return {
      status: hasCaution ? 'caution' : 'allowed',
      label: `С ${formatAgeDays(minDays)}`,
      minAgeDays: minDays,
      hasOffLabelPediatric,
    };
  }
  if (dosageMinFromDays !== null) {
    return {
      status: hasCaution ? 'caution' : 'allowed',
      label: dosageMinFromDays <= 0 ? 'С рождения' : `С ${formatAgeDays(dosageMinFromDays)}`,
      minAgeDays: dosageMinFromDays,
      hasOffLabelPediatric,
    };
  }
  if (hasPediatricDosage) {
    return {
      status: hasCaution ? 'caution' : 'allowed',
      label: 'Детям',
      minAgeDays: null,
      hasOffLabelPediatric,
    };
  }
  if (hasCaution) {
    return {
      status: 'caution',
      label: 'С остор.',
      minAgeDays: null,
      hasOffLabelPediatric,
    };
  }
  return {
    status: 'unknown',
    label: hasOffLabelPediatric ? 'Off-label' : '—',
    minAgeDays: null,
    hasOffLabelPediatric,
  };
}
