import type { PassiveDailySummary, PassiveIntradayDay } from '@localmed/contracts';
import {
  type JoiningAcceptance,
  parseJoiningAcceptances,
} from '@/features/diary/consent/joining-documents';
import { parseStudyAnswer, type StudyAnswer } from '@/features/diary/consent/study-consent';
import {
  type DiarySent,
  type InvitationMergeOutcome,
  mergeInvitation,
  mergeResults,
  type ResultsMerge,
  shareStatus,
} from '@/features/diary/diary-merge';
import {
  DIARY_FORMAT_VERSION,
  type DiaryEntry,
  type DiaryInvitation,
  type DiaryResults,
  MAX_DIARY_ENTRIES,
  parseDiaryEntry,
  parseDiaryInvitation,
  parseDiaryResults,
} from '@/features/diary/diary-model';
import {
  type DiaryPlanChange,
  MAX_PLAN_CHANGE_LINES,
  planChanges,
  prescriptionChanges,
} from '@/features/diary/plan-changes';
import {
  mergePassiveDailySummaries,
  parsePassiveDailySummary,
} from '@/features/diary/telemetry/passive-daily';
import { mergePassiveIntradayDays } from '@/features/diary/telemetry/passive-intraday';

/** Entries live only in the patient's browser; there is no server copy. */
const KEY_PREFIX = 'minimed.diary.v1.';
const INDEX_KEY = `${KEY_PREFIX}index`;
/** Bookkeeping that is not part of the diary itself: what was handed to the doctor, last use. */
const META_PREFIX = 'minimed.diary.meta.v1.';
/** A record that could not be read as a whole is kept here, untouched, before it is repaired. */
const SALVAGE_PREFIX = 'minimed.diary.salvage.v1.';
const UI_KEY = 'minimed.diary.ui.v1';
const MAX_CHAT_PLAN_CHANGES = 30;

export interface DiaryMeta {
  readonly lastOpenedAt?: string;
  readonly sent?: DiarySent;
  /** When the patient had accepted every joining document of a care diary. */
  readonly consentAt?: string;
  /** Each joining document the patient accepted: its wording and when (DIARY26). */
  readonly consents?: readonly JoiningAcceptance[];
  /** The patient's answer about the study of the plan (voluntary; `consent/study-consent.ts`). */
  readonly study?: StudyAnswer;
  /** Doctor's tips the patient has opened (their «?» is gone). */
  readonly tipsRead?: readonly string[];
  /** Marks the doctor deleted (connected diary), kept so they do not vanish without a trace. */
  readonly removedByDoctor?: readonly DiaryRemoval[];
  /** What the doctor's latest plan changed, until the patient closes it on «Сегодня». */
  readonly planChange?: DiaryPlanChange;
  readonly chatPlanChanges?: readonly DiaryPlanChange[];
  /** Explicit patient consent for sharing daily passive wearable/phone summaries with the doctor. */
  readonly passiveTelemetry?: { readonly enabled: boolean; readonly atMs: number };
  /** Separate explicit opt-in consent for sharing 15-min intraday HR/BP (last 14 days) via E2EE. */
  readonly passiveIntraday?: { readonly enabled: boolean; readonly atMs: number };
}

/** A patient's mark the doctor deleted: what it said and when, shown struck out in «Записи». */
export interface DiaryRemoval {
  /** The deleted entry's id. */
  readonly id: string;
  /** The entry's own time. */
  readonly at: string;
  /** How the entry read before it was deleted. */
  readonly line: string;
  /** Plan item and intake time of a deleted intake mark, so «Сегодня» can say what happened. */
  readonly item?: string;
  readonly slot?: string;
  /** When the patient's phone learned of the deletion. */
  readonly removedAt: string;
}

/** Removals kept at most, newest last. */
export const MAX_DIARY_REMOVALS = 200;

/** A meta update; a key set to `undefined` is cleared. */
export type DiaryMetaPatch = { readonly [K in keyof DiaryMeta]?: DiaryMeta[K] | undefined };

/** Page-level state that is not tied to one diary. */
export interface DiaryUiState {
  readonly lastOpenedId?: string;
  /** ISO time the patient dismissed the «add to home screen» card. */
  readonly installDismissedAt?: string;
}

export interface DiarySummary {
  readonly invitation: DiaryInvitation;
  readonly entries: number;
  readonly lastEntryAt: string | undefined;
  readonly lastOpenedAt: string | undefined;
  /** Entries not yet handed to the doctor (new or edited since). */
  readonly unsent: number;
}

export interface DiaryOpenResult {
  readonly results: DiaryResults;
  readonly outcome: InvitationMergeOutcome;
  /** Entries of a damaged record that could not be read and were set aside. */
  readonly salvagedSkipped: number;
}

export interface DiaryStore {
  list(): readonly DiaryInvitation[];
  summaries(): readonly DiarySummary[];
  warnings(): readonly string[];
  /** The stored diary, or undefined when this device has none with that id. */
  read(id: string): DiaryResults | undefined;
  /** Opens a diary from a link: creates it, or merges the link into the stored diary. */
  open(invitation: DiaryInvitation): DiaryOpenResult;
  /** Adds the entries of a saved copy to the stored diary (or creates it). */
  restore(results: DiaryResults): ResultsMerge;
  save(results: DiaryResults): void;
  remove(id: string): void;
  meta(id: string): DiaryMeta;
  setMeta(id: string, patch: DiaryMetaPatch): void;
  ui(): DiaryUiState;
  setUi(patch: Partial<DiaryUiState>): void;
}

function readJson(storage: Storage, key: string): unknown {
  const raw = storage.getItem(key);
  return raw === null ? null : (JSON.parse(raw) as unknown);
}

function scanDiaryIds(storage: Storage): string[] {
  const found: string[] = [];
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (!key || key === INDEX_KEY || !key.startsWith(KEY_PREFIX)) continue;
    const id = key.slice(KEY_PREFIX.length);
    if (id && !found.includes(id)) found.push(id);
  }
  return found;
}

function parseRemovals(value: unknown): DiaryRemoval[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item: unknown) => {
    if (!isRecord(item)) return [];
    const { id, at, line, item: planItem, slot, removedAt } = item;
    if (
      typeof id !== 'string' ||
      typeof at !== 'string' ||
      typeof line !== 'string' ||
      typeof removedAt !== 'string'
    )
      return [];
    return [
      {
        id,
        at,
        line,
        ...(typeof planItem === 'string' ? { item: planItem } : {}),
        ...(typeof slot === 'string' ? { slot } : {}),
        removedAt,
      },
    ];
  });
}

function parsePlanChange(value: unknown): DiaryPlanChange | undefined {
  if (
    !isRecord(value) ||
    typeof value['at'] !== 'string' ||
    !Number.isFinite(Date.parse(value['at'])) ||
    !Array.isArray(value['lines'])
  ) {
    return undefined;
  }
  const lines = value['lines']
    .filter((line): line is string => typeof line === 'string')
    .slice(-MAX_PLAN_CHANGE_LINES);
  const prescriptions = Array.isArray(value['prescriptions'])
    ? value['prescriptions'].flatMap((item: unknown) => {
        if (!isRecord(item) || typeof item['label'] !== 'string') return [];
        return [
          {
            label: item['label'],
            ...(typeof item['before'] === 'string' ? { before: item['before'] } : {}),
            ...(typeof item['after'] === 'string' ? { after: item['after'] } : {}),
          },
        ];
      })
    : [];
  return lines.length || prescriptions.length
    ? { at: value['at'], lines, ...(prescriptions.length ? { prescriptions } : {}) }
    : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseSent(value: unknown): DiarySent | undefined {
  if (!isRecord(value) || typeof value['at'] !== 'string' || !isRecord(value['entries'])) {
    return undefined;
  }
  const entries: Record<string, string> = {};
  for (const [id, fingerprint] of Object.entries(value['entries'])) {
    if (typeof fingerprint === 'string') entries[id] = fingerprint;
  }
  return { at: value['at'], entries };
}

export function createDiaryStore(storage: Storage, now: () => number = Date.now): DiaryStore {
  let lastWarnings: string[] = [];
  const ids = (): string[] => {
    let indexed: string[] = [];
    try {
      const value = readJson(storage, INDEX_KEY);
      if (Array.isArray(value)) {
        indexed = [
          ...new Set(value.filter((id): id is string => typeof id === 'string' && id.length > 0)),
        ];
      }
    } catch {
      // Rebuild the navigation index from the source diary records below.
    }
    const scanned = scanDiaryIds(storage);
    const scannedIds = new Set(scanned);
    const recovered = [
      ...indexed.filter((id) => scannedIds.has(id)),
      ...scanned.filter((id) => !indexed.includes(id)),
    ];
    if (
      recovered.length !== indexed.length ||
      recovered.some((id, index) => id !== indexed[index])
    ) {
      try {
        storage.setItem(INDEX_KEY, JSON.stringify(recovered));
      } catch {
        // The diary records remain the source of truth even if the compact index cannot be rewritten.
      }
    }
    return recovered;
  };

  const meta = (id: string): DiaryMeta => {
    try {
      const value = readJson(storage, META_PREFIX + id);
      if (!isRecord(value)) return {};
      const sent = parseSent(value['sent']);
      const removed = parseRemovals(value['removedByDoctor']);
      const planChange = parsePlanChange(value['planChange']);
      const chatPlanChanges = Array.isArray(value['chatPlanChanges'])
        ? value['chatPlanChanges'].slice(-MAX_CHAT_PLAN_CHANGES).flatMap((item: unknown) => {
            const parsed = parsePlanChange(item);
            return parsed ? [parsed] : [];
          })
        : [];
      const consents = parseJoiningAcceptances(value['consents']);
      const study = parseStudyAnswer(value['study']);
      const rawPassive = value['passiveTelemetry'];
      const passiveTelemetry =
        isRecord(rawPassive) &&
        typeof rawPassive['enabled'] === 'boolean' &&
        typeof rawPassive['atMs'] === 'number' &&
        Number.isSafeInteger(rawPassive['atMs']) &&
        rawPassive['atMs'] > 0
          ? { enabled: rawPassive['enabled'], atMs: rawPassive['atMs'] }
          : undefined;
      const rawIntraday = value['passiveIntraday'];
      const passiveIntraday =
        isRecord(rawIntraday) &&
        typeof rawIntraday['enabled'] === 'boolean' &&
        typeof rawIntraday['atMs'] === 'number' &&
        Number.isSafeInteger(rawIntraday['atMs']) &&
        rawIntraday['atMs'] > 0
          ? { enabled: rawIntraday['enabled'], atMs: rawIntraday['atMs'] }
          : undefined;
      return {
        ...(typeof value['lastOpenedAt'] === 'string'
          ? { lastOpenedAt: value['lastOpenedAt'] }
          : {}),
        ...(sent ? { sent } : {}),
        ...(typeof value['consentAt'] === 'string' ? { consentAt: value['consentAt'] } : {}),
        ...(consents.length ? { consents } : {}),
        ...(study ? { study } : {}),
        ...(Array.isArray(value['tipsRead'])
          ? {
              tipsRead: value['tipsRead'].filter((tip): tip is string => typeof tip === 'string'),
            }
          : {}),
        ...(removed.length ? { removedByDoctor: removed.slice(-MAX_DIARY_REMOVALS) } : {}),
        ...(planChange ? { planChange } : {}),
        ...(chatPlanChanges.length ? { chatPlanChanges } : {}),
        ...(passiveTelemetry ? { passiveTelemetry } : {}),
        ...(passiveIntraday ? { passiveIntraday } : {}),
      };
    } catch {
      return {};
    }
  };

  /**
   * Reads one record. A record that fails whole-record validation keeps its readable entries;
   * the original text is set aside under a salvage key so nothing is lost for good.
   */
  const readRecord = (
    id: string,
  ): { readonly results: DiaryResults; readonly skipped: number } | undefined => {
    const raw = storage.getItem(KEY_PREFIX + id);
    if (raw === null) return undefined;
    try {
      return { results: parseDiaryResults(JSON.parse(raw) as unknown, now()), skipped: 0 };
    } catch (cause) {
      const stored = (() => {
        try {
          return JSON.parse(raw) as unknown;
        } catch {
          return null;
        }
      })();
      if (!isRecord(stored)) throw cause;
      const invitation = parseDiaryInvitation(stored['invitation'], now());
      const rawEntries = Array.isArray(stored['entries']) ? stored['entries'] : [];
      const entries: DiaryEntry[] = [];
      for (const candidate of rawEntries) {
        try {
          const entry = parseDiaryEntry(invitation, candidate, now());
          if (!entries.some((known) => known.id === entry.id)) entries.push(entry);
        } catch {
          // An unreadable entry is skipped; the whole original record is preserved below.
        }
      }
      const rawPassive = Array.isArray(stored['passiveDaily']) ? stored['passiveDaily'] : [];
      const salvagedPassive: PassiveDailySummary[] = [];
      for (const candidate of rawPassive) {
        try {
          salvagedPassive.push(parsePassiveDailySummary(candidate));
        } catch {
          // Skip unreadable passive summaries; original text is preserved under SALVAGE_PREFIX.
        }
      }
      const passiveDaily = mergePassiveDailySummaries([], salvagedPassive);
      try {
        storage.setItem(SALVAGE_PREFIX + id, raw);
      } catch {
        // Without room for the copy the readable entries are still returned.
      }
      return {
        results: {
          v: DIARY_FORMAT_VERSION,
          invitation,
          entries: entries.toSorted((left, right) => left.at.localeCompare(right.at)),
          ...(passiveDaily.length ? { passiveDaily } : {}),
        },
        skipped: rawEntries.length - entries.length,
      };
    }
  };

  const save = (results: DiaryResults): void => {
    if (results.entries.length > MAX_DIARY_ENTRIES) {
      throw new Error('В дневнике слишком много записей. Покажите их врачу и начните новый.');
    }
    storage.setItem(KEY_PREFIX + results.invitation.id, JSON.stringify(results));
    const current = ids();
    if (!current.includes(results.invitation.id)) {
      try {
        storage.setItem(INDEX_KEY, JSON.stringify([...current, results.invitation.id]));
      } catch {
        // The saved diary itself is durable; a later list() can reconstruct the index from keys.
      }
    }
  };

  const setMeta = (id: string, patch: DiaryMetaPatch): void => {
    try {
      storage.setItem(META_PREFIX + id, JSON.stringify({ ...meta(id), ...patch }));
    } catch {
      // Bookkeeping must never block the diary; the worst case is a repeated «not sent» hint.
    }
  };

  const ui = (): DiaryUiState => {
    try {
      const value = readJson(storage, UI_KEY);
      if (!isRecord(value)) return {};
      return {
        ...(typeof value['lastOpenedId'] === 'string'
          ? { lastOpenedId: value['lastOpenedId'] }
          : {}),
        ...(typeof value['installDismissedAt'] === 'string'
          ? { installDismissedAt: value['installDismissedAt'] }
          : {}),
      };
    } catch {
      return {};
    }
  };

  const summaries = (): readonly DiarySummary[] => {
    const warnings: string[] = [];
    const found = ids().flatMap((id): DiarySummary[] => {
      try {
        const record = readRecord(id);
        if (!record) return [];
        const { results } = record;
        const stored = meta(id);
        const status = shareStatus(results.entries, stored.sent);
        return [
          {
            invitation: results.invitation,
            entries: results.entries.length,
            lastEntryAt: results.entries.at(-1)?.at,
            lastOpenedAt: stored.lastOpenedAt,
            unsent: status.unsent + status.changed,
          },
        ];
      } catch {
        // Preserve the raw record for possible recovery; isolate it from the valid diary list.
        warnings.push(`Локальный дневник ${id} повреждён и не открыт.`);
        return [];
      }
    });
    lastWarnings = warnings;
    return found;
  };

  return {
    list() {
      return summaries().map((summary) => summary.invitation);
    },
    summaries,
    warnings() {
      return lastWarnings;
    },
    read(id) {
      return readRecord(id)?.results;
    },
    open(invitation) {
      const incoming = parseDiaryInvitation(invitation, now());
      const record = readRecord(incoming.id);
      if (!record) {
        const results: DiaryResults = {
          v: DIARY_FORMAT_VERSION,
          invitation: incoming,
          entries: [],
        };
        save(results);
        return { results, outcome: 'new', salvagedSkipped: 0 };
      }
      const merged = mergeInvitation(record.results.invitation, incoming, record.results.entries);
      const results: DiaryResults = { ...record.results, invitation: merged.invitation };
      // Persist at once: a patient who opens the link and closes the tab must still find the diary.
      if (
        merged.outcome === 'updated' ||
        merged.invitation.issuedAt !== record.results.invitation.issuedAt ||
        record.skipped > 0
      ) {
        save(results);
      }
      if (merged.outcome === 'updated') {
        const before = record.results.invitation;
        const after = results.invitation;
        const prescriptions = prescriptionChanges(before, after);
        const lines = planChanges(before, after).filter((line) => {
          if (before.issuedAt === after.issuedAt && line === 'Врач обновил дневник') return false;
          return !prescriptions.some(
            ({ label }) =>
              line.startsWith(`${label}: `) ||
              line.startsWith(`Новое: ${label}`) ||
              line === `Отменено: ${label}`,
          );
        });
        if (lines.length || prescriptions.length) {
          const chatPlanChanges = [
            ...(meta(incoming.id).chatPlanChanges ?? []),
            { at: new Date(now()).toISOString(), lines, prescriptions },
          ].slice(-MAX_CHAT_PLAN_CHANGES);
          setMeta(incoming.id, { chatPlanChanges });
        }
      }
      return { results, outcome: merged.outcome, salvagedSkipped: record.skipped };
    },
    restore(copy) {
      const record = readRecord(copy.invitation.id);
      const merge = mergeResults(record?.results, copy);
      save(merge.results);
      return merge;
    },
    save,
    remove(id) {
      storage.removeItem(KEY_PREFIX + id);
      storage.removeItem(META_PREFIX + id);
      storage.removeItem(SALVAGE_PREFIX + id);
      try {
        storage.setItem(INDEX_KEY, JSON.stringify(ids().filter((candidate) => candidate !== id)));
      } catch {
        // A stale index is harmless: list() skips absent records and can rebuild after corruption.
      }
    },
    meta,
    setMeta,
    ui,
    setUi(patch) {
      try {
        storage.setItem(UI_KEY, JSON.stringify({ ...ui(), ...patch }));
      } catch {
        // Remembering the last diary is a convenience only.
      }
    },
  };
}

export function withEntry(results: DiaryResults, entry: DiaryEntry): DiaryResults {
  return {
    ...results,
    entries: [...results.entries, entry].toSorted((left, right) => left.at.localeCompare(right.at)),
  };
}

export function withoutEntry(results: DiaryResults, entryId: string): DiaryResults {
  return { ...results, entries: results.entries.filter((entry) => entry.id !== entryId) };
}

/** Idempotent upsert of daily passive telemetry summaries by local date `YYYY-MM-DD`. */
export function withPassiveDaily(
  results: DiaryResults,
  summaries: readonly PassiveDailySummary[],
): DiaryResults {
  const passiveDaily = mergePassiveDailySummaries(results.passiveDaily, summaries);
  const { passiveDaily: _prev, ...rest } = results;
  return passiveDaily.length ? { ...rest, passiveDaily } : rest;
}

/** Idempotent upsert of opt-in 15-min intraday vitals days (newest 14 days). */
export function withPassiveIntraday(
  results: DiaryResults,
  days: readonly PassiveIntradayDay[],
): DiaryResults {
  const passiveIntraday = mergePassiveIntradayDays(results.passiveIntraday, days);
  const { passiveIntraday: _prev, ...rest } = results;
  return passiveIntraday.length ? { ...rest, passiveIntraday } : rest;
}
