import {
  createEffect,
  createMemo,
  createSignal,
  For,
  type JSX,
  lazy,
  Match,
  on,
  onCleanup,
  onMount,
  Show,
  Switch,
} from 'solid-js';
import { PAGE_HEROES } from '@/app/page-heroes';
import { navigateWithMotion } from '@/app/route-motion';
import { AppContextMenu, type AppContextMenuAction } from '@/components/AppContextMenu';
import { AppGlyph } from '@/components/AppGlyph';
import { Button } from '@/components/Button';
import { ConfirmationDialog } from '@/components/ConfirmationDialog';
import { createDebouncer } from '@/components/debounced-value';
import { EmptyState } from '@/components/EmptyState';
import type { HeaderAction } from '@/components/HeaderActions';
import { NavBack } from '@/components/NavBack';
import { OverlayDialog } from '@/components/OverlayDialog';
import { Page } from '@/components/Page';
import { PatientRowsSkeleton } from '@/components/PatientRowsSkeleton';
import { Heading } from '@/components/Text';
import { pluralize } from '@/diary/diary-format';
import { InstallCard } from '@/diary/InstallWarning';
import { replicaResults } from '@/features/diary/connected/diary-replica';
import { isDemoSession } from '@/features/diary/connected/doctor-account';
import type { DoctorDiaries, DoctorPatient } from '@/features/diary/connected/doctor-workspace';
import {
  ServicePrivacyAccept,
  ServicePrivacyDialog,
} from '@/features/diary/consent/ServicePrivacyViews';
import { privacyAcceptanceNeeded } from '@/features/diary/consent/service-privacy';
import { CuratorStack } from '@/features/diary/dashboard/CuratorStack';
import { DiaryOpening } from '@/features/diary/dashboard/DiaryOpening';
import { DiaryPatientPage } from '@/features/diary/dashboard/DiaryPatientPage';
import { DictatedPlanPage } from '@/features/diary/dashboard/DictatedPlanPage';
import { DoctorAssistant, DoctorTools } from '@/features/diary/dashboard/DoctorAssistant';
import { DoctorSignIn } from '@/features/diary/dashboard/DoctorSignIn';
import { DEMO_LABEL_PREFIX, hasDemoSet } from '@/features/diary/dashboard/demo-patients';
import { adherence } from '@/features/diary/dashboard/diary-insights';
import { enableDoctorPush } from '@/features/diary/dashboard/doctor-push';
import {
  acceptServicePrivacy,
  addDemoPatients,
  demoProgress,
  demoSeeding,
  doctorIsAdmin,
  doctorLoadError,
  doctorPrivacy,
  doctorPushState,
  doctorRestored,
  doctorSession,
  doctorVersion,
  doctorWorkspace,
  leaveDoctor,
  restoreDoctor,
  retryDoctorLoad,
  setDoctorPushState,
  startDoctor,
} from '@/features/diary/dashboard/doctor-store';
import { HeaderCounters } from '@/features/diary/dashboard/HeaderCounters';
import { NEW_PATIENT_ROUTE, NewPatientScreen } from '@/features/diary/dashboard/NewPatientScreen';
import { NewPatientShelf } from '@/features/diary/dashboard/NewPatientShelf';
import {
  discardNewPatientDraft,
  loadNewPatientDrafts,
  newPatientDrafts,
} from '@/features/diary/dashboard/new-patient-drafts';
import { OnlineTag } from '@/features/diary/dashboard/OnlineTag';
import { PairingView } from '@/features/diary/dashboard/PairingView';
import { PatientAssignmentPage } from '@/features/diary/dashboard/PatientAssignmentPage';
import { PatientChartsPage } from '@/features/diary/dashboard/PatientChartsPage';
import { PatientDayView } from '@/features/diary/dashboard/PatientDayView';
import { PatientListTools } from '@/features/diary/dashboard/PatientListTools';
import { PatientPlanPage, PatientScreenPage } from '@/features/diary/dashboard/PatientScreenPage';
import { PushHelpDialog } from '@/features/diary/dashboard/PushHelpDialog';
import { telHref } from '@/features/diary/dashboard/patient-contact';
import {
  changedByColleague,
  matchesFilter,
  matchesQuery,
  type PatientFilter,
  patientCounters,
  relative,
} from '@/features/diary/dashboard/patient-list';
import {
  lastPatientEntry,
  orderPatients,
  type PatientOrder,
  patientPassiveShiftCount,
  patientPassiveSourceTag,
} from '@/features/diary/dashboard/patient-order';
import { markSeen, stampFirstSight } from '@/features/diary/dashboard/patient-seen';
import { isOnline } from '@/features/diary/dashboard/presence';
import {
  SERVICE_OVERVIEW_ROUTE,
  ServiceOverviewPage,
} from '@/features/diary/dashboard/ServiceOverviewPage';
import { SignInGarden } from '@/features/diary/dashboard/SignInGarden';
import { StudyExportDialog } from '@/features/diary/dashboard/StudyExportDialog';
import { type DiarySub, diariesPath } from '@/features/notes/notes-routing';
import { navigateBack } from '@/state/app-back';
import { getSpecialtyProfiles } from '@/state/app-preferences';
import { FEEDBACK_MOMENTS, playFeedback } from '@/state/ui-feedback';
import '@/features/diary/dashboard/diary-dashboard.css';
import '@/features/diary/dashboard/diary-list.css';
import { activeProfile } from '@/state/app-profile';

const ORDER_KEY = 'minimed.diary.patient-order.v1';

function readOrder(): PatientOrder {
  try {
    const stored = window.localStorage.getItem(ORDER_KEY);
    return stored === 'doctor' || stored === 'shift' || stored === 'name' ? stored : 'patient';
  } catch (cause) {
    console.warn('Порядок списка не прочитан', cause);
    return 'patient';
  }
}

function weeklySummary(share: number | undefined): string {
  return share === undefined ? '' : ` · ${Math.round(share * 100)}\u00a0% за неделю`;
}

function PatientRow(props: {
  readonly patient: DoctorPatient;
  readonly onOpen: () => void;
  readonly onAccept: () => void;
  /** Long press or right click: what the doctor can do with this patient. */
  readonly actions: readonly AppContextMenuAction[];
  /** The doctors who curate this patient show as avatars (their members are read when near). */
  readonly workspace: DoctorDiaries;
  /** A colleague changed the plan since the doctor last opened this patient. */
  readonly colleagueChanged: boolean;
  /** Active demo seeding stage shown inside this card instead of «телефон не подключён». */
  readonly seedingStage?: string | undefined;
}): JSX.Element {
  const results = () => replicaResults(props.patient.replica);
  const week = () => {
    const current = results();
    return current ? adherence(current.invitation, current.entries, 7) : undefined;
  };
  const status = () => props.patient.summary.status;
  const shiftCount = () => patientPassiveShiftCount(props.patient);
  const passiveTag = () => patientPassiveSourceTag(props.patient);
  return (
    <li class="diary-dash-row" data-patient-id={props.patient.summary.id}>
      <AppContextMenu actions={props.actions} hideButton class="diary-dash-row__menu">
        <button
          type="button"
          class="diary-dash-row__open"
          classList={{
            'diary-dash-row__open--alert': props.patient.summary.openAlerts > 0,
          }}
          onClick={() => (status() === 'pending' ? props.onAccept() : props.onOpen())}
        >
          <span class="diary-dash-row__avatar" aria-hidden="true">
            {props.patient.replica.profile?.emoji ?? '🙂'}
            <Show when={isOnline(props.patient.summary)}>
              <span class="diary-dash-row__online" />
            </Show>
          </span>
          <span class="diary-dash-row__text">
            <span class="diary-dash-row__title">
              <span class="diary-dash-row__name">
                {props.patient.replica.profile?.label ??
                  (status() === 'pending' ? 'Приглашение к пациенту' : 'Пациент')}
              </span>
              <Show when={isOnline(props.patient.summary)}>
                <OnlineTag class="diary-dash-row__online-tag" />
              </Show>
              <Show when={props.colleagueChanged}>
                <span class="diary-dash-row__changed" data-testid="diary-colleague-changed">
                  <span class="diary-dash-row__changed-dot" aria-hidden="true" />
                  изменил(а) коллега
                </span>
              </Show>
            </span>
            <span class="diary-dash-row__meta">
              <Show
                when={props.seedingStage}
                fallback={
                  status() === 'pending'
                    ? 'Нажмите, чтобы принять'
                    : status() === 'withdrawn'
                      ? 'Согласие отозвано'
                      : `${relative(lastPatientEntry(props.patient) || null)}${weeklySummary(week()?.share)}${
                          props.patient.summary.devices === 0 ? ' · телефон не подключён' : ''
                        }${passiveTag() ? ` · ${passiveTag()}` : ''}${
                          shiftCount() > 0 ? ' · сдвиг режима' : ''
                        }`
                }
              >
                {(stage) => (
                  <span class="diary-dash-row__seeding" role="status">
                    <span class="diary-dash-row__spinner" aria-hidden="true" />
                    {stage()}
                  </span>
                )}
              </Show>
            </span>
          </span>
          <CuratorStack workspace={props.workspace} patientId={props.patient.summary.id} />
          <Show when={props.patient.summary.openAlerts > 0}>
            <span class="diary-dash-row__alert" role="img" aria-label="Срочная отметка">
              !
            </span>
          </Show>
          <AppGlyph name="caret-right" class="diary-dash-row__chevron" />
        </button>
      </AppContextMenu>
    </li>
  );
}

/**
 * «Дневники пациентов»: the doctor's connected diaries. Sign-in, the list with urgent marks on
 * top, and one patient's page. Everything is decrypted on this device (ADR-0026).
 */
const QuickPlan = lazy(() => import('@/features/diary/QuickPlan'));
export function DiaryDashboard(props: {
  readonly section?: 'chat' | 'tools' | undefined;
  readonly patientId: string | undefined;
  /** The patient view to edit, one day as the patient saw it, or the patient's charts. */
  readonly view?:
    | 'screen'
    | 'day'
    | 'charts'
    | 'task'
    | 'monitoring'
    | 'plan'
    | 'plan-draft'
    | undefined;
  readonly day?: string | undefined;
  /** The chart the charts page opens at. */
  readonly chart?: string | undefined;
  /** The assigned worksheet the task page shows (CBT1). */
  readonly task?: string | undefined;
  readonly onBack: () => void;
  readonly onOpenPatient: (id: string, sub?: DiarySub) => void;
  /** The new patient's page in place of «Новый пациент», so back returns to the list. */
  readonly onReplacePatient: (id: string) => void;
  /** «Новый пациент» continued from this draft (`new-patient-drafts.ts`). */
  readonly draft?: string | undefined;
  /** The empty form became a draft: the address takes its id, in place. */
  readonly onDraft: (id: string) => void;
  /** A draft card in the list: «Новый пациент» where the doctor left it. */
  readonly onOpenDraft: (id: string) => void;
  readonly onList: () => void;
}): JSX.Element {
  // The session, the workspace and its patients outlive this component (doctor-store.ts): a tab
  // switch unmounts the dashboard, and coming back finds the list as it was left.
  const session = doctorSession;
  const workspace = doctorWorkspace;
  const version = doctorVersion;
  const restored = doctorRestored;
  const pushState = doctorPushState;
  const isAdmin = doctorIsAdmin;
  const demo = demoProgress;
  const [error, setError] = createSignal('');
  const [monitoringMode, setMonitoringMode] = createSignal<'timeline' | 'calendar'>('timeline');
  const [order, setOrder] = createSignal<PatientOrder>(readOrder());
  const [showArchive, setShowArchive] = createSignal(false);
  const [leaving, setLeaving] = createSignal(false);
  const [quick, setQuick] = createSignal(false);
  const [studyExport, setStudyExport] = createSignal(false);
  /** Archived patients waiting for «Удалить» to be confirmed. */
  const [deleting, setDeleting] = createSignal<readonly DoctorPatient[]>([]);
  const [pushHelp, setPushHelp] = createSignal(false);
  /** The service's privacy policy opened from «⋯»; the accepting dialog is `ServicePrivacyAccept`. */
  const [policyOpen, setPolicyOpen] = createSignal(false);
  const [accepting, setAccepting] = createSignal(false);
  const [acceptError, setAcceptError] = createSignal('');
  const acceptPolicy = (): void => {
    setAcceptError('');
    setAccepting(true);
    acceptServicePrivacy()
      .catch((cause: unknown) => {
        setAcceptError(
          cause instanceof Error ? cause.message : 'Не получилось сохранить. Попробуйте ещё раз.',
        );
      })
      .finally(() => setAccepting(false));
  };
  /** The patient whose pairing code and link are shown again (a lost page, another device). */
  const [pairing, setPairing] = createSignal<string>();
  // Taps that change the screen answer at once: the page on screen starts leaving, and the route
  // changes two frames later (app/route-motion.ts).
  const openPatient = (id: string, sub?: DiarySub): void =>
    navigateWithMotion(() => props.onOpenPatient(id, sub));
  const toList = (): void => navigateWithMotion(props.onList);
  const openDraft = (id: string): void => navigateWithMotion(() => props.onOpenDraft(id));
  const toPatient = (id: string): void => navigateWithMotion(() => navigateBack(diariesPath(id)));
  const chooseOrder = (next: PatientOrder): void => {
    setOrder(next);
    try {
      window.localStorage.setItem(ORDER_KEY, next);
    } catch (cause) {
      console.warn('Порядок списка не сохранён', cause);
    }
  };

  // A list shown from memory is read again quietly; the first visit reads it once, with the sign-in.
  onMount(() => {
    void restoreDoctor();
    workspace()?.refreshQuietly();
  });
  // The new patients begun on this device show at the top of the list once the doctor is in.
  createEffect(() => {
    const current = session();
    if (current) void loadNewPatientDrafts(current);
  });

  /** When the copy on screen was saved, without a network; undefined while live. */
  const offlineSince = (): string | undefined => {
    version();
    return workspace()?.offlineSince();
  };

  const patients = createMemo(() => {
    version();
    return workspace()?.patients() ?? [];
  });
  const listReady = (): boolean => {
    version();
    return Boolean(workspace()?.isLoaded()) && (demo() !== 'initial' || Boolean(offlineSince()));
  };
  const current = createMemo(() => {
    version();
    return props.patientId ? workspace()?.patient(props.patientId) : undefined;
  });
  const adding = (): boolean => props.patientId === NEW_PATIENT_ROUTE;
  const overviewing = (): boolean => props.patientId === SERVICE_OVERVIEW_ROUTE;

  const addDemo = (diaries: DoctorDiaries): void => {
    setError('');
    addDemoPatients(diaries);
  };
  /** In the demo account the demo patients stay: no archive, so no delete either. */
  const demoLocked = (patient: DoctorPatient): boolean => {
    const current = session();
    return (
      current !== undefined &&
      isDemoSession(current) &&
      (patient.replica.profile?.label.startsWith(DEMO_LABEL_PREFIX) ?? false)
    );
  };
  const hasDemo = (): boolean =>
    hasDemoSet(patients().map((patient) => patient.replica.profile?.label));

  const actions = createMemo((): readonly HeaderAction[] | undefined => {
    const current = session();
    const diaries = workspace();
    if (!current || !diaries) return undefined;
    const push = pushState();
    return [
      {
        id: 'quick-plan',
        menuOnly: !props.section,
        label: 'Назначить без наблюдения',
        icon: 'pill',
        priority: 1,
        onSelect: () => setQuick(true),
      },
      {
        id: 'new',
        label: 'Новый пациент',
        testId: 'diary-create-patient',
        buttonClass: 'diary-list__add',
        menuOnly: props.section === 'chat',
        icon: 'plus',
        priority: 1,
        onSelect: () => openPatient(NEW_PATIENT_ROUTE),
      },
      ...(push === 'on'
        ? []
        : [
            {
              id: 'push',
              label: push === 'off' ? 'Уведомлять о срочном' : 'Уведомления выключены',
              icon: 'vibrate' as const,
              priority: 3 as const,
              menuOnly: true,
              onSelect: () => {
                if (push !== 'off') {
                  setPushHelp(true);
                  return;
                }
                void enableDoctorPush(current).then((next) => {
                  setDoctorPushState(next);
                  if (next !== 'on') setPushHelp(true);
                });
              },
            },
          ]),
      ...(isAdmin()
        ? [
            {
              id: 'service',
              label: 'Обзор сервиса',
              icon: 'chart-line' as const,
              priority: 3 as const,
              menuOnly: true,
              onSelect: () => openPatient(SERVICE_OVERVIEW_ROUTE),
            },
          ]
        : []),
      {
        id: 'study',
        label: 'Выгрузка для исследования',
        icon: 'file-xls',
        priority: 3,
        menuOnly: true,
        disabled: !patients().length,
        onSelect: () => setStudyExport(true),
      },
      {
        id: 'demo',
        label: 'Добавить демо-пациентов',
        icon: 'users',
        priority: 3,
        menuOnly: true,
        disabled: Boolean(demo()) || hasDemo(),
        onSelect: () => addDemo(diaries),
      },
      {
        id: 'privacy',
        label: 'Политика обработки данных',
        icon: 'file-text',
        priority: 3,
        menuOnly: true,
        onSelect: () => setPolicyOpen(true),
      },
      {
        id: 'out',
        label: `Выйти · ${current.doctor.name}`,
        icon: 'arrow-square-out',
        priority: 3,
        menuOnly: true,
        danger: true,
        onSelect: () => setLeaving(true),
      },
    ];
  });

  const ordered = createMemo(() => {
    const all = orderPatients(patients(), order());
    return {
      active: all.filter((patient) => !patient.replica.profile?.archived),
      archived: all.filter((patient) => patient.replica.profile?.archived),
    };
  });

  // The search filters as the doctor types (debounced); a header counter filters by one tap.
  const [query, setQuery] = createSignal('');
  const [appliedQuery, setAppliedQuery] = createSignal('');
  const [filter, setFilter] = createSignal<PatientFilter | undefined>();
  const applyQuery = createDebouncer((value: string) => setAppliedQuery(value), 160);
  onCleanup(() => applyQuery.cancel());
  const typeQuery = (value: string): void => {
    setQuery(value);
    if (value.trim() === '') {
      applyQuery.cancel();
      setAppliedQuery('');
      return;
    }
    applyQuery.call(value);
  };
  const toggleFilter = (next: PatientFilter): void => {
    setFilter(filter() === next ? undefined : next);
  };
  const counters = createMemo(() => patientCounters(ordered().active, new Date()));
  const filtering = (): boolean => appliedQuery().trim() !== '' || filter() !== undefined;
  const clearFilters = (): void => {
    applyQuery.cancel();
    setQuery('');
    setAppliedQuery('');
    setFilter(undefined);
  };
  const listed = createMemo(() => {
    const now = new Date();
    const text = appliedQuery();
    const chosen = filter();
    const keep = (patient: DoctorPatient): boolean =>
      matchesQuery(patient, text) && matchesFilter(patient, chosen, now);
    const all = ordered();
    return { active: all.active.filter(keep), archived: all.archived.filter(keep) };
  });

  // What this doctor has seen: a colleague's plan change after it is marked on the row.
  const doctorId = (): string => workspace()?.doctorId ?? '';
  const [seenVersion, setSeenVersion] = createSignal(0);
  const seen = createMemo(() => {
    seenVersion();
    const me = doctorId();
    return me
      ? stampFirstSight(
          me,
          patients().map((patient) => patient.summary.id),
        )
      : new Map<string, string>();
  });
  createEffect(() => {
    const id = props.patientId;
    const me = doctorId();
    if (!id || !me || !current()) return;
    markSeen(me, id);
    setSeenVersion((value) => value + 1);
  });

  const sameIds = (left: readonly string[], right: readonly string[]): boolean =>
    left.length === right.length && left.every((id, index) => id === right[index]);
  const activeIds = createMemo(() => listed().active.map((patient) => patient.summary.id), [], {
    equals: sameIds,
  });
  const archivedIds = createMemo(() => listed().archived.map((patient) => patient.summary.id), [], {
    equals: sameIds,
  });

  const archive = (patient: DoctorPatient, archived: boolean): void => {
    const profile = patient.replica.profile;
    if (!profile) return;
    const { archived: _was, ...rest } = profile;
    workspace()
      ?.writeProfile(patient.summary.id, archived ? { ...rest, archived: true } : rest)
      .then(() => playFeedback(...FEEDBACK_MOMENTS.saved))
      .catch((cause: unknown) =>
        setError(cause instanceof Error ? cause.message : 'Не удалось изменить архив.'),
      );
  };

  /** Archived patients this doctor owns: only the owner can delete a diary. */
  const deletable = createMemo(() =>
    ordered().archived.filter((patient) => patient.summary.role === 'owner'),
  );

  const remove = async (doomed: readonly DoctorPatient[]): Promise<void> => {
    setDeleting([]);
    const diaries = workspace();
    if (!diaries) return;
    try {
      for (const patient of doomed) await diaries.removePatient(patient.summary.id);
      playFeedback(...FEEDBACK_MOMENTS.saved);
    } catch (cause) {
      playFeedback(...FEEDBACK_MOMENTS.failed);
      setError(cause instanceof Error ? cause.message : 'Не удалось удалить.');
    }
  };

  /** What the doctor can do with a patient (long press or right click on its row). */
  const rowActions = (patient: DoctorPatient): readonly AppContextMenuAction[] => {
    const id = patient.summary.id;
    const phone = patient.replica.profile?.phone;
    const archived = patient.replica.profile?.archived === true;
    return [
      {
        id: 'open',
        label: 'Открыть',
        icon: 'arrow-right',
        onSelect: () => openPatient(id),
      },
      ...(patient.summary.role !== 'reader' && patient.replica.invitation
        ? [
            {
              id: 'screen',
              label: 'Редактировать',
              icon: 'edit' as const,
              onSelect: () => openPatient(id, 'screen'),
            },
          ]
        : []),
      ...(patient.summary.role !== 'reader' && patient.replica.invitation
        ? [
            {
              id: 'pair',
              label: 'QR-код и ссылка для пациента',
              icon: 'qr-code' as const,
              onSelect: () => setPairing(id),
            },
          ]
        : []),
      ...(phone
        ? [
            {
              id: 'call',
              label: 'Позвонить',
              icon: 'phone' as const,
              onSelect: () => window.location.assign(telHref(phone)),
            },
          ]
        : []),
      ...(patient.replica.profile && patient.summary.role !== 'reader' && !demoLocked(patient)
        ? [
            {
              id: 'archive',
              label: archived ? 'Вернуть из архива' : 'В архив',
              icon: 'archive' as const,
              onSelect: () => archive(patient, !archived),
            },
          ]
        : []),
      ...(archived && patient.summary.role === 'owner'
        ? [
            {
              id: 'delete',
              label: 'Удалить',
              icon: 'trash' as const,
              danger: true,
              onSelect: () => setDeleting([patient]),
            },
          ]
        : []),
    ];
  };

  /**
   * A row is made once per patient id and follows the patient it shows: a patient read again is a
   * new object, and a row keyed by it would be built anew (its mark popping in again) on every live
   * update or quiet refresh.
   */
  const row = (id: string): JSX.Element => {
    const found = createMemo(() => {
      version();
      return workspace()?.patient(id);
    });
    return (
      <Show when={found()}>
        {(patient) => (
          <Show when={workspace()}>
            {(diaries) => (
              <PatientRow
                patient={patient()}
                workspace={diaries()}
                colleagueChanged={
                  changedByColleague(patient(), doctorId(), seen().get(id)) !== undefined
                }
                seedingStage={(() => {
                  const step = demoSeeding();
                  if (!step) return undefined;
                  if (step.patientId === id || patient().replica.profile?.label === step.label) {
                    return step.stage;
                  }
                  return undefined;
                })()}
                onOpen={() => openPatient(id)}
                onAccept={() => {
                  void diaries()
                    .accept(id)
                    .then(() => props.onOpenPatient(id))
                    .catch((cause: unknown) =>
                      setError(cause instanceof Error ? cause.message : 'Не удалось принять.'),
                    );
                }}
                actions={rowActions(patient())}
              />
            )}
          </Show>
        )}
      </Show>
    );
  };

  // A row that appears after the list was built (a search that lets one back in, a new patient)
  // grows in; the list's first build is the page's own entry.
  let listElement: HTMLUListElement | undefined;
  let shownBefore: ReadonlySet<string> | undefined;
  createEffect(
    on(activeIds, (ids) => {
      const before = shownBefore;
      shownBefore = new Set(ids);
      if (!before) return;
      const fresh = ids.filter((id) => !before.has(id));
      if (fresh.length === 0) return;
      requestAnimationFrame(() => {
        fresh.forEach((id, index) => {
          listElement?.querySelector(`[data-patient-id="${id}"]`)?.animate(
            [
              { opacity: 0, transform: 'translateY(0.5rem) scale(0.985)' },
              { opacity: 1, transform: 'none' },
            ],
            {
              duration: 200,
              delay: Math.min(index, 6) * 30,
              easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
              fill: 'backwards',
            },
          );
        });
      });
    }),
  );

  const label = (patientId: string): string => {
    const patient = workspace()?.patient(patientId);
    return `${patient?.replica.profile?.emoji ?? ''} ${patient?.replica.profile?.label ?? 'Пациент'}`.trim();
  };

  return (
    <section
      class="diary-dash"
      classList={{
        'diary-dash--garden': Boolean(session()) && !props.patientId,
        'diary-dash--signed-out': !session(),
        'diary-dash--chat': Boolean(current() && !props.view),
      }}
      aria-label="Дневники пациентов"
    >
      <Show when={session() && !props.patientId}>
        <div
          class="diary-dash__garden"
          classList={{
            'diary-dash__garden--assistant': props.section === 'chat',
            'diary-dash__garden--paper': !props.section,
          }}
          aria-hidden="true"
        >
          <Show when={props.section === 'tools'}>
            <SignInGarden />
          </Show>
        </div>
      </Show>
      <Show when={session()}>
        <StudyExportDialog
          open={studyExport()}
          patients={patients()}
          onOpenChange={setStudyExport}
        />
        <ConfirmationDialog
          open={leaving()}
          title="Выйти из дневников?"
          description={
            <p>
              Ключи на этом устройстве закроются. Войти снова можно паролем или кодом
              восстановления.
            </p>
          }
          confirmLabel="Выйти"
          icon="arrow-square-out"
          danger
          onConfirm={() => {
            setLeaving(false);
            leaveDoctor();
          }}
          onOpenChange={setLeaving}
        />
      </Show>
      <ConfirmationDialog
        open={deleting().length > 0}
        title={
          deleting().length === 1
            ? `Удалить «${label(deleting()[0]?.summary.id ?? '')}»?`
            : `Удалить ${deleting().length} ${pluralize(deleting().length, 'пациента', 'пациентов', 'пациентов')}?`
        }
        description={
          <p>
            Дневник и все записи удалятся с сервера, у пациента он перестанет обновляться. Вернуть
            не получится.
          </p>
        }
        confirmLabel="Удалить"
        danger
        onConfirm={() => void remove(deleting())}
        onOpenChange={(open) => {
          if (!open) setDeleting([]);
        }}
      />
      <Show when={session() && privacyAcceptanceNeeded(doctorPrivacy())}>
        <ServicePrivacyAccept
          busy={accepting()}
          error={acceptError()}
          onAccept={acceptPolicy}
          onLeave={leaveDoctor}
        />
      </Show>
      <Show when={quick()}>
        <OverlayDialog open title="Назначить" onClose={() => setQuick(false)}>
          <QuickPlan
            core={undefined}
            pediatric={getSpecialtyProfiles().includes('minimed.clinical.pediatrics-general.ru')}
          />
        </OverlayDialog>
      </Show>
      <Show when={policyOpen()}>
        <ServicePrivacyDialog onClose={() => setPolicyOpen(false)} />
      </Show>
      <Show when={pushHelp() && session()}>
        {(current) => (
          <PushHelpDialog
            session={current()}
            state={pushState()}
            onState={setDoctorPushState}
            onClose={() => setPushHelp(false)}
          />
        )}
      </Show>
      <Show when={pairing() ? workspace() : undefined}>
        {(diaries) => (
          <OverlayDialog
            open
            title="QR-код и ссылка для пациента"
            onClose={() => setPairing(undefined)}
          >
            <PairingView
              workspace={diaries()}
              patientId={pairing() ?? ''}
              onDone={() => setPairing(undefined)}
            />
          </OverlayDialog>
        )}
      </Show>
      <Show when={adding() ? workspace() : undefined}>
        {(diaries) => (
          <NewPatientScreen
            workspace={diaries()}
            draftId={props.draft}
            onDraft={props.onDraft}
            onBack={toList}
            onCreated={(id) => props.onReplacePatient(id)}
          />
        )}
      </Show>
      <Show when={overviewing() && isAdmin() ? session() : undefined}>
        {(signedIn) => <ServiceOverviewPage session={signedIn()} onBack={toList} />}
      </Show>
      <Show when={current()?.summary.id} keyed>
        {(patientId) => (
          <Show when={current()?.summary.id === patientId ? current() : undefined}>
            {(patient) => (
              <Show when={workspace()}>
                {(diaries) => (
                  <>
                    <div
                      class="diary-dash__patient"
                      classList={{ 'diary-dash__patient--chat': !props.view }}
                      hidden={Boolean(props.view && props.view !== 'monitoring')}
                    >
                      <DiaryPatientPage
                        workspace={diaries()}
                        patient={patient()}
                        version={version()}
                        monitoring={props.view === 'monitoring'}
                        monitoringMode={monitoringMode()}
                        onMonitoringMode={setMonitoringMode}
                        onBack={() =>
                          props.view === 'monitoring' ? toPatient(patient().summary.id) : toList()
                        }
                        onOpen={(sub) => openPatient(patient().summary.id, sub)}
                      />
                    </div>
                    <Switch>
                      <Match when={props.view === 'plan-draft'}>
                        <DictatedPlanPage
                          workspace={diaries()}
                          patient={patient()}
                          onClose={() => toPatient(patient().summary.id)}
                        />
                      </Match>
                      <Match
                        when={props.view === 'plan' ? patient().replica.invitation : undefined}
                      >
                        {(plan) => (
                          <PatientPlanPage
                            invitation={plan()}
                            onClose={() => toPatient(patient().summary.id)}
                            onEdit={
                              patient().summary.role === 'reader'
                                ? undefined
                                : () => openPatient(patient().summary.id, 'screen')
                            }
                          />
                        )}
                      </Match>
                      <Match when={props.view === 'screen' && replicaResults(patient().replica)}>
                        {(ready) => (
                          <PatientScreenPage
                            workspace={diaries()}
                            patient={patient()}
                            invitation={ready().invitation}
                            onClose={() => toPatient(patient().summary.id)}
                          />
                        )}
                      </Match>
                      <Match when={props.view === 'charts' && replicaResults(patient().replica)}>
                        {(ready) => (
                          <PatientChartsPage
                            workspace={diaries()}
                            patient={patient()}
                            results={ready()}
                            version={version()}
                            focus={props.chart}
                            onBack={() => toPatient(patient().summary.id)}
                            onMonitoringTab={(tab) => {
                              if (tab === 'trends') return;
                              setMonitoringMode(tab);
                              openPatient(patient().summary.id, 'monitoring');
                            }}
                            onFill={(day) => openPatient(patient().summary.id, `day/${day}`)}
                          />
                        )}
                      </Match>
                      <Match
                        when={
                          props.view === 'task' && props.task
                            ? replicaResults(patient().replica)
                            : undefined
                        }
                      >
                        {(ready) => (
                          <PatientAssignmentPage
                            results={ready()}
                            assignmentId={props.task ?? ''}
                            patientLabel={patient().replica.profile?.label ?? ''}
                            onBack={() => toPatient(patient().summary.id)}
                          />
                        )}
                      </Match>
                      <Match when={props.view === 'day' && props.day}>
                        {(day) => (
                          <PatientDayView
                            workspace={diaries()}
                            patient={patient()}
                            version={version()}
                            day={day()}
                            onBack={() => toPatient(patient().summary.id)}
                          />
                        )}
                      </Match>
                    </Switch>
                  </>
                )}
              </Show>
            )}
          </Show>
        )}
      </Show>
      <Show
        when={
          !(props.patientId && current()) &&
          !(adding() && workspace()) &&
          !(overviewing() && isAdmin())
        }
      >
        {/* Signed out, the sign-in is the whole screen: no header, no bottom bar (owner 2026-10-30). */}
        <Show when={session()}>
          <Page
            hero={PAGE_HEROES.patients}
            class="diary-dash__header"
            navigation={
              // In the diaries-only app there is nowhere to go back to.
              activeProfile() ? undefined : (
                <NavBack class="knowledge-back-button" aria-label="Назад" onClick={props.onBack} />
              )
            }
            title={
              <Heading depth={1} class="diary-dash__title">
                <img
                  class="diary-dash__logo"
                  src={`${import.meta.env.BASE_URL}diaries/logo.svg`}
                  alt=""
                  width="40"
                  height="40"
                />
                {props.section === 'tools'
                  ? 'Инструменты'
                  : props.section === 'chat'
                    ? 'Сигнум'
                    : 'Пациенты'}
              </Heading>
            }
            headerActions={actions()}
            help={
              <>
                <p>
                  Пациент заполняет дневник на своём телефоне — записи приходят сюда сами, вживую.
                  Экран пациента вы собираете из разделов: лекарства со временем приёма и сроком
                  курса, самочувствие, давление и пульс, описание, выбор, опросники.
                </p>
                <p>
                  Всё шифруется на устройствах: сервер хранит только шифр, прочитать его можете вы и
                  подключённые кураторы. Срочные отметки (например, мысли о самоповреждении в PHQ-9)
                  поднимаются наверх и приходят уведомлением.
                </p>
                <p>«⋯» — уведомления, демо-пациенты и выход.</p>
              </>
            }
          />
        </Show>
        <Show
          when={session()}
          fallback={
            <Show
              when={restored()}
              fallback={
                <>
                  <Page
                    class="diary-dash__loading-header"
                    navigation={
                      activeProfile() ? undefined : (
                        <NavBack
                          class="knowledge-back-button"
                          aria-label="Назад"
                          onClick={props.onBack}
                        />
                      )
                    }
                    title={<Heading depth={1}>Дневники пациентов</Heading>}
                  />
                  <PatientRowsSkeleton label="Загружаем дневники" testId="patient-list-skeleton" />
                </>
              }
            >
              <DoctorSignIn
                onSignedIn={(next) => {
                  startDoctor(next);
                }}
                // In the diaries-only app there is nowhere to go back to.
                onBack={activeProfile() ? undefined : props.onBack}
              />
            </Show>
          }
        >
          {(_signedIn) => (
            <>
              <Show when={offlineSince()}>
                {(since) => (
                  <p class="diary-dash__quiet" role="status" data-testid="diary-offline">
                    Нет связи с сервером: показана копия от{' '}
                    {new Date(since()).toLocaleString('ru-RU', {
                      day: 'numeric',
                      month: 'long',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                    . Обновится сама, когда связь вернётся.
                  </p>
                )}
              </Show>
              {/* The doctor keeps the diaries one tap away too: an app, not a site (owner 2026-11-03). */}
              <Show when={activeProfile() && !props.section}>
                <InstallCard
                  title="Установите «Сигнум» как приложение"
                  text="Откроется одним нажатием, как программа, работает без сети и сообщит о срочной отметке."
                  icon={`${import.meta.env.BASE_URL}diaries/icon-192.png`}
                />
              </Show>
              <Show when={error() || doctorLoadError()}>
                <p class="diary-dash__error" role="alert">
                  {error() || doctorLoadError()}
                </p>
              </Show>
              <Show when={props.section === 'tools'}>
                <DoctorTools
                  admin={isAdmin()}
                  onOverview={() => openPatient(SERVICE_OVERVIEW_ROUTE)}
                />
              </Show>
              <Show when={props.section !== 'tools'}>
                {/* Alerts show as «!» on their rows and in full on the patient's page (owner 2026-10-30). */}
                <Show
                  when={listReady()}
                  fallback={
                    <Show
                      when={!doctorLoadError()}
                      fallback={<Button onClick={retryDoctorLoad}>Повторить загрузку</Button>}
                    >
                      <Show
                        when={demo() === 'initial'}
                        fallback={
                          <PatientRowsSkeleton
                            label="Загружаем дневники"
                            testId="patient-list-skeleton"
                          />
                        }
                      >
                        <DiaryOpening label={demoSeeding()?.stage ?? 'Готовим демо-дневники'} />
                      </Show>
                    </Show>
                  }
                >
                  <Show
                    when={!props.section}
                    fallback={
                      <DoctorAssistant
                        session={_signedIn()}
                        patients={ordered().active}
                        onOpen={openPatient}
                        onCreate={() => openPatient(NEW_PATIENT_ROUTE)}
                      />
                    }
                  >
                    <NewPatientShelf
                      drafts={newPatientDrafts()}
                      onOpen={openDraft}
                      onDiscard={(id) => {
                        const current = session();
                        if (current) discardNewPatientDraft(current, id);
                      }}
                    />
                    <Show
                      when={patients().length}
                      fallback={
                        <EmptyState
                          glyph="users"
                          title="Пока нет пациентов"
                          text="Соберите экран дневника и покажите пациенту QR-код."
                          data-testid="diary-empty"
                          actions={
                            <>
                              <Button
                                variant="primary"
                                onClick={() => openPatient(NEW_PATIENT_ROUTE)}
                              >
                                Добавить пациента
                              </Button>
                              <Show when={workspace()}>
                                {(diaries) => (
                                  <Button
                                    disabled={Boolean(demo())}
                                    onClick={() => addDemo(diaries())}
                                  >
                                    Посмотреть на демо
                                  </Button>
                                )}
                              </Show>
                            </>
                          }
                        />
                      }
                    >
                      <PatientListTools
                        query={query()}
                        onQuery={typeQuery}
                        placeholder={`Поиск среди ${ordered().active.length} ${pluralize(ordered().active.length, 'пациента', 'пациентов', 'пациентов')}`}
                        order={order()}
                        onOrder={chooseOrder}
                      />
                      <Show when={ordered().active.length > 0}>
                        <HeaderCounters
                          counters={counters()}
                          active={filter()}
                          onToggle={toggleFilter}
                        />
                      </Show>
                      <ul
                        class="diary-dash-list"
                        classList={{
                          'diary-dash-list--empty': !activeIds().length && demo() !== 'background',
                        }}
                        ref={(element) => {
                          listElement = element;
                        }}
                      >
                        <For each={activeIds()}>{(id) => row(id)}</For>
                        <Show
                          when={(() => {
                            if (demo() !== 'background' || filtering()) return false;
                            const step = demoSeeding();
                            if (!step) return true;
                            if (step.patientId && activeIds().includes(step.patientId))
                              return false;
                            return !ordered().active.some(
                              (candidate) => candidate.replica.profile?.label === step.label,
                            );
                          })()}
                        >
                          <li
                            class="diary-dash-row diary-dash-row--skeleton"
                            role="status"
                            aria-busy="true"
                            aria-label={demoSeeding()?.stage ?? 'Готовим демо-пациента'}
                            data-testid="demo-patient-skeleton"
                          >
                            <span class="diary-dash-row__spinner" aria-hidden="true" />
                            <span class="diary-dash-row__seeding">
                              {demoSeeding()?.stage ?? 'Готовим демо-пациента'}
                            </span>
                          </li>
                        </Show>
                      </ul>
                      <Show
                        when={
                          filtering() &&
                          listed().active.length === 0 &&
                          listed().archived.length === 0
                        }
                      >
                        <div role="status">
                          <EmptyState
                            glyph="search"
                            title={
                              appliedQuery().trim()
                                ? 'Никого не нашли'
                                : 'По этому фильтру пациентов нет'
                            }
                            actions={
                              <Button
                                variant="primary"
                                icon={<AppGlyph name="users" class="diary-dash__glyph" />}
                                onClick={clearFilters}
                              >
                                Показать всех
                              </Button>
                            }
                          />
                        </div>
                      </Show>
                      <Show when={listed().archived.length}>
                        <button
                          type="button"
                          class="diary-dash__archive-toggle"
                          aria-expanded={showArchive()}
                          onClick={() => setShowArchive(!showArchive())}
                        >
                          <AppGlyph name="archive" class="diary-dash__glyph" />
                          Архив · {listed().archived.length}
                          <AppGlyph
                            name={showArchive() ? 'caret-up' : 'caret-down'}
                            class="diary-dash__glyph"
                          />
                        </button>
                        <Show when={showArchive()}>
                          <ul class="diary-dash-list diary-dash-list--archive">
                            <For each={archivedIds()}>{(id) => row(id)}</For>
                          </ul>
                          <Show when={deletable().length}>
                            <Button
                              variant="quiet"
                              class="diary-dash__archive-clear"
                              icon={<AppGlyph name="trash" />}
                              onClick={() => setDeleting(deletable())}
                            >
                              {deletable().length === 1 ? 'Удалить' : 'Удалить все'}
                            </Button>
                          </Show>
                        </Show>
                      </Show>
                    </Show>
                  </Show>
                </Show>
              </Show>
            </>
          )}
        </Show>
      </Show>
    </section>
  );
}
