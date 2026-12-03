/**
 * Patient-facing consent facts and 7-day "Что именно видит врач" preview builder for passive
 * daily telemetry (`PassiveDailySummary`).
 *
 * Pure module: zero DOM, zero network, zero storage, zero `Date.now()` calls.
 * Missing sensor channels always render as `'—'` and are never coerced to `0`.
 */
import type { PassiveDailySummary } from '@localmed/contracts';

import { pluralize } from '@/diary/diary-format';
import {
  localDayIndex,
  localDayKeyFromMs,
  MS_PER_DAY,
  MS_PER_MINUTE,
  sleepOnsetOffsetMin,
} from '@/features/diary/telemetry/passive-daily';

export const PASSIVE_TELEMETRY_CONSENT_VERSION = 'passive-2026-11-29';
export const PASSIVE_INTRADAY_CONSENT_VERSION = 'passive-intraday-2026-12-01';

export const PASSIVE_INTRADAY_CONSENT = {
  version: PASSIVE_INTRADAY_CONSENT_VERSION,
  title: 'Подробный пульс и АД по 15 минут',
  summary:
    'Отдельное согласие: врачу в зашифрованном виде (E2EE) передаются 15-минутные интервалы пульса и разовые замеры давления только за последние 14 дней для сопоставления со временем приёма лекарств. Интервалы тренировок помечаются отдельно. Без этого согласия подробный пульс остаётся только на вашем устройстве.',
} as const;

export interface PassiveTelemetrySetupGuide {
  readonly id: 'android' | 'ios' | 'pwa';
  readonly title: string;
  readonly steps: readonly string[];
}

export const PASSIVE_TELEMETRY_CONSENT = {
  version: PASSIVE_TELEMETRY_CONSENT_VERSION,
  title: 'Данные браслета и шагомера',
  summary:
    'Врачу в зашифрованном виде передаются только суточные итоги: длительность и время начала сна, число шагов и ночной пульс покоя. Геолокация, фазы сна и сырые потоки датчиков не собираются, а передачу можно отключить в любой момент.',
  setupSteps: [
    {
      id: 'android',
      title: 'Android (Mi Fitness / Zepp Life → Health Connect)',
      steps: [
        'Включите выгрузку в Health Connect в настройках Mi Fitness или Zepp Life.',
        'Разрешите Signum чтение сна, шагов и пульса в Health Connect.',
      ],
    },
    {
      id: 'ios',
      title: 'iPhone и Apple Watch (Apple Health)',
      steps: [
        'Разрешите Signum доступ к разделам «Сон», «Шаги» и «Пульс покоя» в Apple Health.',
        'Для стороннего браслета включите запись его данных в Apple Health.',
      ],
    },
    {
      id: 'pwa',
      title: 'Браузер (Signum PWA)',
      steps: [
        'Signum PWA полностью работает без браслета и шагомера: дневник самочувствия и лекарств остаётся доступным.',
        'Автоматическая синхронизация с часами и шагомером доступна в приложении Signum (Android и iOS).',
      ],
    },
  ] satisfies readonly PassiveTelemetrySetupGuide[],
} as const;

export interface DoctorPreviewDay {
  readonly dayKey: string;
  readonly dayStartMs: number;
  readonly dateLabel: string;
  readonly hasData: boolean;
  readonly wearableConnected: boolean;
  readonly sourceLabel: string;
  readonly sleepText: string;
  readonly stepsText: string;
  readonly hrText: string;
  readonly completenessPct: number | null;
}

const PREVIEW_DAYS = 7;
const MINUTES_PER_DAY = 1440;

const SHORT_MONTHS_RU = [
  'янв',
  'фев',
  'мар',
  'апр',
  'мая',
  'июн',
  'июл',
  'авг',
  'сен',
  'окт',
  'ноя',
  'дек',
] as const;

function formatShortDateFromDayIndex(dayIndex: number): string {
  const date = new Date(dayIndex * MS_PER_DAY);
  const day = date.getUTCDate();
  const month = SHORT_MONTHS_RU[date.getUTCMonth()] ?? '';
  return `${day} ${month}`;
}

/** Formats a Unix ms timestamp as a short Russian calendar date (e.g. `'29 ноя'`). */
export function formatShortPassiveDate(atMs: number, tzOffsetMin?: number): string {
  if (!Number.isFinite(atMs)) return '';
  const resolvedTz =
    tzOffsetMin !== undefined && Number.isFinite(tzOffsetMin)
      ? Math.trunc(tzOffsetMin)
      : -new Date(atMs).getTimezoneOffset() || 0;
  return formatShortDateFromDayIndex(localDayIndex(atMs, resolvedTz));
}

function formatClockMinutes(minutesFromMidnight: number): string {
  const normalized =
    ((Math.round(minutesFromMidnight) % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  const hours = Math.floor(normalized / 60);
  const mins = normalized % 60;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

function formatDurationMinutes(durationMin: number): string {
  const total = Math.max(1, Math.round(durationMin));
  const hours = Math.floor(total / 60);
  const mins = total % 60;
  if (hours > 0 && mins > 0) return `${hours} ч ${mins} мин`;
  if (hours > 0) return `${hours} ч`;
  return `${mins} мин`;
}

function formatSleepText(summary: PassiveDailySummary | undefined): string {
  if (!summary?.sleep) return '—';
  const onsetMin = sleepOnsetOffsetMin(summary);
  if (onsetMin === null || !Number.isFinite(onsetMin)) return '—';
  return `${formatDurationMinutes(summary.sleep.durationMin)} · с ${formatClockMinutes(onsetMin)}`;
}

function formatStepsText(summary: PassiveDailySummary | undefined): string {
  if (!summary?.activity) return '—';
  const steps = Math.max(0, Math.trunc(summary.activity.steps));
  const grouped = String(steps).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${grouped} ${pluralize(steps, 'шаг', 'шага', 'шагов')}`;
}

function formatHrText(summary: PassiveDailySummary | undefined): string {
  const hr = summary?.cardio?.sleepMeanHr ?? summary?.cardio?.restingHr;
  if (hr === undefined || !Number.isFinite(hr)) return '—';
  return `${Math.round(hr)} уд/мин`;
}

function formatSourceLabel(summary: PassiveDailySummary | undefined): string {
  if (!summary) return 'Нет данных';
  if (!summary.wearableConnected) return 'Только телефон';
  const label = summary.deviceLabel?.trim();
  return label ? label : 'Браслет';
}

function resolveTimezoneOffset(
  summaries: readonly PassiveDailySummary[],
  nowMs: number,
  tzOffsetMin: number | undefined,
): number {
  if (tzOffsetMin !== undefined && Number.isFinite(tzOffsetMin)) {
    return Math.trunc(tzOffsetMin);
  }
  let latest: PassiveDailySummary | undefined;
  for (const item of summaries) {
    if (!latest || item.dayStartMs > latest.dayStartMs) latest = item;
  }
  if (latest) return latest.tzOffsetMin;
  return -new Date(nowMs).getTimezoneOffset() || 0;
}

function preferSummary(existing: PassiveDailySummary, incoming: PassiveDailySummary): boolean {
  if (incoming.capturedAtMs > existing.capturedAtMs) return true;
  if (incoming.capturedAtMs < existing.capturedAtMs) return false;
  if (incoming.completeness > existing.completeness) return true;
  if (incoming.completeness < existing.completeness) return false;
  return incoming.wearableConnected && !existing.wearableConnected;
}

/**
 * Builds the 7-day preview (newest first) of exact daily summaries visible to the doctor.
 * Missing sleep, activity, or nocturnal HR channels stay `'—'` and never collapse to `0`.
 */
export function buildDoctorTelemetryPreview(
  summaries: readonly PassiveDailySummary[],
  nowMs: number,
  tzOffsetMin?: number,
): readonly DoctorPreviewDay[] {
  const safeNowMs = Number.isFinite(nowMs) ? nowMs : 0;
  const resolvedTz = resolveTimezoneOffset(summaries, safeNowMs, tzOffsetMin);
  const todayIndex = localDayIndex(safeNowMs, resolvedTz);

  const byDayIndex = new Map<number, PassiveDailySummary>();
  for (const summary of summaries) {
    const index = localDayIndex(summary.dayStartMs, summary.tzOffsetMin);
    const current = byDayIndex.get(index);
    if (!current || preferSummary(current, summary)) {
      byDayIndex.set(index, summary);
    }
  }

  const rows: DoctorPreviewDay[] = [];
  for (let offset = 0; offset < PREVIEW_DAYS; offset += 1) {
    const dayIndex = todayIndex - offset;
    const summary = byDayIndex.get(dayIndex);
    const dayStartMs = summary?.dayStartMs ?? dayIndex * MS_PER_DAY - resolvedTz * MS_PER_MINUTE;
    const summaryTz = summary?.tzOffsetMin ?? resolvedTz;

    rows.push({
      dayKey: localDayKeyFromMs(dayStartMs, summaryTz),
      dayStartMs,
      dateLabel: formatShortDateFromDayIndex(dayIndex),
      hasData: summary !== undefined,
      wearableConnected: summary?.wearableConnected ?? false,
      sourceLabel: formatSourceLabel(summary),
      sleepText: formatSleepText(summary),
      stepsText: formatStepsText(summary),
      hrText: formatHrText(summary),
      completenessPct:
        summary !== undefined
          ? Math.round(Math.max(0, Math.min(1, summary.completeness)) * 100)
          : null,
    });
  }

  return rows;
}
