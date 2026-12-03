/**
 * Privacy-first Capacitor bridge & pure snapshot builder for Signum home-screen widgets
 * and iOS Live Activities (Lock Screen / Dynamic Island).
 *
 * Privacy invariants:
 *   - NEVER places medication names, dosages, diagnoses, or clinical text onto Lock Screen
 *     or home-screen widgets.
 *   - Emits only generic progress counts (`completedCount`, `totalCount`), next check-in time
 *     (`nextCheckInAtMs`), and an optional neutral observation window end (`observationEndsAtMs`).
 *   - Graceful no-op on Web / PWA.
 */

import { Capacitor, registerPlugin } from '@capacitor/core';
import { dayKey, dayPlan } from '@/features/diary/diary-care';
import type { DiaryEntry, DiaryInvitation } from '@/features/diary/diary-model';

export interface SignumPrivateWidgetSnapshot {
  /** Number of today's scheduled items completed so far. */
  readonly completedCount: number;
  /** Total scheduled items for today. */
  readonly totalCount: number;
  /** Unix ms of the next upcoming scheduled check-in/intake today, if any. */
  readonly nextCheckInAtMs?: number | undefined;
  /** Formatted local HH:MM of the next upcoming check-in (e.g. '21:00'). */
  readonly nextCheckInTime?: string | undefined;
  /** Optional neutral observation window end (Unix ms, e.g. 4h after the latest taken intake). */
  readonly observationEndsAtMs?: number | undefined;
  /** Always true in v1: guarantees no medication names appear on Lock Screen / widgets. */
  readonly privacyHidden: true;
  /** Unix ms when this snapshot was built. */
  readonly updatedAtMs: number;
}

export interface LocalMedSignumWidgetPlugin {
  updateSnapshot(snapshot: SignumPrivateWidgetSnapshot): Promise<{ readonly updated: boolean }>;
  clearSnapshot(): Promise<{ readonly cleared: boolean }>;
}

const webFallbackPlugin: LocalMedSignumWidgetPlugin = {
  async updateSnapshot() {
    return { updated: false };
  },
  async clearSnapshot() {
    return { cleared: true };
  },
};

const LocalMedSignumWidget: LocalMedSignumWidgetPlugin = Capacitor.isNativePlatform()
  ? registerPlugin<LocalMedSignumWidgetPlugin>('LocalMedSignumWidget')
  : webFallbackPlugin;

const OBSERVATION_WINDOW_MS = 4 * 3_600_000;

/**
 * Computes a strictly de-identified, privacy-safe widget / Live Activity snapshot for today.
 * Contains zero drug names, zero doses, and zero personal notes.
 */
export function buildPrivateSignumWidgetSnapshot(
  invitation: DiaryInvitation,
  entries: readonly DiaryEntry[],
  now: Date = new Date(),
): SignumPrivateWidgetSnapshot {
  const today = dayKey(now);
  const nowMs = now.getTime();
  const plan = dayPlan(invitation, entries, today, now);

  const totalCount = plan.doses.length + plan.checks.length;
  const completedCount =
    plan.doses.filter((d) => d.state === 'done').length +
    plan.checks.filter((c) => c.state === 'done').length;

  // Find earliest upcoming open slot today (dose or checkpoint), without exposing its drug name.
  let nextCheckInAtMs: number | undefined;
  let nextCheckInTime: string | undefined;
  const considerSlot = (timeStr: string | undefined) => {
    if (!timeStr || !/^\d{2}:\d{2}$/u.test(timeStr)) return;
    const ms = new Date(`${today}T${timeStr}:00`).getTime();
    if (!Number.isFinite(ms) || ms <= nowMs) return;
    if (nextCheckInAtMs === undefined || ms < nextCheckInAtMs) {
      nextCheckInAtMs = ms;
      nextCheckInTime = timeStr;
    }
  };
  for (const dose of plan.doses) {
    if (dose.state === 'open') considerSlot(dose.time.time);
  }
  for (const check of plan.checks) {
    if (check.state === 'open') considerSlot(check.time);
  }

  // If an intake was marked recently (within last 4h), expose a neutral observation countdown.
  let latestTakenMs: number | undefined;
  for (const dose of plan.doses) {
    if (dose.state === 'done' && dose.entry) {
      const ms = Date.parse(dose.entry.at);
      if (
        Number.isFinite(ms) &&
        ms <= nowMs &&
        (latestTakenMs === undefined || ms > latestTakenMs)
      ) {
        latestTakenMs = ms;
      }
    }
  }
  const observationEndsAtMs =
    latestTakenMs !== undefined && nowMs - latestTakenMs < OBSERVATION_WINDOW_MS
      ? latestTakenMs + OBSERVATION_WINDOW_MS
      : undefined;

  return {
    completedCount,
    totalCount,
    ...(nextCheckInAtMs !== undefined ? { nextCheckInAtMs } : {}),
    ...(nextCheckInTime !== undefined ? { nextCheckInTime } : {}),
    ...(observationEndsAtMs !== undefined ? { observationEndsAtMs } : {}),
    privacyHidden: true,
    updatedAtMs: nowMs,
  };
}

export async function pushPrivateSignumWidgetSnapshot(
  snapshot: SignumPrivateWidgetSnapshot,
  plugin: LocalMedSignumWidgetPlugin = LocalMedSignumWidget,
): Promise<boolean> {
  try {
    const res = await plugin.updateSnapshot(snapshot);
    return res.updated === true;
  } catch {
    return false;
  }
}

export async function clearPrivateSignumWidgetSnapshot(
  plugin: LocalMedSignumWidgetPlugin = LocalMedSignumWidget,
): Promise<void> {
  try {
    await plugin.clearSnapshot();
  } catch {
    // Widget clearing is best-effort and never blocks the diary.
  }
}
