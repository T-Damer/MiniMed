export type NotesRoute =
  | { readonly kind: 'index' }
  | { readonly kind: 'my' }
  | { readonly kind: 'conversations' }
  | { readonly kind: 'patients' }
  | { readonly kind: 'new-patient' }
  | { readonly kind: 'patient'; readonly patientId: string; readonly episodeId?: string }
  | { readonly kind: 'patient-dynamics'; readonly patientId: string }
  | { readonly kind: 'forms'; readonly patientId?: string; readonly episodeId?: string }
  | {
      readonly kind: 'form';
      readonly formId: string;
      readonly patientId?: string;
      readonly episodeId?: string;
    }
  | { readonly kind: 'saved' }
  /**
   * Connected patient diaries (ADR-0026): the list, «Новый пациент» (`new`, or `new/<draft>` to
   * continue a draft), one patient, its
   * patient view to edit (`screen`), one day as the patient saw it (`day`), its charts
   * (`charts`, optionally opened at one chart) or one assigned worksheet (`task`, CBT1).
   */
  | {
      readonly kind: 'diaries';
      readonly section?: 'chat' | 'tools';
      readonly patientId?: string;
      readonly view?: 'screen' | 'day' | 'charts' | 'task' | 'monitoring' | 'plan' | 'plan-draft';
      readonly day?: string;
      readonly chart?: string;
      readonly task?: string;
      /** «Новый пациент» continued from this draft (`new-patient-drafts.ts`). */
      readonly draft?: string;
    }
  | { readonly kind: 'antimicrobial-spectrum'; readonly query: string }
  | { readonly kind: 'vaccination'; readonly part?: string }
  | { readonly kind: 'skin-photo' }
  /** «Психический статус»; `recordingId` (`rec`) fills it from that conversation recording. */
  | { readonly kind: 'psy-status'; readonly recordingId?: string }
  | {
      readonly kind: 'drug-interactions';
      /** Names typed in a search query (`d`), looked up in the drug search when the tool opens. */
      readonly names: readonly string[];
      /** Exact drug cards (`c`), for a link that must find the same drugs again. */
      readonly cards: readonly string[];
    }
  | {
      readonly kind: 'drug-comparison';
      /** Names typed in a search query (`d`), looked up in the drug search when the tool opens. */
      readonly names: readonly string[];
      /** Exact drugs (`c`): `slug` or `slug|Trade name`. */
      readonly drugs: readonly string[];
    }
  | {
      readonly kind: 'prescription';
      /** Cards (`esklp.mnn.` slugs, `c`) to start the prescription with. */
      readonly cards: readonly string[];
      readonly patientId?: string;
      /** Age in days (`age`), body mass in kilograms (`w`), length of the course (`days`). */
      readonly ageDays?: number;
      readonly weightKg?: number;
      readonly days?: number;
      readonly group?: 'adult' | 'child';
    }
  | { readonly kind: 'templates'; readonly create?: boolean }
  /** CBT diaries and homework (CBT1): the catalog, one sheet (built-in `cbt-…` or a file id). */
  | { readonly kind: 'worksheets'; readonly materials?: boolean }
  | { readonly kind: 'worksheet'; readonly id: string; readonly edit?: boolean }
  | { readonly kind: 'template'; documentId: string }
  | { readonly kind: 'card'; readonly cardId: string }
  | { readonly kind: 'new-record'; readonly cardId: string }
  | { readonly kind: 'record'; readonly cardId: string; readonly noteId: string };

const FULLSCREEN_QUERY_KEY = 'fullscreen';
const CREATE_TEMPLATE_QUERY_KEY = 'create';
const PATIENT_EPISODE_QUERY_KEY = 'episode';
const FORM_PATIENT_QUERY_KEY = 'patient';
const VACCINATION_PART_QUERY_KEY = 'part';

function notesPathAndQuery(hash: string): readonly [string, string] {
  const separator = hash.indexOf('?');
  return separator < 0 ? [hash, ''] : [hash.slice(0, separator), hash.slice(separator + 1)];
}

export function readNotesRoute(
  hash = typeof window === 'undefined' ? '' : window.location.hash,
): NotesRoute {
  const [path, query] = notesPathAndQuery(hash);
  const parts = path.replace(/^#\/?/u, '').split('/');
  if (parts[0] !== 'notes' || !parts[1]) return { kind: 'index' };
  if (parts[1] === 'my') return { kind: 'my' };
  if (parts[1] === 'conversations') return { kind: 'conversations' };
  if (parts[1] === 'patients') {
    if (parts.length === 2) return { kind: 'patients' };
    if (parts[2] === 'new') return { kind: 'new-patient' };
    if (!parts[2]) return { kind: 'patients' };
    let patientId: string;
    try {
      patientId = decodeURIComponent(parts[2]);
    } catch {
      return { kind: 'patients' };
    }
    const requestedEpisodeId = new URLSearchParams(query).get(PATIENT_EPISODE_QUERY_KEY);
    return parts[3] === 'dynamics' && parts.length === 4
      ? { kind: 'patient-dynamics', patientId }
      : parts.length === 3
        ? {
            kind: 'patient',
            patientId,
            ...(requestedEpisodeId ? { episodeId: requestedEpisodeId } : {}),
          }
        : { kind: 'patients' };
  }
  if (parts[1] === 'forms') {
    const params = new URLSearchParams(query);
    const patientId = params.get(FORM_PATIENT_QUERY_KEY);
    const episodeId = params.get(PATIENT_EPISODE_QUERY_KEY);
    const context = {
      ...(patientId ? { patientId } : {}),
      ...(episodeId ? { episodeId } : {}),
    };
    if (parts.length !== 3 || !parts[2]) return { kind: 'forms', ...context };
    let formId: string;
    try {
      formId = decodeURIComponent(parts[2]);
    } catch {
      return { kind: 'forms', ...context };
    }
    return { kind: 'form', formId, ...context };
  }
  if (parts[1] === 'saved') return { kind: 'saved' };
  if (parts[1] === 'diaries') {
    const patientId = parts[2];
    if ((patientId === 'chat' || patientId === 'tools') && parts.length === 3)
      return { kind: 'diaries', section: patientId };
    if (patientId === 'new' && parts.length === 3) return { kind: 'diaries', patientId };
    // «Обзор сервиса» of the service owner (dashboard/ServiceOverviewPage.tsx).
    if (patientId === 'service' && parts.length === 3) return { kind: 'diaries', patientId };
    const draft = parts[3];
    if (patientId === 'new' && draft && /^[a-z0-9]{8,32}$/u.test(draft) && parts.length === 4) {
      return { kind: 'diaries', patientId, draft };
    }
    if (!patientId || !/^[a-z0-9]{12,32}$/u.test(patientId)) return { kind: 'diaries' };
    if (parts.length === 3) return { kind: 'diaries', patientId };
    if (parts[3] === 'monitoring' && parts.length === 4)
      return { kind: 'diaries', patientId, view: 'monitoring' };
    if (parts[3] === 'plan' && parts.length === 4)
      return { kind: 'diaries', patientId, view: 'plan' };
    if (parts[3] === 'plan-draft' && parts.length === 4)
      return { kind: 'diaries', patientId, view: 'plan-draft' };
    if (parts[3] === 'screen' && parts.length === 4) {
      return { kind: 'diaries', patientId, view: 'screen' };
    }
    if (parts[3] === 'charts' && parts.length === 4) {
      return { kind: 'diaries', patientId, view: 'charts' };
    }
    const chart = parts[4];
    if (parts[3] === 'charts' && chart && CHART_ID.test(chart) && parts.length === 5) {
      return { kind: 'diaries', patientId, view: 'charts', chart };
    }
    const task = parts[4];
    if (parts[3] === 'task' && task && /^[a-z0-9-]{1,24}$/u.test(task) && parts.length === 5) {
      return { kind: 'diaries', patientId, view: 'task', task };
    }
    const day = parts[4];
    if (parts[3] === 'day' && day && /^\d{4}-\d{2}-\d{2}$/u.test(day) && parts.length === 5) {
      return { kind: 'diaries', patientId, view: 'day', day };
    }
    return { kind: 'diaries', patientId };
  }
  if (parts[1] === 'vaccination') {
    const part = new URLSearchParams(query).get(VACCINATION_PART_QUERY_KEY);
    return part ? { kind: 'vaccination', part } : { kind: 'vaccination' };
  }
  if (parts[1] === 'skin-photo') return { kind: 'skin-photo' };
  if (parts[1] === 'psy-status') {
    const recordingId = new URLSearchParams(query).get('rec');
    return recordingId ? { kind: 'psy-status', recordingId } : { kind: 'psy-status' };
  }
  if (parts[1] === 'drug-interactions') {
    const params = new URLSearchParams(query);
    return { kind: 'drug-interactions', names: params.getAll('d'), cards: params.getAll('c') };
  }
  if (parts[1] === 'antimicrobial-spectrum') return { kind: 'antimicrobial-spectrum', query };
  if (parts[1] === 'drug-comparison') {
    const params = new URLSearchParams(query);
    return { kind: 'drug-comparison', names: params.getAll('d'), drugs: params.getAll('c') };
  }
  if (parts[1] === 'prescription') {
    const params = new URLSearchParams(query);
    const number = (key: string): number | undefined => {
      const value = Number(params.get(key));
      return params.get(key) !== null && Number.isFinite(value) && value > 0 ? value : undefined;
    };
    const patient = params.get('patient');
    const ageDays = number('age');
    const weightKg = number('w');
    const days = number('days');
    const group = params.get('group');
    return {
      kind: 'prescription',
      cards: params.getAll('c'),
      ...(patient ? { patientId: patient } : {}),
      ...(ageDays === undefined ? {} : { ageDays }),
      ...(weightKg === undefined ? {} : { weightKg }),
      ...(days === undefined ? {} : { days }),
      ...(group === 'adult' || group === 'child' ? { group } : {}),
    };
  }
  if (parts[1] === 'worksheets') {
    if (parts.length === 2 || !parts[2])
      return new URLSearchParams(query).get('materials') === '1'
        ? { kind: 'worksheets', materials: true }
        : { kind: 'worksheets' };
    let id: string;
    try {
      id = decodeURIComponent(parts[2]);
    } catch {
      return { kind: 'worksheets' };
    }
    if (parts.length === 3) return { kind: 'worksheet', id };
    if (parts.length === 4 && parts[3] === 'edit') return { kind: 'worksheet', id, edit: true };
    return { kind: 'worksheets' };
  }
  if (parts[1] === 'templates') {
    if (parts.length === 2) {
      return new URLSearchParams(query).get(CREATE_TEMPLATE_QUERY_KEY) === '1'
        ? { kind: 'templates', create: true }
        : { kind: 'templates' };
    }
    if (parts.length !== 3 || !parts[2]) return { kind: 'templates' };
    try {
      return { kind: 'template', documentId: decodeURIComponent(parts[2]) };
    } catch {
      return { kind: 'templates' };
    }
  }
  let cardId: string;
  try {
    cardId = decodeURIComponent(parts[1]);
  } catch {
    return { kind: 'index' };
  }
  if (parts.length === 2) return { kind: 'card', cardId };
  if (parts[2] !== 'records' || !parts[3]) return { kind: 'card', cardId };
  if (parts[3] === 'new') return { kind: 'new-record', cardId };
  try {
    return { kind: 'record', cardId, noteId: decodeURIComponent(parts[3]) };
  } catch {
    return { kind: 'card', cardId };
  }
}

export function notesPath(cardId?: string, noteId?: string): string {
  if (!cardId) return '#/notes';
  const card = encodeURIComponent(cardId);
  if (!noteId) return `#/notes/${card}`;
  return `#/notes/${card}/records/${encodeURIComponent(noteId)}`;
}

export function notesPatientsPath(
  patientId?: string,
  dynamics = false,
  episodeId?: string,
): string {
  if (!patientId) return '#/notes/patients';
  const encoded = encodeURIComponent(patientId);
  if (dynamics) return `#/notes/patients/${encoded}/dynamics`;
  const episodeQuery = episodeId
    ? `?${PATIENT_EPISODE_QUERY_KEY}=${encodeURIComponent(episodeId)}`
    : '';
  return `#/notes/patients/${encoded}${episodeQuery}`;
}

export function notesNewPatientPath(): string {
  return '#/notes/patients/new';
}

/** `#/notes/forms` lists the official forms; with a form id it opens that form's filling screen. */
export function notesFormsPath(
  formId?: string,
  options: { readonly patientId?: string; readonly episodeId?: string } = {},
): string {
  const params = new URLSearchParams();
  if (options.patientId) params.set(FORM_PATIENT_QUERY_KEY, options.patientId);
  if (options.episodeId) params.set(PATIENT_EPISODE_QUERY_KEY, options.episodeId);
  const query = params.toString();
  const base = formId ? `#/notes/forms/${encodeURIComponent(formId)}` : '#/notes/forms';
  return query ? `${base}?${query}` : base;
}

/** `#/notes/saved` opens «Избранное»: everything saved with the bookmark. */
export function notesSavedPath(): string {
  return '#/notes/saved';
}

/** `#/notes/vaccination` opens «Календарь прививок»; `part` picks national, plan, epidemic or procedure. */
export function notesVaccinationPath(part?: string): string {
  return part
    ? `#/notes/vaccination?${VACCINATION_PART_QUERY_KEY}=${encodeURIComponent(part)}`
    : '#/notes/vaccination';
}

/** `#/notes/psy-status` opens «Психический статус»; with a recording id it is filled from it. */
export function notesPsyStatusPath(recordingId?: string): string {
  return recordingId
    ? `#/notes/psy-status?rec=${encodeURIComponent(recordingId)}`
    : '#/notes/psy-status';
}

/** `#/notes/skin-photo` opens «Кожа по фото» (experimental modules only). */
export function notesSkinPhotoPath(): string {
  return '#/notes/skin-photo';
}

/** `#/notes/drug-interactions` opens «Взаимодействие препаратов», with drug names to look up (`d`) or exact cards (`c`). */
export function notesDrugInteractionsPath(
  names: readonly string[] = [],
  cards: readonly string[] = [],
): string {
  const params = new URLSearchParams();
  for (const name of names) params.append('d', name);
  for (const card of cards) params.append('c', card);
  const query = params.toString();
  return query ? `#/notes/drug-interactions?${query}` : '#/notes/drug-interactions';
}

/** `#/notes/drug-comparison` opens «Сравнение препаратов», with drug names to look up (`d`) or exact drugs (`c`). */
export function notesDrugComparisonPath(
  names: readonly string[] = [],
  drugs: readonly string[] = [],
): string {
  const params = new URLSearchParams();
  for (const name of names) params.append('d', name);
  for (const drug of drugs) params.append('c', drug);
  const query = params.toString();
  return query ? `#/notes/drug-comparison?${query}` : '#/notes/drug-comparison';
}

/**
 * `#/notes/prescription` opens «Назначение»; `c` are drug cards to start with, `age` the patient's
 * age in days, `w` the body mass in kilograms, `days` the length of the course.
 */
export function notesPrescriptionPath(
  options: {
    readonly cards?: readonly string[];
    readonly patientId?: string;
    readonly ageDays?: number;
    readonly weightKg?: number;
    readonly days?: number;
    readonly group?: 'adult' | 'child';
  } = {},
): string {
  const params = new URLSearchParams();
  for (const card of options.cards ?? []) params.append('c', card);
  if (options.patientId) params.set('patient', options.patientId);
  if (options.ageDays !== undefined) params.set('age', String(Math.round(options.ageDays)));
  if (options.weightKg !== undefined) params.set('w', String(options.weightKg));
  if (options.days !== undefined) params.set('days', String(options.days));
  if (options.group) params.set('group', options.group);
  const query = params.toString();
  return query ? `#/notes/prescription?${query}` : '#/notes/prescription';
}

export function notesTemplatesPath(create = false): string {
  return create ? '#/notes/templates?create=1' : '#/notes/templates';
}

export function notesWorksheetsPath(): string {
  return '#/notes/worksheets';
}

export function notesWorksheetPath(id: string, edit = false): string {
  return `${notesWorksheetsPath()}/${encodeURIComponent(id)}${edit ? '/edit' : ''}`;
}

export function noteTemplatePath(documentId: string): string {
  return `${notesTemplatesPath()}/${encodeURIComponent(documentId)}`;
}

export function isNotesFullscreenRoute(
  hash = typeof window === 'undefined' ? '' : window.location.hash,
): boolean {
  const [path, query] = notesPathAndQuery(hash);
  if (!path.startsWith('#/notes/')) return false;
  const route = readNotesRoute(hash);
  // Old shared/bookmarked record links open the same editor as new links.
  return (
    route.kind === 'record' ||
    route.kind === 'new-record' ||
    new URLSearchParams(query).get(FULLSCREEN_QUERY_KEY) === '1'
  );
}

export function withNotesFullscreen(hash: string, fullscreen: boolean): string {
  const [path, query] = notesPathAndQuery(hash);
  if (!path.startsWith('#/notes/')) return hash;
  const params = new URLSearchParams(query);
  if (fullscreen) params.set(FULLSCREEN_QUERY_KEY, '1');
  else params.delete(FULLSCREEN_QUERY_KEY);
  const nextQuery = params.toString();
  return nextQuery ? `${path}?${nextQuery}` : path;
}

/** A chart id in a diary address (`pressure`, `use-alcohol`, `q-phq-9`). */
const CHART_ID = /^[a-z0-9][a-z0-9-]{0,39}$/u;

/** A page under one patient: its view to edit, one day, its charts (at one chart). */
export type DiarySub =
  | 'screen'
  | 'monitoring'
  | 'plan'
  | 'plan-draft'
  | `day/${string}`
  | 'charts'
  | `charts/${string}`
  | `task/${string}`;

/**
 * `#/notes/diaries` lists connected diaries; `#/notes/diaries/<id>` opens one patient,
 * `…/<id>/screen` its patient view, `…/<id>/day/<YYYY-MM-DD>` one day as the patient saw it,
 * `…/<id>/charts[/<chart>]` its charts, `…/<id>/task/<assignment>` one assigned worksheet.
 */
export function diariesPath(patientId?: string, sub?: DiarySub): string {
  if (!patientId) return '#/notes/diaries';
  return sub ? `#/notes/diaries/${patientId}/${sub}` : `#/notes/diaries/${patientId}`;
}

/** «Обзор сервиса»: the service owner's numbers. */
export function diaryServicePath(): string {
  return '#/notes/diaries/service';
}

/** «Новый пациент»: an empty form, or the draft `draft` to continue. */
export function diaryNewPatientPath(draft?: string): string {
  return draft ? `#/notes/diaries/new/${draft}` : '#/notes/diaries/new';
}

export function notesMyNotesPath(): string {
  return '#/notes/my';
}

export function notesConversationsPath(): string {
  return '#/notes/conversations';
}

/** A single-record card is a note; multi-record cards remain collections. */
export function notesCardEntryPath(cardId: string, noteIds: readonly string[]): string {
  return notesPath(cardId, noteIds.length === 1 ? noteIds[0] : undefined);
}
