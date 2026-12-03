import type { CalculatorSchema, MedicalCore } from '@localmed/contracts';
import { lightStemRussian, tokenize } from '@localmed/search-lexical';

import type { CalculationRecord } from '@/state/calculation-history';
import { scheduleNoteRetentionCleanup } from '@/state/note-retention-cleanup';
import {
  personalMatchScore,
  personalQueryStems,
  wordMatchesQueryStem,
} from '@/state/personal-stem-match';

/**
 * Local patient cards and their nested notes.
 *
 * This is a personal trust layer: it never mixes with installed official content, it is never
 * published, and every surface that shows a match must label it as a personal record rather than an
 * official source.
 */
export interface PatientCard {
  readonly id: string;
  readonly title: string;
  /** Free-form context a doctor keeps at hand: age, weight, allergies, ward. */
  readonly summary: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/**
 * A reminder attached to a note. Completion keeps the record instead of deleting it: what condition
 * closed a clinical follow-up is itself part of the patient's history.
 */
export interface NoteReminder {
  readonly dueAt: string;
  /** Date-only reminders are due at the start of that day. */
  readonly allDay: boolean;
  readonly notificationEnabled: boolean;
  readonly completedAt: string | null;
  /** The condition/observation the doctor recorded when closing the reminder. */
  readonly completionNote: string;
}

export interface NoteAttachedScore {
  readonly label: string;
  readonly rawScore: number;
  readonly maximumScore: number;
  readonly percent: number;
}

export interface NoteAttachedOutput {
  readonly label: string;
  readonly display: string;
}

export interface NoteAttachedAssessmentResult {
  readonly kind: 'assessment';
  readonly recordId: string;
  readonly assessmentId: string;
  readonly slug: string;
  readonly specialtyId: string;
  readonly title: string;
  readonly headline: string;
  readonly summary: string;
  readonly scores: readonly NoteAttachedScore[];
  readonly manualText?: string;
  readonly disclaimer?: string;
}

export interface NoteAttachedCalculatorResult {
  readonly kind: 'calculator';
  readonly recordId: string;
  readonly calculatorId: string;
  readonly slug: string;
  readonly title: string;
  readonly inputSummary: string;
  readonly outputs: readonly NoteAttachedOutput[];
  readonly warnings: readonly string[];
  /** Immutable source context kept with the note so later schema changes cannot rewrite history. */
  readonly schemaSnapshot?: CalculatorSchema;
  readonly recordSnapshot?: CalculationRecord;
}

export type NoteAttachedResult = NoteAttachedAssessmentResult | NoteAttachedCalculatorResult;

export interface PatientNote {
  readonly id: string;
  readonly cardId: string;
  /** Notes nest inside notes, so a visit can hold its own follow-ups. */
  readonly parentNoteId: string | null;
  readonly title: string;
  readonly text: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly categories: readonly string[];
  readonly relatedDocumentIds: readonly string[];
  readonly attachedResults?: readonly NoteAttachedResult[];
  readonly reminder?: NoteReminder;
}

export interface PatientNotesSnapshot {
  readonly cards: readonly PatientCard[];
  readonly notes: readonly PatientNote[];
}

export interface PatientNoteDraft {
  readonly noteId: string;
  readonly title?: string;
  readonly text: string;
  readonly categories?: string;
  readonly reminderDate: string;
  readonly reminderTime: string;
  readonly savedAt: string;
}

export interface PatientNoteRevision {
  readonly noteId: string;
  readonly text: string;
  readonly title?: string;
  readonly savedAt: string;
}

export interface PatientNoteMatch {
  readonly card: PatientCard;
  /** Absent when the card itself matched rather than one of its notes. */
  readonly note: PatientNote | null;
  readonly score: number;
  readonly snippet: string;
}

export const PATIENT_NOTES_KEY = 'minimed.patient-notes.v1';
export const PATIENT_NOTE_DRAFTS_KEY = 'minimed.patient-note-drafts.v1';
export const PATIENT_NOTE_REVISIONS_KEY = 'minimed.patient-note-revisions.v1';
export const PATIENT_NOTES_EVENT = 'minimed:patient-notes-changed';

const MAX_SNIPPET_LENGTH = 180;
const EMPTY: PatientNotesSnapshot = { cards: [], notes: [] };
const DATABASE_NAME = 'minimed-personal-notes-v1';
const SNAPSHOT_STORE = 'snapshots';
const COLLEAGUE_NOTE_MARKER_KEY = 'minimed.colleague-note.v1';
const COLLEAGUE_CARD_ID = 'card-colleague-welcome';
const COLLEAGUE_NOTE_ID = 'note-colleague-welcome';
const COLLEAGUE_NOTE_TEXT =
  'Я сделал это приложение, чтобы тебе было удобно искать документы и записывать информацию о пациентах. Здесь же можно создавать напоминания — они появятся прямо в этом разделе. Для полноценной работы рекомендую скачать локальную ИИ-модель и всю базу знаний: так всё нужное останется под рукой, даже если пропадёт интернет.';

function isPatientNoteDraft(value: unknown): value is PatientNoteDraft {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<PatientNoteDraft>;
  return (
    typeof candidate.noteId === 'string' &&
    (candidate.title === undefined || typeof candidate.title === 'string') &&
    typeof candidate.text === 'string' &&
    (candidate.categories === undefined || typeof candidate.categories === 'string') &&
    typeof candidate.reminderDate === 'string' &&
    typeof candidate.reminderTime === 'string' &&
    typeof candidate.savedAt === 'string'
  );
}

function isPatientNoteRevision(value: unknown): value is PatientNoteRevision {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<PatientNoteRevision>;
  return (
    typeof candidate.noteId === 'string' &&
    (candidate.title === undefined || typeof candidate.title === 'string') &&
    typeof candidate.text === 'string' &&
    typeof candidate.savedAt === 'string'
  );
}

function readNoteStorage(key: string): Record<string, unknown> {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return {};
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return value as Record<string, unknown>;
  } catch {
    return {};
  }
}

function writeNoteStorage(key: string, value: Record<string, unknown>): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // The main note remains available even when browser draft storage is unavailable.
  }
}

export function loadPatientNoteDraft(noteId: string): PatientNoteDraft | null {
  const value = readNoteStorage(PATIENT_NOTE_DRAFTS_KEY)[noteId];
  return isPatientNoteDraft(value) ? value : null;
}

export function savePatientNoteDraft(draft: PatientNoteDraft): void {
  if (!draft.noteId) return;
  const drafts = readNoteStorage(PATIENT_NOTE_DRAFTS_KEY);
  drafts[draft.noteId] = draft;
  writeNoteStorage(PATIENT_NOTE_DRAFTS_KEY, drafts);
}

export function clearPatientNoteWorkingState(noteIds?: readonly string[]): void {
  try {
    if (!noteIds) {
      window.localStorage.removeItem(PATIENT_NOTE_DRAFTS_KEY);
      window.localStorage.removeItem(PATIENT_NOTE_REVISIONS_KEY);
      return;
    }
    const ids = new Set(noteIds.filter(Boolean));
    if (ids.size === 0) return;
    const drafts = readNoteStorage(PATIENT_NOTE_DRAFTS_KEY);
    const revisions = readNoteStorage(PATIENT_NOTE_REVISIONS_KEY);
    for (const noteId of ids) {
      delete drafts[noteId];
      delete revisions[noteId];
    }
    writeNoteStorage(PATIENT_NOTE_DRAFTS_KEY, drafts);
    writeNoteStorage(PATIENT_NOTE_REVISIONS_KEY, revisions);
  } catch {
    // Draft/revision state is optional editor recovery data; imported durable notes remain usable.
  }
}

export function removePatientNoteDraft(noteId: string): void {
  const drafts = readNoteStorage(PATIENT_NOTE_DRAFTS_KEY);
  if (!(noteId in drafts)) return;
  delete drafts[noteId];
  writeNoteStorage(PATIENT_NOTE_DRAFTS_KEY, drafts);
}

export const NOTE_REVISION_LIMIT = 50;
export const NOTE_REVISION_INTERVAL_MS = 30_000;

export function loadPatientNoteRevisions(noteId: string): readonly PatientNoteRevision[] {
  const value = readNoteStorage(PATIENT_NOTE_REVISIONS_KEY)[noteId];
  if (Array.isArray(value)) return value.filter(isPatientNoteRevision).slice(-NOTE_REVISION_LIMIT);
  return isPatientNoteRevision(value) ? [value] : [];
}

export function loadPreviousPatientNoteRevision(noteId: string): PatientNoteRevision | null {
  return loadPatientNoteRevisions(noteId).at(-1) ?? null;
}

/** The pre-edit state is retained once per interval; restoration always retains the replaced state. */
export function capturePatientNoteRevision(
  note: PatientNote,
  at = Date.now(),
  force = false,
): void {
  const history = loadPatientNoteRevisions(note.id);
  const latest = history.at(-1);
  if (latest?.text === note.text && latest.title === note.title) return;
  if (!force && latest && at - Date.parse(latest.savedAt) < NOTE_REVISION_INTERVAL_MS) return;
  const revisions = readNoteStorage(PATIENT_NOTE_REVISIONS_KEY);
  revisions[note.id] = [
    ...history,
    {
      noteId: note.id,
      text: note.text,
      title: note.title,
      savedAt: new Date(at).toISOString(),
    } satisfies PatientNoteRevision,
  ].slice(-NOTE_REVISION_LIMIT);
  // A failed revision write must not permit a restoration to overwrite the only current copy.
  window.localStorage.setItem(PATIENT_NOTE_REVISIONS_KEY, JSON.stringify(revisions));
}

function savePreviousPatientNoteRevision(note: PatientNote): void {
  try {
    capturePatientNoteRevision(note, Date.now(), true);
  } catch {
    console.warn('Не удалось сохранить предыдущую редакцию заметки.');
  }
}

function removePatientNoteRevision(noteId: string): void {
  const revisions = readNoteStorage(PATIENT_NOTE_REVISIONS_KEY);
  if (!(noteId in revisions)) return;
  delete revisions[noteId];
  writeNoteStorage(PATIENT_NOTE_REVISIONS_KEY, revisions);
}

function isCard(value: unknown): value is PatientCard {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<PatientCard>;
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.title === 'string' &&
    typeof candidate.summary === 'string' &&
    typeof candidate.createdAt === 'string' &&
    typeof candidate.updatedAt === 'string'
  );
}

function isNoteAttachedScore(value: unknown): value is NoteAttachedScore {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<NoteAttachedScore>;
  return (
    typeof candidate.label === 'string' &&
    typeof candidate.rawScore === 'number' &&
    typeof candidate.maximumScore === 'number' &&
    typeof candidate.percent === 'number'
  );
}

function isNoteAttachedOutput(value: unknown): value is NoteAttachedOutput {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<NoteAttachedOutput>;
  return typeof candidate.label === 'string' && typeof candidate.display === 'string';
}

function isNoteAttachedAssessmentResult(value: unknown): value is NoteAttachedAssessmentResult {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<NoteAttachedAssessmentResult>;
  return (
    candidate.kind === 'assessment' &&
    typeof candidate.recordId === 'string' &&
    typeof candidate.assessmentId === 'string' &&
    typeof candidate.slug === 'string' &&
    typeof candidate.specialtyId === 'string' &&
    typeof candidate.title === 'string' &&
    typeof candidate.headline === 'string' &&
    typeof candidate.summary === 'string' &&
    Array.isArray(candidate.scores) &&
    candidate.scores.every(isNoteAttachedScore) &&
    (candidate.manualText === undefined || typeof candidate.manualText === 'string') &&
    (candidate.disclaimer === undefined || typeof candidate.disclaimer === 'string')
  );
}

function isNoteAttachedCalculatorResult(value: unknown): value is NoteAttachedCalculatorResult {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<NoteAttachedCalculatorResult>;
  return (
    candidate.kind === 'calculator' &&
    typeof candidate.recordId === 'string' &&
    typeof candidate.calculatorId === 'string' &&
    typeof candidate.slug === 'string' &&
    typeof candidate.title === 'string' &&
    typeof candidate.inputSummary === 'string' &&
    Array.isArray(candidate.outputs) &&
    candidate.outputs.every(isNoteAttachedOutput) &&
    Array.isArray(candidate.warnings) &&
    candidate.warnings.every((warning): warning is string => typeof warning === 'string') &&
    (candidate.schemaSnapshot === undefined ||
      isCalculatorSchemaSnapshot(candidate.schemaSnapshot)) &&
    (candidate.recordSnapshot === undefined ||
      isCalculationRecordSnapshot(candidate.recordSnapshot))
  );
}

function isCalculatorSchemaSnapshot(value: unknown): value is CalculatorSchema {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<CalculatorSchema>;
  return (
    candidate.schemaVersion === 2 &&
    typeof candidate.id === 'string' &&
    typeof candidate.title === 'string' &&
    Array.isArray(candidate.inputs) &&
    Array.isArray(candidate.steps)
  );
}

function isCalculationRecordSnapshot(value: unknown): value is CalculationRecord {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<CalculationRecord>;
  const result = candidate.result;
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.calculatorId === 'string' &&
    typeof candidate.inputSummary === 'string' &&
    Boolean(result) &&
    typeof result === 'object' &&
    result.ok === true &&
    typeof result.formula === 'string' &&
    Array.isArray(result.trace)
  );
}

function isNoteAttachedResult(value: unknown): value is NoteAttachedResult {
  return isNoteAttachedAssessmentResult(value) || isNoteAttachedCalculatorResult(value);
}

function isReminder(value: unknown): value is NoteReminder {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<NoteReminder>;
  return (
    typeof candidate.dueAt === 'string' &&
    typeof candidate.allDay === 'boolean' &&
    (candidate.notificationEnabled === undefined ||
      typeof candidate.notificationEnabled === 'boolean') &&
    (candidate.completedAt === null || typeof candidate.completedAt === 'string') &&
    typeof candidate.completionNote === 'string'
  );
}

function isNote(value: unknown): value is PatientNote {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<PatientNote>;
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.cardId === 'string' &&
    (candidate.parentNoteId === null || typeof candidate.parentNoteId === 'string') &&
    (candidate.title === undefined || typeof candidate.title === 'string') &&
    typeof candidate.text === 'string' &&
    typeof candidate.createdAt === 'string' &&
    typeof candidate.updatedAt === 'string' &&
    (candidate.reminder === undefined || isReminder(candidate.reminder))
  );
}

function normalizedAttachedResults(value: unknown): readonly NoteAttachedResult[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const results = value.filter(isNoteAttachedResult);
  return results.length > 0 ? results : undefined;
}

function noteAttachedSearchText(result: NoteAttachedResult): string {
  if (result.kind === 'assessment') {
    return [
      result.title,
      result.headline,
      result.summary,
      result.manualText,
      ...result.scores.map(
        (score) => `${score.label} ${score.rawScore} ${score.maximumScore} ${score.percent}`,
      ),
    ]
      .filter(Boolean)
      .join(' ');
  }
  return [
    result.title,
    result.inputSummary,
    ...result.outputs.map((output) => `${output.label} ${output.display}`),
    ...result.warnings,
  ].join(' ');
}

function noteSearchableText(
  text: string,
  attachedResults?: readonly NoteAttachedResult[],
  title = '',
): string {
  const attachmentText = (attachedResults ?? []).map(noteAttachedSearchText).join(' ');
  return `${title} ${text} ${attachmentText}`.trim();
}

function normalizedNote(note: PatientNote): PatientNote {
  const { attachedResults: rawAttachedResults, ...rest } = note;
  const title = typeof note.title === 'string' ? note.title.trim() : '';
  const attachedResults = normalizedAttachedResults(rawAttachedResults);
  const searchableText = noteSearchableText(note.text, attachedResults, title);
  const normalized = {
    ...rest,
    title,
    categories: Array.isArray(note.categories)
      ? normalizeNoteCategories(note.categories)
      : categorizeNoteText(searchableText),
    relatedDocumentIds: Array.isArray(note.relatedDocumentIds)
      ? note.relatedDocumentIds.filter(
          (documentId): documentId is string => typeof documentId === 'string',
        )
      : [],
    ...(attachedResults ? { attachedResults } : {}),
  };
  return note.reminder
    ? {
        ...normalized,
        reminder: {
          ...note.reminder,
          notificationEnabled: note.reminder.notificationEnabled ?? false,
        },
      }
    : normalized;
}

function normalizeNoteCategories(categories: readonly string[]): readonly string[] {
  return [...new Set(categories.map((category) => category.trim()).filter(Boolean))];
}

export function categorizeNoteText(text: string): readonly string[] {
  const normalized = text.toLocaleLowerCase('ru-RU').replaceAll('ё', 'е');
  const categories = [
    [/(?:ребен|детск|педиатр|новорожден)/u, 'Педиатрия'],
    [/(?:операц|хирург|рана|перелом|шов)/u, 'Хирургия'],
    [/(?:препарат|лекарств|доз|таблет|инъекц|антибиот)/u, 'Препараты'],
    [/(?:анализ|диагност|узи|рентген|кт|мрт)/u, 'Диагностика'],
    [/(?:приказ|закон|справк|мсэ|инвалидност)/u, 'Право'],
  ]
    .filter(([pattern]) => (pattern as RegExp).test(normalized))
    .map(([, category]) => category as string);
  return categories.length > 0 ? categories : ['Общее'];
}

function createId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function loadPatientNotes(): PatientNotesSnapshot {
  try {
    const raw = window.localStorage.getItem(PATIENT_NOTES_KEY);
    if (!raw) return EMPTY;
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object') return EMPTY;
    const candidate = value as { readonly cards?: unknown; readonly notes?: unknown };
    const cards = Array.isArray(candidate.cards) ? candidate.cards.filter(isCard) : [];
    const notes = Array.isArray(candidate.notes)
      ? candidate.notes.filter(isNote).map(normalizedNote)
      : [];
    // Drop orphans so a partially corrupted record cannot hide notes under a missing card.
    const cardIds = new Set(cards.map((card) => card.id));
    return { cards, notes: notes.filter((note) => cardIds.has(note.cardId)) };
  } catch {
    return EMPTY;
  }
}

function persist(snapshot: PatientNotesSnapshot): PatientNotesSnapshot {
  window.localStorage.setItem(PATIENT_NOTES_KEY, JSON.stringify(snapshot));
  void persistToIndexedDb(snapshot).catch(() => {
    console.warn('Заметки сохранены локально, но IndexedDB сейчас недоступна.');
  });
  window.dispatchEvent(new CustomEvent(PATIENT_NOTES_EVENT, { detail: snapshot }));
  void import('@/state/note-library-sync')
    .then(({ schedulePatientNotesLibrarySync }) => schedulePatientNotesLibrarySync())
    .catch((cause) => {
      console.warn(
        cause instanceof Error
          ? `Не удалось подключить синхронизацию заметок: ${cause.message}`
          : 'Не удалось подключить синхронизацию заметок.',
      );
    });
  return snapshot;
}

/** Adds the editable welcome note once; its marker prevents a deleted note from returning. */
export function injectColleagueNote(): PatientNotesSnapshot {
  const current = loadPatientNotes();
  if (window.localStorage.getItem(COLLEAGUE_NOTE_MARKER_KEY)) return current;
  window.localStorage.setItem(COLLEAGUE_NOTE_MARKER_KEY, '1');
  if (
    current.cards.some((card) => card.id === COLLEAGUE_CARD_ID) ||
    current.notes.some((note) => note.id === COLLEAGUE_NOTE_ID)
  ) {
    return current;
  }
  const now = new Date().toISOString();
  return persist({
    cards: [
      {
        id: COLLEAGUE_CARD_ID,
        title: 'Привет, коллега!',
        summary: '',
        createdAt: now,
        updatedAt: now,
      },
      ...current.cards,
    ],
    notes: [
      ...current.notes,
      {
        id: COLLEAGUE_NOTE_ID,
        cardId: COLLEAGUE_CARD_ID,
        parentNoteId: null,
        title: '',
        text: COLLEAGUE_NOTE_TEXT,
        createdAt: now,
        updatedAt: now,
        categories: ['Общее'],
        relatedDocumentIds: [],
      },
    ],
  });
}

function openNotesDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(SNAPSHOT_STORE)) {
        request.result.createObjectStore(SNAPSHOT_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Не удалось открыть заметки.'));
  });
}

async function persistToIndexedDb(snapshot: PatientNotesSnapshot): Promise<void> {
  if (!('indexedDB' in globalThis) || !indexedDB) return;
  const database = await openNotesDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(SNAPSHOT_STORE, 'readwrite');
      transaction.objectStore(SNAPSHOT_STORE).put(snapshot, 'current');
      transaction.oncomplete = () => resolve();
      transaction.onerror = () =>
        reject(transaction.error ?? new Error('Не удалось сохранить заметки.'));
    });
  } finally {
    database.close();
  }
}

export async function hydratePatientNotesFromIndexedDb(): Promise<PatientNotesSnapshot> {
  const local = loadPatientNotes();
  if (local.cards.length > 0 || local.notes.length > 0) {
    await persistToIndexedDb(local);
    return local;
  }
  if (!('indexedDB' in globalThis) || !indexedDB) return local;
  const database = await openNotesDatabase();
  try {
    const stored = await new Promise<PatientNotesSnapshot | undefined>((resolve, reject) => {
      const request = database
        .transaction(SNAPSHOT_STORE, 'readonly')
        .objectStore(SNAPSHOT_STORE)
        .get('current') as IDBRequest<PatientNotesSnapshot | undefined>;
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('Не удалось прочитать заметки.'));
    });
    if (!stored) return local;
    return persist({
      cards: stored.cards.filter(isCard),
      notes: stored.notes.filter(isNote).map(normalizedNote),
    });
  } finally {
    database.close();
  }
}

export function parsePatientNotesSnapshot(value: unknown): PatientNotesSnapshot {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Повреждён snapshot личных заметок.');
  }
  const candidate = value as { readonly cards?: unknown; readonly notes?: unknown };
  if (!Array.isArray(candidate.cards) || !candidate.cards.every(isCard)) {
    throw new Error('Backup содержит повреждённые карточки заметок.');
  }
  if (!Array.isArray(candidate.notes) || !candidate.notes.every(isNote)) {
    throw new Error('Backup содержит повреждённые записи.');
  }

  const cards = candidate.cards;
  const notes = candidate.notes.map(normalizedNote);
  const cardIds = new Set<string>();
  for (const card of cards) {
    if (!card.id || cardIds.has(card.id)) {
      throw new Error('ID карточек в backup должны быть уникальны.');
    }
    cardIds.add(card.id);
  }

  const notesById = new Map<string, PatientNote>();
  for (const note of notes) {
    if (!note.id || notesById.has(note.id)) {
      throw new Error('ID заметок в backup должны быть уникальны.');
    }
    if (!cardIds.has(note.cardId)) throw new Error('Backup содержит заметку без карточки.');
    notesById.set(note.id, note);
  }

  for (const note of notes) {
    if (!note.parentNoteId) continue;
    const parent = notesById.get(note.parentNoteId);
    if (!parent || parent.cardId !== note.cardId) {
      throw new Error('Backup содержит неверную иерархию заметок.');
    }
    const visited = new Set<string>([note.id]);
    let cursor: PatientNote | undefined = parent;
    while (cursor) {
      if (visited.has(cursor.id)) throw new Error('Backup содержит цикл вложенных заметок.');
      visited.add(cursor.id);
      cursor = cursor.parentNoteId ? notesById.get(cursor.parentNoteId) : undefined;
    }
  }

  return { cards, notes };
}

export async function replacePatientNotesSnapshot(value: unknown): Promise<PatientNotesSnapshot> {
  const snapshot = parsePatientNotesSnapshot(value);
  persist(snapshot);
  await persistToIndexedDb(snapshot);
  return snapshot;
}

export function createPatientCard(title: string, summary = ''): PatientNotesSnapshot {
  const trimmed = title.trim();
  if (!trimmed) return loadPatientNotes();
  const now = new Date().toISOString();
  const current = loadPatientNotes();
  const card: PatientCard = {
    id: createId('card'),
    title: trimmed,
    summary: summary.trim(),
    createdAt: now,
    updatedAt: now,
  };
  return persist({ cards: [card, ...current.cards], notes: current.notes });
}

export function updatePatientCard(
  cardId: string,
  changes: { readonly title?: string; readonly summary?: string },
): PatientNotesSnapshot {
  const current = loadPatientNotes();
  const now = new Date().toISOString();
  return persist({
    cards: current.cards.map((card) =>
      card.id === cardId
        ? {
            ...card,
            title: changes.title?.trim() ? changes.title.trim() : card.title,
            summary: changes.summary === undefined ? card.summary : changes.summary.trim(),
            updatedAt: now,
          }
        : card,
    ),
    notes: current.notes,
  });
}

/** Removes a card together with every note beneath it: a card is the retention boundary. */
export function removePatientCard(cardId: string): PatientNotesSnapshot {
  const current = loadPatientNotes();
  const doomedNoteIds = current.notes
    .filter((note) => note.cardId === cardId)
    .map((note) => note.id);
  for (const noteId of doomedNoteIds) {
    removePatientNoteDraft(noteId);
    removePatientNoteRevision(noteId);
  }
  scheduleNoteRetentionCleanup(doomedNoteIds);
  return persist({
    cards: current.cards.filter((card) => card.id !== cardId),
    notes: current.notes.filter((note) => note.cardId !== cardId),
  });
}

export function addPatientNote(
  cardId: string,
  text: string,
  parentNoteId: string | null = null,
  options?: {
    readonly attachedResults?: readonly NoteAttachedResult[];
    readonly categories?: readonly string[];
    readonly title?: string;
    /** Editor records may contain only a title or attachments added immediately afterwards. */
    readonly allowEmpty?: boolean;
  },
): PatientNotesSnapshot {
  const title = options?.title?.trim() ?? '';
  const trimmed = text.trim();
  const attachedResults = normalizedAttachedResults(options?.attachedResults);
  const hasAttachments = (attachedResults?.length ?? 0) > 0;
  const current = loadPatientNotes();
  if (
    (!trimmed && !hasAttachments && !options?.allowEmpty) ||
    !current.cards.some((card) => card.id === cardId)
  ) {
    return current;
  }
  if (parentNoteId && !current.notes.some((note) => note.id === parentNoteId)) return current;
  const now = new Date().toISOString();
  const note: PatientNote = {
    id: createId('note'),
    cardId,
    parentNoteId,
    title,
    text: options?.allowEmpty ? text : trimmed,
    createdAt: now,
    updatedAt: now,
    categories:
      options?.categories === undefined
        ? categorizeNoteText(noteSearchableText(trimmed, attachedResults, title))
        : normalizeNoteCategories(options.categories),
    relatedDocumentIds: [],
    ...(attachedResults ? { attachedResults } : {}),
  };
  return persist({ cards: current.cards, notes: [...current.notes, note] });
}

export function updatePatientNote(noteId: string, text: string): PatientNotesSnapshot {
  const trimmed = text.trim();
  const current = loadPatientNotes();
  const existing = current.notes.find((note) => note.id === noteId);
  if (!existing) return current;
  const hasAttachments = (existing.attachedResults?.length ?? 0) > 0;
  if (!trimmed && !hasAttachments) return current;
  if (existing.text === trimmed) return current;
  savePreviousPatientNoteRevision(existing);
  const now = new Date().toISOString();
  return persist({
    cards: current.cards,
    notes: current.notes.map((note) =>
      note.id === noteId
        ? {
            ...note,
            text: trimmed,
            updatedAt: now,
          }
        : note,
    ),
  });
}

/** One editor save persists title and body together, including a deliberately cleared body. */
export function savePatientNoteContent(
  noteId: string,
  content: { readonly title: string; readonly text: string },
  forceRevision = false,
  at = Date.now(),
): PatientNotesSnapshot {
  const current = loadPatientNotes();
  const existing = current.notes.find((note) => note.id === noteId);
  if (!existing || (existing.text === content.text && existing.title === content.title))
    return current;
  try {
    capturePatientNoteRevision(existing, at, forceRevision);
  } catch (cause) {
    if (forceRevision) throw cause;
    // History is optional on an ordinary autosave; never discard the latest typed text.
    console.warn('Не удалось сохранить историю редакций заметки.');
  }
  return persist({
    cards: current.cards,
    notes: current.notes.map((note) =>
      note.id === noteId ? { ...note, ...content, updatedAt: new Date(at).toISOString() } : note,
    ),
  });
}

export function restorePatientNoteRevision(
  noteId: string,
  revision: PatientNoteRevision,
): PatientNotesSnapshot {
  const note = loadPatientNotes().notes.find((entry) => entry.id === noteId);
  if (!note || revision.noteId !== noteId) return loadPatientNotes();
  return savePatientNoteContent(
    noteId,
    { title: revision.title ?? note.title, text: revision.text },
    true,
  );
}

export function updatePatientNoteTitle(noteId: string, title: string): PatientNotesSnapshot {
  const trimmed = title.trim();
  const current = loadPatientNotes();
  const existing = current.notes.find((note) => note.id === noteId);
  if (!existing || existing.title === trimmed) return current;
  const now = new Date().toISOString();
  return persist({
    cards: current.cards,
    notes: current.notes.map((note) =>
      note.id === noteId
        ? {
            ...note,
            title: trimmed,
            updatedAt: now,
          }
        : note,
    ),
  });
}

export function updatePatientNoteCategories(
  noteId: string,
  categories: readonly string[],
): PatientNotesSnapshot {
  const normalized = normalizeNoteCategories(categories);
  const current = loadPatientNotes();
  const existing = current.notes.find((note) => note.id === noteId);
  if (!existing || existing.categories.join('\u0000') === normalized.join('\u0000')) return current;
  const now = new Date().toISOString();
  return persist({
    cards: current.cards,
    notes: current.notes.map((note) =>
      note.id === noteId ? { ...note, categories: normalized, updatedAt: now } : note,
    ),
  });
}

export async function enrichPatientNote(noteId: string, core: MedicalCore): Promise<void> {
  const current = loadPatientNotes();
  const note = current.notes.find((item) => item.id === noteId);
  if (!note) return;
  const query = noteSearchableText(note.text, note.attachedResults, note.title);
  if (!query) return;
  const result = await core.search({
    query,
    mode: 'auto',
    filters: {},
    limit: 5,
    includeSuggestions: false,
  });
  if (!result.ok) return;
  const meaningfulTerms = new Set(tokenize(query).map(lightStemRussian)).size;
  const minimumMatches = meaningfulTerms >= 3 ? 2 : 1;
  const relatedDocumentIds = result.value.groups
    .filter((group) =>
      group.results.some(
        (searchResult) =>
          new Set(searchResult.matchedTerms.map(lightStemRussian)).size >= minimumMatches,
      ),
    )
    .map((group) => group.documentId)
    .slice(0, 5);
  const latest = loadPatientNotes();
  const currentNote = latest.notes.find((item) => item.id === noteId);
  if (!currentNote || currentNote.title !== note.title || currentNote.text !== note.text) return;
  persist({
    cards: latest.cards,
    notes: latest.notes.map((item) =>
      item.id === noteId ? { ...item, relatedDocumentIds } : item,
    ),
  });
}

/** Removes a note and its descendants, so deleting a visit cannot leave dangling follow-ups. */
export function removePatientNote(noteId: string): PatientNotesSnapshot {
  const current = loadPatientNotes();
  const doomed = new Set<string>([noteId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const note of current.notes) {
      if (note.parentNoteId && doomed.has(note.parentNoteId) && !doomed.has(note.id)) {
        doomed.add(note.id);
        grew = true;
      }
    }
  }
  for (const doomedNoteId of doomed) {
    removePatientNoteDraft(doomedNoteId);
    removePatientNoteRevision(doomedNoteId);
  }
  scheduleNoteRetentionCleanup([...doomed]);
  return persist({
    cards: current.cards,
    notes: current.notes.filter((note) => !doomed.has(note.id)),
  });
}

/**
 * Attaches or reschedules a reminder. A new reminder may point at any future moment; an existing
 * pending reminder can only move forward — a follow-up is postponed, never quietly moved earlier.
 */
export function setNoteReminder(
  noteId: string,
  dueAt: string,
  allDay: boolean,
  notificationEnabled = false,
): PatientNotesSnapshot {
  const current = loadPatientNotes();
  const note = current.notes.find((item) => item.id === noteId);
  if (!note) return current;
  const due = new Date(dueAt);
  if (Number.isNaN(due.getTime()) || due.getTime() <= Date.now()) return current;
  const existing = note.reminder;
  if (
    existing &&
    existing.completedAt === null &&
    due.getTime() < new Date(existing.dueAt).getTime()
  ) {
    return current;
  }
  const reminder: NoteReminder = {
    dueAt: due.toISOString(),
    allDay,
    notificationEnabled,
    completedAt: null,
    completionNote: existing?.completionNote ?? '',
  };
  return persist({
    cards: current.cards,
    notes: current.notes.map((item) =>
      item.id === noteId ? { ...item, reminder, updatedAt: new Date().toISOString() } : item,
    ),
  });
}

export function completeNoteReminder(noteId: string, completionNote: string): PatientNotesSnapshot {
  const current = loadPatientNotes();
  const note = current.notes.find((item) => item.id === noteId);
  if (!note?.reminder || note.reminder.completedAt !== null) return current;
  const now = new Date().toISOString();
  const reminder: NoteReminder = {
    ...note.reminder,
    completedAt: now,
    completionNote: completionNote.trim(),
  };
  return persist({
    cards: current.cards,
    notes: current.notes.map((item) =>
      item.id === noteId ? { ...item, reminder, updatedAt: now } : item,
    ),
  });
}

export function isReminderDue(reminder: NoteReminder, at = Date.now()): boolean {
  return reminder.completedAt === null && new Date(reminder.dueAt).getTime() <= at;
}

/** Notes whose pending reminder has come due, most overdue first. */
export function dueReminderNotes(
  snapshot: PatientNotesSnapshot,
  at = Date.now(),
): readonly PatientNote[] {
  return snapshot.notes
    .filter((note) => note.reminder && isReminderDue(note.reminder, at))
    .toSorted((left, right) =>
      (left.reminder?.dueAt ?? '').localeCompare(right.reminder?.dueAt ?? ''),
    );
}

export function childNotes(
  snapshot: PatientNotesSnapshot,
  cardId: string,
  parentNoteId: string | null,
): readonly PatientNote[] {
  return snapshot.notes
    .filter((note) => note.cardId === cardId && note.parentNoteId === parentNoteId)
    .toSorted((left, right) => left.createdAt.localeCompare(right.createdAt));
}

function snippetFor(text: string, queryStems: readonly string[]): string {
  const words = text.split(/\s+/u);
  const hitIndex = words.findIndex((word) => wordMatchesQueryStem(word, queryStems));
  if (hitIndex < 0) {
    return text.length <= MAX_SNIPPET_LENGTH ? text : `${text.slice(0, MAX_SNIPPET_LENGTH - 1)}…`;
  }
  const start = Math.max(0, hitIndex - 6);
  const snippet = words.slice(start, start + 18).join(' ');
  const prefix = start > 0 ? '…' : '';
  const suffix = start + 18 < words.length ? '…' : '';
  return `${prefix}${snippet}${suffix}`;
}

/**
 * Matches personal records for a query. Distinctive stems must all appear (inflected forms count);
 * a shared generic leftover like «мг» or «дети» is not enough when the query names a specific term.
 */
export function searchPatientNotes(query: string, limit = 8): readonly PatientNoteMatch[] {
  const queryStems = personalQueryStems(query);
  if (queryStems.length === 0) return [];
  const snapshot = loadPatientNotes();
  const cardsById = new Map(snapshot.cards.map((card) => [card.id, card]));
  const matches: PatientNoteMatch[] = [];

  const scoreOf = (text: string): number => personalMatchScore(queryStems, text);

  for (const card of snapshot.cards) {
    const score = scoreOf(`${card.title} ${card.summary}`);
    if (score > 0) {
      matches.push({
        card,
        note: null,
        score,
        snippet: snippetFor(card.summary || card.title, queryStems),
      });
    }
  }

  for (const note of snapshot.notes) {
    const card = cardsById.get(note.cardId);
    if (!card) continue;
    const searchableText = noteSearchableText(note.text, note.attachedResults, note.title);
    const score = scoreOf(searchableText);
    if (score > 0) {
      matches.push({ card, note, score, snippet: snippetFor(searchableText, queryStems) });
    }
  }

  return matches
    .toSorted((left, right) => {
      if (right.score !== left.score) return right.score - left.score;
      const leftAt = left.note?.updatedAt ?? left.card.updatedAt;
      const rightAt = right.note?.updatedAt ?? right.card.updatedAt;
      return rightAt.localeCompare(leftAt);
    })
    .slice(0, limit);
}
