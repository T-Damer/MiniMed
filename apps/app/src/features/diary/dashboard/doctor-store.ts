/**
 * The signed-in doctor's workspace for the whole life of the page (owner 2026-11-03: coming back
 * to the list must not load it again). The dashboard mounts and unmounts as the doctor moves between
 * tabs; the session, the decrypted patients and the live connection live here instead, one
 * `DoctorDiaries` per signed-in doctor, until sign-out. A dashboard that mounts finds the list
 * already there and only asks for a quiet refresh.
 */

import type { DiaryPrivacyRecord } from '@localmed/contracts';
import { createSignal } from 'solid-js';
import { DiaryApiError, diaryAuth } from '@/features/diary/connected/diary-api';
import {
  type DoctorSession,
  doctorApi,
  forgetDoctorSession,
  isDemoSession,
  restoreDoctorSession,
  signOut,
} from '@/features/diary/connected/doctor-account';
import { DoctorDiaries } from '@/features/diary/connected/doctor-workspace';
import { SERVICE_PRIVACY_VERSION } from '@/features/diary/consent/service-privacy';
import {
  type DemoSeedStep,
  hasDemoSet,
  pruneDemoGuests,
  seedDemoPatients,
  staleDemoPatients,
} from '@/features/diary/dashboard/demo-patients';
import { directDemoRequested } from '@/features/diary/dashboard/direct-demo';
import { enableDoctorPush, type PushState } from '@/features/diary/dashboard/doctor-push';
import { reportDoctorTotals } from '@/features/diary/dashboard/doctor-totals-report';
import { forgetNewPatientDrafts } from '@/features/diary/dashboard/new-patient-drafts';
import { warmQuestionnaires } from '@/features/diary/diary-questionnaires';
import { FEEDBACK_MOMENTS, playFeedback } from '@/state/ui-feedback';

export type PushUiState = 'off' | PushState;

const [session, setSession] = createSignal<DoctorSession | undefined>();
const [workspace, setWorkspace] = createSignal<DoctorDiaries | undefined>();
const [version, setVersion] = createSignal(0);
const [restored, setRestored] = createSignal(false);
const [loadError, setLoadError] = createSignal('');
const [demoStatus, setDemoStatus] = createSignal<'initial' | 'background'>();
const [demoStep, setDemoStep] = createSignal<DemoSeedStep | undefined>();
const [pushState, setPushState] = createSignal<PushUiState>('off');
const [admin, setAdmin] = createSignal(false);
const [privacy, setPrivacy] = createSignal<DiaryPrivacyRecord | undefined>();

/** The signed-in doctor; undefined until a kept session is restored or the doctor signs in. */
export const doctorSession = session;
/** The doctor's workspace; one per signed-in doctor, kept across route changes. */
export const doctorWorkspace = workspace;
/** Counts every change of the workspace: read it inside a memo to follow the patients. */
export const doctorVersion = version;
/** Whether the session kept on this device has been looked for. */
export const doctorRestored = restored;
/** Why the first read, or the demo set, failed. */
export const doctorLoadError = loadError;
/** Keep existing rows usable when adding examples to a populated list. */
export const demoProgress = demoStatus;
/** Currently generating demo card, rendered inline as a card spinner or skeleton row. */
export const demoSeeding = demoStep;
/** Whether the service says this doctor is its owner («Обзор сервиса»); false until it answers. */
export const doctorIsAdmin = admin;
/**
 * The privacy policy version the service has for this doctor: null for an account made before the
 * policy, undefined until the service answers (and for the demo doctor, who takes no consent).
 */
export const doctorPrivacy = privacy;
export const doctorPushState = pushState;
export const setDoctorPushState = setPushState;

/** Diaries whose questionnaires are already asked for. */
const warmed = new WeakSet<object>();
let warmTimer: number | undefined;

/**
 * Loads the questionnaire definitions the doctor's diaries use, once the page is idle: the patient
 * page scores answers with them, and with them at hand it draws at once instead of waiting a tick.
 */
function warmQuestionnairesLater(diaries: DoctorDiaries): void {
  if (warmTimer !== undefined) return;
  warmTimer = window.setTimeout(() => {
    warmTimer = undefined;
    for (const patient of diaries.patients()) {
      const invitation = patient.replica.invitation;
      if (!invitation || warmed.has(invitation)) continue;
      warmed.add(invitation);
      warmQuestionnaires(invitation.checkpoints);
    }
  }, 1500);
}

/** The workspace has been read once, so its numbers are worth sending (ADR-0026 §7). */
let totalsReady = false;
let totalsCheckedAt = 0;
/** The workspace changes often; whether totals are due is looked at this often at most. */
const TOTALS_CHECK_MS = 5 * 60_000;

/** Offers the doctor's anonymous totals to the service; silent, never awaited by the page. */
function offerTotals(next: DoctorSession, diaries: DoctorDiaries): void {
  if (!totalsReady || isDemoSession(next)) return;
  const at = Date.now();
  if (at - totalsCheckedAt < TOTALS_CHECK_MS) return;
  totalsCheckedAt = at;
  void reportDoctorTotals(next, () => diaries.patients());
}

let stopCurrent: (() => void) | undefined;
let restoring: Promise<void> | undefined;

/** Makes the demo patients of the doctor's account, with their progress on `demoProgress`. */
export function addDemoPatients(diaries: DoctorDiaries): void {
  setLoadError('');
  setDemoStatus(diaries.patients().length ? 'background' : 'initial');
  setDemoStep(undefined);
  seedDemoPatients(diaries, {
    onStep: (step) => {
      if (workspace() === diaries) setDemoStep(step);
    },
  })
    .then(() => playFeedback(...FEEDBACK_MOMENTS.saved))
    .catch((cause: unknown) => {
      if (workspace() !== diaries) return;
      playFeedback(...FEEDBACK_MOMENTS.failed);
      setLoadError(cause instanceof Error ? cause.message : 'Не удалось добавить демо-пациентов.');
    })
    .finally(() => {
      if (workspace() === diaries) {
        setDemoStatus(undefined);
        setDemoStep(undefined);
      }
    });
}

/** Tears the workspace down: its live connection closes and the dashboard shows the sign-in. */
export function stopDoctor(): void {
  stopCurrent?.();
  stopCurrent = undefined;
  window.clearTimeout(warmTimer);
  warmTimer = undefined;
  setWorkspace(undefined);
  setSession(undefined);
  setVersion(0);
  setLoadError('');
  setDemoStatus(undefined);
  setDemoStep(undefined);
  setPushState('off');
  setAdmin(false);
  setPrivacy(undefined);
  totalsReady = false;
  totalsCheckedAt = 0;
}

/** The first read of a session is over: live updates, the demo doctor's set and its upkeep. */
function afterFirstRead(next: DoctorSession, diaries: DoctorDiaries): void {
  diaries.connectLive();
  totalsReady = true;
  offerTotals(next, diaries);
  if (isDemoSession(next)) void keepDemoSet(diaries);
}

/**
 * The demo doctor finds the demo patients already there (owner 2026-11-02), made within the last
 * day (owner 2026-11-04); the shared demo account keeps its guests a day, then lets them go.
 */
async function keepDemoSet(diaries: DoctorDiaries): Promise<void> {
  const stale = staleDemoPatients(diaries);
  if (stale.length) setDemoStatus('background');
  for (const id of stale) {
    // Another visitor may be renewing the set at the same moment: a patient already gone is fine.
    await diaries.removePatient(id).catch((cause: unknown) => {
      console.warn('Демо: пациент не убран', cause);
    });
  }
  if (stale.length) {
    await diaries.refresh().catch((cause: unknown) => {
      console.warn('Демо: список пациентов не обновлён', cause);
    });
  }
  if (workspace() !== diaries) return;
  const seeded = hasDemoSet(diaries.patients().map((patient) => patient.replica.profile?.label));
  if (seeded) setDemoStatus(undefined);
  else addDemoPatients(diaries);
  await pruneDemoGuests(diaries).catch((cause: unknown) => {
    console.warn('Демо: старые гостевые дневники не убраны', cause);
  });
}

/**
 * Opens the workspace of a signed-in doctor and reads the patients; the list shows what is known
 * (the copy kept on this device) while the service answers. The same session twice gives the same
 * workspace.
 */
export function startDoctor(next: DoctorSession): DoctorDiaries {
  const running = workspace();
  if (running && running.session.token === next.token) return running;
  stopDoctor();
  setSession(next);
  const diaries = new DoctorDiaries(next);
  const unsubscribe = diaries.subscribe(() => {
    setVersion((value) => value + 1);
    warmQuestionnairesLater(diaries);
    offerTotals(next, diaries);
  });
  stopCurrent = () => {
    unsubscribe();
    diaries.disconnect();
  };
  setWorkspace(diaries);
  if (!isDemoSession(next)) {
    diaryAuth
      .me(doctorApi(next))
      .then((answer) => {
        if (session() !== next) return;
        setAdmin(answer.admin === true);
        setPrivacy(answer.privacy ?? null);
      })
      .catch((cause: unknown) => {
        console.warn('Дневники: права доктора не прочитаны', cause);
      });
  }
  // Allowed on an earlier visit: re-send the subscription with its payload keys, no prompt.
  if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
    void enableDoctorPush(next).then(setPushState, (cause: unknown) => {
      console.warn('Дневники: подписка на уведомления не обновлена', cause);
    });
  }
  readDoctorDiaries(diaries);
  return diaries;
}

export function retryDoctorLoad(): void {
  const diaries = workspace();
  if (diaries && !diaries.isLoaded() && loadError()) readDoctorDiaries(diaries);
}

function readDoctorDiaries(diaries: DoctorDiaries): void {
  setLoadError('');
  if (isDemoSession(diaries.session) && !diaries.isLoaded()) setDemoStatus('initial');
  diaries
    .refresh()
    .then(() => {
      // Signed out, or signed in as someone else, while the list was loading.
      if (workspace() === diaries) afterFirstRead(diaries.session, diaries);
    })
    .catch((cause: unknown) => {
      if (workspace() !== diaries) return;
      setDemoStatus(undefined);
      // The kept session expired on the server: back to the sign-in, not a list that never loads.
      if (cause instanceof DiaryApiError && cause.status === 401) {
        console.warn('Дневники: сохранённый вход больше не действует');
        forgetDoctorSession(diaries.session);
        stopDoctor();
        return;
      }
      setLoadError(cause instanceof Error ? cause.message : 'Не удалось загрузить дневники.');
    });
}

/** The signed-in doctor accepts the current wording of the service's privacy policy. */
export async function acceptServicePrivacy(): Promise<void> {
  const current = session();
  if (!current) return;
  const answer = await diaryAuth.acceptPrivacy(doctorApi(current), SERVICE_PRIVACY_VERSION);
  if (session() === current) setPrivacy(answer.privacy);
}

/** Looks for the session kept on this device, once; a found one is started. */
export function restoreDoctor(): Promise<void> {
  restoring ??= (async () => {
    // The demo link must never display a clinician's real patients, even on a shared screen.
    if (directDemoRequested(window.location.search)) {
      setRestored(true);
      return;
    }
    const found = await restoreDoctorSession().catch((cause: unknown) => {
      console.warn('Дневники: сохранённый вход не открылся', cause);
      return undefined;
    });
    // The doctor may have signed in by hand while the kept session was being opened.
    if (found && !session()) startDoctor(found);
    setRestored(true);
  })();
  return restoring;
}

/** Signs out on the service and takes this device's keys, copy and workspace away. */
export function leaveDoctor(): void {
  const current = session();
  if (!current) return;
  forgetNewPatientDrafts();
  void signOut(current)
    .catch((cause: unknown) => {
      console.warn('Дневники: выход на сервере не удался', cause);
    })
    .finally(stopDoctor);
}
