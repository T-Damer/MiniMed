/**
 * The doctor's connected diaries: every patient the doctor curates, decrypted on this device.
 * Creates patients and pairing codes, writes plans, profiles and corrections, manages curators
 * and rotates the patient's key after a removal (ADR-0026 §5). No Solid here: the dashboard
 * subscribes to changes.
 */

import type {
  DiaryAlert,
  DiaryDeviceKind,
  DiaryMediaSignal,
  DiaryPatientDetail,
  DiaryPatientSummary,
  DiaryPresenceEvent,
  DiaryRecordsNotice,
  DiaryRole,
  DiaryWrappedKey,
} from '@localmed/contracts';
import { DiaryPresenceEventSchema } from '@localmed/contracts';
import {
  newDataKey,
  newPairingSecret,
  pairingProofHash,
  publicIdentity,
  randomId,
  sealPairingKeys,
  unwrapDataKey,
  wrapDataKey,
} from '@localmed/diary-sync';
import {
  DiaryApiError,
  diaryAlerts,
  diaryChanges,
  diaryDoctors,
  diaryLiveMode,
  diaryPatients,
  isOffline,
} from '@/features/diary/connected/diary-api';
import { writeDiaryChat } from '@/features/diary/connected/diary-chat';
import {
  applyRevisions,
  type DiaryProfile,
  type DiaryRecordRevision,
  type DiaryReplica,
  EMPTY_REPLICA,
  entryRecordId,
  PLAN_RECORD,
  PROFILE_RECORD,
} from '@/features/diary/connected/diary-replica';
import { DiarySession, type Keyring } from '@/features/diary/connected/diary-session';
import {
  type DoctorSession,
  doctorApi,
  keepOfflineCopy,
  readOfflineCopy,
} from '@/features/diary/connected/doctor-account';
import {
  diaryMediaIce,
  type LiveMediaSignal,
  pushMediaSignal,
  readMediaSignal,
} from '@/features/diary/connected/media-signaling';
import { pairingLink } from '@/features/diary/connected/patient-connection';
import { connectedDiaryPageUrl, diaryServiceBase } from '@/features/diary/diary-links';
import { type PastMedication, pastMedRecordId } from '@/features/diary/diary-med-history';
import type { DiaryEntry, DiaryInvitation } from '@/features/diary/diary-model';
import { visitRecordId } from '@/features/diary/diary-visit-scales';
import { mergeInvitations, type PlanMerge } from '@/features/diary/plan-merge';
import { backgroundManager } from '@/managers/background-manager';

/**
 * What a new plan tells the patient's phone: «tip» when it only adds tips to the plan the phone
 * has, otherwise «plan». The text of the tip never leaves the encrypted record.
 */
export function planNotice(
  before: DiaryInvitation | undefined,
  after: DiaryInvitation,
): DiaryRecordsNotice {
  if (!before) return 'plan';
  const known = new Set((before.tips ?? []).map((tip) => tip.id));
  const added = (after.tips ?? []).some((tip) => !known.has(tip.id));
  const rest = ({ tips: _tips, issuedAt: _issued, ...other }: DiaryInvitation) =>
    JSON.stringify(other);
  return added && rest(before) === rest(after) ? 'tip' : 'plan';
}

export interface DoctorPatient {
  readonly summary: DiaryPatientSummary;
  readonly replica: DiaryReplica;
  /** Records this device could not verify or decrypt. */
  readonly refused: number;
}

type Listener = () => void;

/** No network, or a gateway that cannot reach the service: the offline copy stands in. */
function unreachable(cause: unknown): boolean {
  return (
    isOffline(cause) || (cause instanceof DiaryApiError && [502, 503, 504].includes(cause.status))
  );
}

/** The offline copy's form: the replica's maps and sets as arrays. */
interface OfflineSnapshot {
  readonly v: 1;
  readonly alerts: readonly DiaryAlert[];
  readonly patients: readonly {
    readonly summary: DiaryPatientSummary;
    readonly refused: number;
    readonly replica: Omit<DiaryReplica, 'entries' | 'entryAuthors' | 'tipsRead' | 'revs'> & {
      readonly entries: readonly (readonly [string, DiaryEntry])[];
      readonly entryAuthors: readonly (readonly [string, string])[];
      readonly tipsRead: readonly string[];
      readonly revs: readonly (readonly [string, number])[];
    };
  }[];
}

function toSnapshot(
  patients: readonly DoctorPatient[],
  alerts: readonly DiaryAlert[],
): OfflineSnapshot {
  return {
    v: 1,
    alerts,
    patients: patients.map(({ summary, refused, replica }) => ({
      summary,
      refused,
      replica: {
        ...replica,
        entries: [...replica.entries],
        entryAuthors: [...replica.entryAuthors],
        tipsRead: [...replica.tipsRead],
        revs: [...replica.revs],
      },
    })),
  };
}

function fromSnapshot(snapshot: OfflineSnapshot): readonly DoctorPatient[] {
  return snapshot.patients.map(({ summary, refused, replica }) => ({
    // Nobody is «online» in a copy: presence is only known live.
    summary: { ...summary, online: false },
    refused,
    replica: {
      ...replica,
      entries: new Map(replica.entries),
      entryAuthors: new Map(replica.entryAuthors),
      tipsRead: new Set(replica.tipsRead),
      revs: new Map(replica.revs),
    },
  }));
}

/** `poll` mode (ADR-0027): how often the change counter is read, and the full re-read for presence. */
const POLL_MS = 20_000;
const PRESENCE_MS = 3 * 60_000;
/** How often a list shown from the offline copy tries the service again. */
const OFFLINE_RETRY_MS = 30_000;
/** A list read this recently is not read again when the doctor comes back to it. */
const QUIET_REFRESH_MS = 15_000;

export class DoctorDiaries {
  async sendChat(patientId: string, recordId: string, text: string): Promise<void> {
    const entry = this.entries.get(patientId);
    if (!entry) throw new DiaryApiError(404, 'Пациент не найден.');
    await writeDiaryChat(
      this.api,
      {
        patientId,
        author: `d:${this.doctorId}`,
        signKey: this.session.identity.sign.privateKey,
        keyring: await this.keyring(entry.summary),
      },
      recordId,
      text,
    );
  }
  private readonly mediaListeners = new Map<string, (signal: LiveMediaSignal) => void>();

  listenMedia(
    patientId: string,
    requestId: string,
    listener: (signal: LiveMediaSignal) => void,
  ): () => void {
    const key = `${patientId}:${requestId}`;
    this.mediaListeners.set(key, listener);
    return () => {
      this.mediaListeners.delete(key);
    };
  }

  private applyMedia(patientId: string, revisions: readonly DiaryRecordRevision[]): void {
    if (!this.mediaListeners.size) return;
    for (const revision of revisions) {
      const signal = readMediaSignal(revision);
      if (signal) this.mediaListeners.get(`${patientId}:${signal.requestId}`)?.(signal);
    }
  }

  mediaIce(patientId: string): Promise<RTCConfiguration> {
    return diaryMediaIce(this.api, patientId);
  }

  async signalMedia(
    patientId: string,
    requestId: string,
    signal: DiaryMediaSignal,
    offerSeq?: number,
  ): Promise<number> {
    const entry = this.entries.get(patientId);
    if (!entry) throw new DiaryApiError(404, 'Пациент не найден.');
    return pushMediaSignal(
      this.api,
      {
        patientId,
        author: `d:${this.doctorId}`,
        signKey: this.session.identity.sign.privateKey,
        keyring: await this.keyring(entry.summary),
      },
      requestId,
      signal,
      offerSeq,
    );
  }
  private readonly api;
  private readonly entries = new Map<string, DoctorPatient>();
  private readonly sessions = new Map<string, DiarySession>();
  /** Patients whose replica is built from this session's pulls (the offline copy's are not). */
  private readonly pulled = new Set<string>();
  private readonly listeners = new Set<Listener>();
  private alertList: readonly DiaryAlert[] = [];
  private events: EventSource | undefined;
  private live = false;
  private stopPolling: (() => void) | undefined;
  /** Something is on screen: the first network read, or the copy that stands in for it. */
  private loaded = false;
  /** A network read has finished: what is on screen is live, not a copy. */
  private fresh = false;
  private refreshedAt = 0;
  /** The read that is running or queued last: reads go one after another, never side by side. */
  private reading: Promise<void> | undefined;
  /** The copy kept on this device is being read (or was): one read serves every caller. */
  private copy: Promise<boolean> | undefined;
  /** When the copy was saved, while it stands in for a read that has not finished. */
  private copyAt: string | undefined;
  /** When the copy on screen was saved, once the service could not be reached. */
  private offlineAt: string | undefined;
  private copyTimer: number | undefined;
  private stopRetry: (() => void) | undefined;
  private stopVisible: (() => void) | undefined;

  constructor(readonly session: DoctorSession) {
    this.api = doctorApi(session);
  }

  get doctorId(): string {
    return this.session.doctor.id;
  }

  isLoaded(): boolean {
    return this.loaded;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }

  patients(): readonly DoctorPatient[] {
    return [...this.entries.values()].toSorted((left, right) => {
      if (left.summary.openAlerts !== right.summary.openAlerts) {
        return right.summary.openAlerts - left.summary.openAlerts;
      }
      return (right.summary.lastRecordAt ?? right.summary.createdAt).localeCompare(
        left.summary.lastRecordAt ?? left.summary.createdAt,
      );
    });
  }

  patient(id: string): DoctorPatient | undefined {
    return this.entries.get(id);
  }

  alerts(): readonly DiaryAlert[] {
    return this.alertList;
  }

  private async keyring(summary: DiaryPatientSummary): Promise<Keyring> {
    const keys = new Map<number, Uint8Array<ArrayBuffer>>();
    for (const key of summary.keys) {
      keys.set(key.epoch, await unwrapDataKey(key.wrapped, this.session.identity.wrap.privateKey));
    }
    return { keys, current: summary.epoch };
  }

  private async sessionFor(summary: DiaryPatientSummary): Promise<DiarySession> {
    const existing = this.sessions.get(summary.id);
    const keyring = await this.keyring(summary);
    if (existing) {
      existing.setKeyring(keyring);
      return existing;
    }
    const session = new DiarySession(
      this.api,
      summary.id,
      `d:${this.doctorId}`,
      this.session.identity.sign.privateKey,
      keyring,
      undefined,
      async () => {
        const fresh = (await diaryPatients.list(this.api)).find((item) => item.id === summary.id);
        return fresh ? this.keyring(fresh) : keyring;
      },
    );
    this.sessions.set(summary.id, session);
    return session;
  }

  /** Pulls one patient's new records into its replica. */
  private async load(summary: DiaryPatientSummary): Promise<void> {
    // A patient taken from the copy is only for looking at: the first pull starts from the records.
    const previous = this.pulled.has(summary.id) ? this.entries.get(summary.id) : undefined;
    if (summary.status === 'pending' || summary.status === 'withdrawn') {
      this.entries.set(summary.id, {
        summary,
        replica:
          summary.status === 'withdrawn' ? EMPTY_REPLICA : (previous?.replica ?? EMPTY_REPLICA),
        refused: 0,
      });
      if (summary.status === 'withdrawn') this.sessions.delete(summary.id);
      return;
    }
    // Only a live replica has a trusted cursor. An offline snapshot still needs its first pull.
    if (
      previous?.summary.status === 'active' &&
      previous.summary.epoch === summary.epoch &&
      this.sessions.get(summary.id)?.snapshot().cursor === summary.lastSeq
    ) {
      this.entries.set(summary.id, { ...previous, summary });
      return;
    }
    const session = await this.sessionFor(summary);
    const pulled = await session.pull();
    this.applyMedia(summary.id, pulled.revisions);
    this.pulled.add(summary.id);
    this.entries.set(summary.id, {
      summary,
      replica: applyRevisions(previous?.replica ?? EMPTY_REPLICA, pulled.revisions),
      refused: (previous?.refused ?? 0) + pulled.refused,
    });
  }

  /**
   * Reads every patient again. The first read of a session shows the copy kept on this device at
   * once, when there is one, and replaces it when the service answers. Without a network the copy
   * stays (`offlineSince()` then says from when) and the service is tried again later. A call
   * while a read runs waits for it and then reads again.
   */
  refresh(): Promise<void> {
    const chain = (this.reading ?? Promise.resolve()).then(() => this.readAll());
    const settled = chain.then(
      () => undefined,
      () => undefined,
    );
    this.reading = settled;
    // Cleared before the caller continues, so a call made right after this one is not held back.
    return chain.finally(() => {
      if (this.reading === settled) this.reading = undefined;
    });
  }

  private async readAll(): Promise<void> {
    if (!this.loaded) void this.showCopy();
    try {
      const [summaries, alerts] = await Promise.all([
        diaryPatients.list(this.api),
        diaryAlerts.list(this.api),
      ]);
      const seen = new Set(summaries.map((summary) => summary.id));
      for (const id of this.entries.keys()) if (!seen.has(id)) this.entries.delete(id);
      await Promise.all(summaries.map((summary) => this.load(summary)));
      this.alertList = alerts;
    } catch (cause) {
      if (!unreachable(cause) || this.fresh || this.offlineAt !== undefined) throw cause;
      if (!(await this.showCopy())) throw cause;
      this.goOffline();
      return;
    }
    this.fresh = true;
    this.loaded = true;
    this.offlineAt = undefined;
    this.copyAt = undefined;
    this.refreshedAt = Date.now();
    this.stopRetry?.();
    this.stopRetry = undefined;
    this.emit();
    this.keepCopy();
  }

  /**
   * Reads again in the background, for a list the doctor comes back to: nothing happens before
   * the first live read, while a read runs, or when one finished moments ago, and a failure leaves
   * the list as it is.
   */
  refreshQuietly(maxAgeMs: number = QUIET_REFRESH_MS): void {
    if (!this.fresh || this.reading || Date.now() - this.refreshedAt < maxAgeMs) return;
    this.refresh().catch((cause: unknown) => {
      console.warn('Дневники: тихое обновление не удалось', cause);
    });
  }

  /** When the copy on screen was saved; undefined while the list is live. */
  offlineSince(): string | undefined {
    return this.offlineAt;
  }

  /** The copy kept on this device goes on screen, unless the live list got there first. */
  private showCopy(): Promise<boolean> {
    this.copy ??= this.readCopy();
    return this.copy;
  }

  private async readCopy(): Promise<boolean> {
    const copy = await readOfflineCopy(this.session).catch((cause: unknown) => {
      console.warn('Дневники: копия без сети не открылась', cause);
      return undefined;
    });
    if (!copy || this.fresh) return false;
    try {
      const snapshot = JSON.parse(copy.text) as OfflineSnapshot;
      if (snapshot.v !== 1) return false;
      for (const patient of fromSnapshot(snapshot)) this.entries.set(patient.summary.id, patient);
      this.alertList = snapshot.alerts;
    } catch (cause) {
      console.warn('Дневники: копия без сети не разобрана', cause);
      return false;
    }
    this.loaded = true;
    this.copyAt = copy.savedAt;
    this.emit();
    return true;
  }

  /** The service could not be reached: the copy on screen says so, and the service is tried again. */
  private goOffline(): void {
    this.offlineAt = this.copyAt;
    this.emit();
    const back = (): void => {
      if (!backgroundManager.visible()) return;
      this.refresh()
        .then(() => this.connectLive())
        .catch((cause: unknown) => {
          console.warn('Дневники: обновление после возвращения сети не удалось', cause);
        });
    };
    // Back on the network, or the service up again: whichever comes first, only while visible.
    let timer: number | undefined;
    const syncTimer = (visible: boolean): void => {
      if (visible && timer === undefined) {
        timer = window.setInterval(back, OFFLINE_RETRY_MS);
      } else if (!visible && timer !== undefined) {
        window.clearInterval(timer);
        timer = undefined;
      }
    };
    syncTimer(backgroundManager.visible());
    const stopBg = backgroundManager.subscribe((visible) => {
      syncTimer(visible);
      if (visible) back();
    });
    window.addEventListener('online', back);
    this.stopRetry = () => {
      if (timer !== undefined) window.clearInterval(timer);
      stopBg();
      window.removeEventListener('online', back);
    };
  }

  /** Saves the list for work without a network, at most once every few seconds. */
  private keepCopy(): void {
    if (this.copyTimer !== undefined) return;
    this.copyTimer = window.setTimeout(() => {
      this.copyTimer = undefined;
      const text = JSON.stringify(toSnapshot(this.patients(), this.alertList));
      keepOfflineCopy(this.session, text).catch((cause: unknown) => {
        console.warn('Дневники: копия без сети не сохранена', cause);
      });
    }, 2000);
  }

  async refreshPatient(id: string): Promise<void> {
    const summary = (await diaryPatients.list(this.api)).find((item) => item.id === id);
    if (!summary) {
      this.entries.delete(id);
    } else {
      await this.load(summary);
    }
    this.alertList = await diaryAlerts.list(this.api);
    this.emit();
    this.keepCopy();
  }

  /**
   * Live updates while the dashboard is open: the server's event stream, or (ADR-0027 `poll` mode)
   * its change counter read every `POLL_MS` while the page is visible, plus a full re-read every
   * `PRESENCE_MS` for who is online.
   */
  connectLive(): void {
    if (this.live) return;
    this.live = true;
    diaryLiveMode(this.api)
      .then((mode) => {
        if (!this.live) return;
        if (mode === 'poll') this.startPolling();
        else this.openStream();
      })
      .catch((cause: unknown) => {
        this.live = false;
        console.warn('Дневники: режим обновлений не узнать', cause);
      });
  }

  private startPolling(): void {
    let seen: number | undefined;
    let fullAt = Date.now();
    const tick = async (): Promise<void> => {
      if (!backgroundManager.visible()) return;
      const n = await diaryChanges(this.api);
      const stale = Date.now() - fullAt >= PRESENCE_MS;
      if ((seen !== undefined && n !== seen) || stale) {
        fullAt = Date.now();
        await this.refresh();
      }
      seen = n;
    };
    const run = (): void => {
      if (!backgroundManager.visible()) return;
      tick().catch((cause: unknown) => console.warn('Дневники: опрос не удался', cause));
    };
    let timer: number | undefined;
    const syncTimer = (visible: boolean): void => {
      if (visible && timer === undefined) {
        timer = window.setInterval(run, POLL_MS);
      } else if (!visible && timer !== undefined) {
        window.clearInterval(timer);
        timer = undefined;
      }
    };
    syncTimer(backgroundManager.visible());
    const stopBg = backgroundManager.subscribe((visible) => {
      syncTimer(visible);
      if (visible) run();
    });
    run();
    this.stopPolling = () => {
      if (timer !== undefined) window.clearInterval(timer);
      stopBg();
    };
  }

  private openStream(): void {
    if (this.events || typeof EventSource === 'undefined') return;
    const attach = (): void => {
      if (this.events || !this.live || !backgroundManager.visible()) return;
      const url = `${diaryServiceBase()}/api/events?token=${encodeURIComponent(this.session.token)}`;
      const events = new EventSource(url);
      const onPatient = (event: MessageEvent<string>): void => {
        const data = JSON.parse(event.data) as { patientId?: string };
        const run = data.patientId ? this.refreshPatient(data.patientId) : this.refresh();
        run.catch((cause: unknown) => console.warn('Дневники: обновление не удалось', cause));
      };
      for (const name of ['records', 'alert', 'members', 'invite', 'device']) {
        events.addEventListener(name, onPatient as EventListener);
      }
      // Presence carries the new state itself (no content): patch the summary, no refetch.
      events.addEventListener('presence', ((event: MessageEvent<string>) => {
        const parsed = DiaryPresenceEventSchema.safeParse(JSON.parse(event.data));
        if (parsed.success) this.applyPresence(parsed.data);
        else console.warn('Дневники: событие присутствия не разобрано');
      }) as EventListener);
      this.events = events;
    };
    const detach = (): void => {
      this.events?.close();
      this.events = undefined;
    };
    attach();
    // Pause SSE while hidden/screen-locked so mobile radio stays asleep; refresh and reconnect on return.
    const stopBg = backgroundManager.subscribe((visible) => {
      if (visible) {
        attach();
        // Events sent while disconnected cannot be replayed, even on a short absence.
        this.refreshQuietly(0);
      } else {
        detach();
      }
    });
    this.stopVisible = () => {
      stopBg();
      detach();
    };
  }

  /** A patient went online/offline or was seen again (live `presence` event). */
  private applyPresence(event: DiaryPresenceEvent): void {
    const entry = this.entries.get(event.patientId);
    if (!entry) return;
    this.entries.set(event.patientId, {
      ...entry,
      summary: {
        ...entry.summary,
        online: event.online,
        ...(event.lastSeenAt === undefined ? {} : { lastSeenAt: event.lastSeenAt }),
      },
    });
    this.emit();
  }

  disconnect(): void {
    this.stopRetry?.();
    this.stopRetry = undefined;
    this.live = false;
    this.events?.close();
    this.events = undefined;
    this.stopVisible?.();
    this.stopVisible = undefined;
    this.stopPolling?.();
    this.stopPolling = undefined;
  }

  /** `notice`: what the patient's phone is told; absent, the write is silent (a profile edit). */
  private async write(
    patientId: string,
    items: readonly { readonly id: string; readonly payload: unknown }[],
    notice?: DiaryRecordsNotice,
    rebase?: (
      replica: DiaryReplica,
    ) => readonly { readonly id: string; readonly payload: unknown }[],
  ): Promise<void> {
    const entry = this.entries.get(patientId);
    if (!entry) throw new Error('Пациент не найден.');
    const session = await this.sessionFor(entry.summary);
    const pulled = await session.push(
      items,
      notice,
      rebase && ((revisions) => rebase(applyRevisions(entry.replica, revisions))),
    );
    const after = await session.pull();
    this.applyMedia(patientId, [...pulled, ...after.revisions]);
    this.pulled.add(patientId);
    this.entries.set(patientId, {
      ...entry,
      replica: applyRevisions(entry.replica, [...pulled, ...after.revisions]),
    });
    this.emit();
  }

  /** A new patient: its own data key, the profile and the first plan. */
  async createPatient(
    profile: DiaryProfile,
    buildInvitation: (patientId: string) => DiaryInvitation,
  ): Promise<string> {
    const id = randomId(20);
    const key = newDataKey();
    const own = await publicIdentity(this.session.identity);
    const summary = await diaryPatients.create(this.api, id, {
      epoch: 1,
      recipient: `d:${this.doctorId}`,
      wrapped: await wrapDataKey(key, own.wrap),
    });
    this.entries.set(id, { summary, replica: EMPTY_REPLICA, refused: 0 });
    await this.write(id, [
      { id: PROFILE_RECORD, payload: { kind: 'profile', ...profile } },
      { id: PLAN_RECORD, payload: { kind: 'plan', invitation: buildInvitation(id) } },
    ]);
    return id;
  }

  /**
   * A new plan; the patient hears «tip» when the change only adds tips, otherwise «plan». `base` is
   * the version the doctor started editing: when another doctor saved since, this save is merged
   * onto theirs (DIARY20), and the result names what both changed.
   */
  async writePlan(
    patientId: string,
    invitation: DiaryInvitation,
    base?: DiaryInvitation,
  ): Promise<PlanMerge> {
    const before = this.entries.get(patientId)?.replica.invitation;
    const onto = (theirs: DiaryInvitation | undefined): PlanMerge =>
      base && theirs && JSON.stringify(theirs) !== JSON.stringify(base)
        ? mergeInvitations(base, invitation, theirs)
        : { invitation, conflicts: [] };
    let outcome = onto(before);
    const items = (plan: DiaryInvitation) => [
      { id: PLAN_RECORD, payload: { kind: 'plan', invitation: plan } },
    ];
    await this.write(
      patientId,
      items(outcome.invitation),
      planNotice(before, outcome.invitation),
      (replica) => {
        outcome = onto(replica.invitation);
        return items(outcome.invitation);
      },
    );
    return outcome;
  }

  writeProfile(patientId: string, profile: DiaryProfile): Promise<void> {
    return this.write(patientId, [
      { id: PROFILE_RECORD, payload: { kind: 'profile', ...profile } },
    ]);
  }

  /** A correction: a new revision signed by the doctor; the patient sees it marked. */
  correctEntry(patientId: string, entry: DiaryEntry): Promise<void> {
    return this.write(
      patientId,
      [
        {
          id: entryRecordId(entry.id),
          payload: { kind: 'entry', entry: { ...entry, corrected: true } },
        },
      ],
      'correction',
    );
  }

  /**
   * The doctor's rating of a clinician scale at a visit: a dated entry in a `v-` record signed by
   * the doctor. Silent on the patient's phone, which never reads it.
   */
  saveVisitScale(patientId: string, entry: DiaryEntry): Promise<void> {
    return this.write(patientId, [
      { id: visitRecordId(entry.id), payload: { kind: 'visit-scale', entry } },
    ]);
  }

  deleteVisitScale(patientId: string, entryId: string): Promise<void> {
    return this.write(patientId, [{ id: visitRecordId(entryId), payload: { kind: 'deleted' } }]);
  }

  deleteEntry(patientId: string, entryId: string): Promise<void> {
    return this.write(
      patientId,
      [{ id: entryRecordId(entryId), payload: { kind: 'deleted' } }],
      'correction',
    );
  }

  /** A medicine taken before (MEDHIST1), new or edited; signed by the doctor, silent on the phone. */
  savePastMed(patientId: string, item: PastMedication): Promise<void> {
    return this.write(patientId, [
      { id: pastMedRecordId(item.id), payload: { kind: 'past-med', item } },
    ]);
  }

  deletePastMed(patientId: string, itemId: string): Promise<void> {
    return this.write(patientId, [{ id: pastMedRecordId(itemId), payload: { kind: 'deleted' } }]);
  }

  /**
   * A one-time code for the patient's phone, valid 72 hours; `carer`: for a carer's phone, made
   * only with the patient's consent (DIARY25).
   */
  async pairingLink(patientId: string, kind: DiaryDeviceKind = 'patient'): Promise<string> {
    const entry = this.entries.get(patientId);
    if (!entry) throw new Error('Пациент не найден.');
    const keyring = await this.keyring(entry.summary);
    const secret = newPairingSecret();
    const made = await diaryPatients.pairing(
      this.api,
      patientId,
      // The server keeps the hash of the proof; the secret seals the keys and stays in the link.
      await pairingProofHash(secret),
      await sealPairingKeys(keyring.keys, secret),
      kind,
    );
    if (kind === 'carer' && made.kind !== 'carer') {
      throw new Error('Сервер дневников ещё не умеет подключать опекунов: его нужно обновить.');
    }
    return pairingLink(connectedDiaryPageUrl(), { patientId, secret });
  }

  detail(patientId: string): Promise<DiaryPatientDetail> {
    return diaryPatients.detail(this.api, patientId);
  }

  async invite(patientId: string, email: string, role: Exclude<DiaryRole, 'owner'>): Promise<void> {
    const entry = this.entries.get(patientId);
    if (!entry) throw new Error('Пациент не найден.');
    const doctor = await diaryDoctors.lookup(this.api, email);
    if (doctor.id === this.doctorId) throw new Error('Это вы.');
    const keyring = await this.keyring(entry.summary);
    const keys: DiaryWrappedKey[] = [];
    for (const [epoch, key] of keyring.keys) {
      keys.push({
        epoch,
        recipient: `d:${doctor.id}`,
        wrapped: await wrapDataKey(key, doctor.identity.wrap),
      });
    }
    await diaryPatients.invite(this.api, patientId, doctor.id, role, keys);
  }

  async accept(patientId: string): Promise<void> {
    await diaryPatients.accept(this.api, patientId);
    await this.refreshPatient(patientId);
  }

  setRole(patientId: string, doctorId: string, role: Exclude<DiaryRole, 'owner'>) {
    return diaryPatients.setRole(this.api, patientId, doctorId, role);
  }

  async transfer(patientId: string, doctorId: string): Promise<void> {
    await diaryPatients.transfer(this.api, patientId, doctorId);
    await this.refreshPatient(patientId);
  }

  /** Removes a curator (or leaves, for oneself) and, as the owner, rotates the key. */
  async removeMember(patientId: string, doctorId: string): Promise<void> {
    await diaryPatients.removeMember(this.api, patientId, doctorId);
    if (doctorId === this.doctorId) {
      this.entries.delete(patientId);
      this.sessions.delete(patientId);
      this.emit();
      return;
    }
    await this.rotate(patientId);
  }

  async revokeDevice(patientId: string, deviceId: string): Promise<void> {
    await diaryPatients.revokeDevice(this.api, patientId, deviceId);
    if (this.entries.get(patientId)?.summary.role === 'owner') await this.rotate(patientId);
    else await this.refreshPatient(patientId);
  }

  /** A new epoch key wrapped for every remaining curator and device. */
  async rotate(patientId: string): Promise<void> {
    const entry = this.entries.get(patientId);
    if (!entry) throw new Error('Пациент не найден.');
    const detail = await this.detail(patientId);
    const key = newDataKey();
    const epoch = entry.summary.epoch + 1;
    const keys: DiaryWrappedKey[] = [];
    for (const member of detail.members) {
      keys.push({
        epoch,
        recipient: `d:${member.doctor.id}`,
        wrapped: await wrapDataKey(key, member.doctor.identity.wrap),
      });
    }
    for (const device of detail.devices) {
      keys.push({
        epoch,
        recipient: `p:${device.id}`,
        wrapped: await wrapDataKey(key, device.identity.wrap),
      });
    }
    await diaryPatients.rotate(this.api, patientId, epoch, keys);
    await this.refreshPatient(patientId);
  }

  async removePatient(patientId: string): Promise<void> {
    await diaryPatients.remove(this.api, patientId);
    this.entries.delete(patientId);
    this.sessions.delete(patientId);
    this.alertList = this.alertList.filter((alert) => alert.patientId !== patientId);
    this.emit();
  }

  async ackAlert(id: number): Promise<void> {
    await diaryAlerts.ack(this.api, id);
    this.alertList = this.alertList.filter((alert) => alert.id !== id);
    this.emit();
  }
}
