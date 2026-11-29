import {
  DIARY_FORMAT_VERSION,
  type DiaryEntry,
  type DiaryField,
  DiaryFormatError,
  type DiaryInvitation,
  type DiaryPlanValue,
  type DiaryResults,
  type DiaryValue,
  parseDiaryInvitation,
  parseDiaryResults,
} from '@/features/diary/diary-model';

/**
 * Transport for invitations (a URL fragment) and results (one or more QR codes).
 * Payload text: `z` + base64url(deflate-raw(JSON)) or `j` + base64url(JSON) when the runtime
 * has no CompressionStream. The fragment is never sent to a web server.
 */

const RESULT_PREFIX = 'MMD1';
/** Characters of payload per QR code: small enough for a phone camera to read reliably. */
export const DIARY_QR_CHUNK = 700;
const MAX_PARTS = 40;
const MAX_PAYLOAD = DIARY_QR_CHUNK * MAX_PARTS;
/** Enough for 1,500 validated entries while bounding decompression before JSON.parse. */
export const MAX_DIARY_JSON_BYTES = 1024 * 1024;

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/u, '');
}

function fromBase64Url(value: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]*$/u.test(value)) throw new DiaryFormatError('Повреждённые данные дневника.');
  const padded = value.replaceAll('-', '+').replaceAll('_', '/');
  const binary = atob(padded + '='.repeat((4 - (padded.length % 4)) % 4));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function transform(
  bytes: Uint8Array<ArrayBuffer>,
  stream: CompressionStream,
): Promise<Uint8Array<ArrayBuffer>> {
  const output = new Blob([bytes]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(output).arrayBuffer());
}

async function decompressBounded(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = stream.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let total = 0;
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      const chunk = Uint8Array.from(next.value);
      total += chunk.byteLength;
      if (total > MAX_DIARY_JSON_BYTES) {
        await reader.cancel();
        throw new DiaryFormatError('Распакованные данные дневника слишком велики.');
      }
      chunks.push(chunk);
    }
  } finally {
    reader.releaseLock();
  }
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

export async function encodePayload(value: unknown): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(value));
  if (json.byteLength > MAX_DIARY_JSON_BYTES) {
    throw new DiaryFormatError('Данные дневника слишком велики.');
  }
  if (typeof CompressionStream === 'undefined') return `j${toBase64Url(json)}`;
  return `z${toBase64Url(await transform(json, new CompressionStream('deflate-raw')))}`;
}

export async function decodePayload(text: string): Promise<unknown> {
  if (text.length > MAX_PAYLOAD) throw new DiaryFormatError('Данные дневника слишком велики.');
  const mode = text[0];
  const bytes = fromBase64Url(text.slice(1));
  let json: Uint8Array<ArrayBuffer>;
  if (mode === 'j') {
    if (bytes.byteLength > MAX_DIARY_JSON_BYTES) {
      throw new DiaryFormatError('Данные дневника слишком велики.');
    }
    json = bytes;
  } else if (mode === 'z') {
    if (typeof DecompressionStream === 'undefined') {
      throw new DiaryFormatError('Браузер не умеет распаковывать сжатые данные дневника.');
    }
    try {
      json = await decompressBounded(bytes);
    } catch (cause) {
      if (cause instanceof DiaryFormatError) throw cause;
      throw new DiaryFormatError('Повреждённые данные дневника.', { cause });
    }
  } else throw new DiaryFormatError('Неизвестный формат данных дневника.');
  try {
    return JSON.parse(new TextDecoder().decode(json)) as unknown;
  } catch (cause) {
    throw new DiaryFormatError('Повреждённые данные дневника.', { cause });
  }
}

// --- Invitation link -------------------------------------------------------------------------

export async function diaryInvitationLink(
  invitation: DiaryInvitation,
  pageUrl: string,
): Promise<string> {
  const url = new URL(pageUrl);
  url.hash = `i=${await encodePayload(invitation)}`;
  return url.toString();
}

/** Reads `#i=...` from a diary page URL fragment; returns null when there is none. */
export async function readInvitationFragment(
  hash: string,
  now = Date.now(),
): Promise<DiaryInvitation | null> {
  const match = /^#?i=([jz][A-Za-z0-9_-]+)$/u.exec(hash);
  if (!match?.[1]) return null;
  return parseDiaryInvitation(await decodePayload(match[1]), now);
}

const PART_TEXT_PATTERN = /MMD1\.[A-Za-z0-9_-]{8}\.\d{1,2}\.\d{1,2}\.[A-Za-z0-9_-]+/gu;

const INVITATION_IN_TEXT = /(?:^|[#?&/])i=([jz][A-Za-z0-9_-]+)/u;
const BARE_INVITATION = /^[jz][A-Za-z0-9_-]{16,}$/u;

/**
 * Reads the doctor's invitation from text the patient pasted: the whole link (`…/diary/#i=…`),
 * only its part after `#`, or the bare code; text around it (a messenger's caption) is ignored.
 * Returns null when the text holds no invitation; results codes (`MMD1.…`) are refused
 * with a reason, because they belong in «Восстановить записи».
 */
export async function readInvitationText(
  text: string,
  now = Date.now(),
): Promise<DiaryInvitation | null> {
  if (/MMD1\.[A-Za-z0-9_-]{8}\./u.test(text)) {
    throw new DiaryFormatError(
      'Это не ссылка от врача, а сохранённые записи. Их можно вернуть в пункте «Восстановить записи» ниже.',
    );
  }
  const trimmed = text.trim();
  const payload =
    INVITATION_IN_TEXT.exec(text)?.[1] ?? (BARE_INVITATION.test(trimmed) ? trimmed : null);
  if (!payload) return null;
  return parseDiaryInvitation(await decodePayload(payload), now);
}

// --- Results as QR parts ---------------------------------------------------------------------

type WireValue = number | string | null | readonly (number | string)[];
/** Care marks, worksheet cells and dictated-text provenance. Voice recordings stay local. */
interface WireExtra {
  readonly c?: string;
  readonly a?: DiaryEntry['answers'];
  readonly w?: DiaryEntry['assignment'];
  readonly s?: DiaryEntry['sheet'];
  readonly p?: DiaryEntry['spoken'];
}
type WireEntry = readonly [string, number, readonly WireValue[], string?, WireExtra?];

function minutes(iso: string): number {
  return Math.round(Date.parse(iso) / 60_000);
}

function fromMinutes(value: unknown): string | unknown {
  return typeof value === 'number' && Number.isInteger(value)
    ? new Date(value * 60_000).toISOString()
    : value;
}

/** Values follow the invitation's field order; options and plan items travel as indices. */
function valueToWire(
  invitation: DiaryInvitation,
  field: DiaryField,
  value: DiaryValue | undefined,
): WireValue {
  if (value === undefined) return null;
  if (typeof value === 'number' || (typeof value === 'string' && field.type === 'text'))
    return value;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'string') return field.options?.indexOf(value) ?? -1;
  if (Array.isArray(value)) return value.map((option) => field.options?.indexOf(option) ?? -1);
  const plan = value as DiaryPlanValue;
  const index =
    plan.item === undefined
      ? -1
      : (invitation.plan ?? []).findIndex((item) => item.id === plan.item);
  const wire = [index, plan.other ?? '', plan.done === undefined ? -1 : plan.done ? 1 : 0];
  // Why it was missed (DIARY22) rides last; slot and dose hold their places as ''.
  if (plan.reason) return [...wire, plan.slot ?? '', plan.dose ?? '', plan.reason];
  if (plan.dose) return [...wire, plan.slot ?? '', plan.dose];
  return plan.slot ? [...wire, plan.slot] : wire;
}

function valueFromWire(invitation: DiaryInvitation, field: DiaryField, wire: unknown): unknown {
  if (wire === null || wire === undefined) return undefined;
  switch (field.type) {
    case 'number':
    case 'count':
    case 'text':
      return wire;
    case 'flag':
      return wire === 1 ? true : wire === 0 ? false : wire;
    case 'choice':
      return typeof wire === 'number' ? field.options?.[wire] : wire;
    case 'multi':
      return Array.isArray(wire)
        ? wire.map((index) => (typeof index === 'number' ? field.options?.[index] : index))
        : wire;
    case 'plan': {
      if (!Array.isArray(wire) || wire.length < 3 || wire.length > 6) return wire;
      const [index, other, done, slot, dose, reason] = wire as unknown[];
      const item =
        typeof index === 'number' && index >= 0 ? invitation.plan?.[index]?.id : undefined;
      return {
        ...(item ? { item } : {}),
        ...(typeof other === 'string' && other ? { other } : {}),
        ...(done === 1 ? { done: true } : done === 0 ? { done: false } : {}),
        ...(slot === undefined || slot === '' ? {} : { slot }),
        ...(dose === undefined || dose === '' ? {} : { dose }),
        ...(reason === undefined ? {} : { reason }),
      };
    }
  }
}

function entryToWire(invitation: DiaryInvitation, entry: DiaryEntry): WireEntry {
  const values = invitation.fields.map((field) =>
    valueToWire(invitation, field, entry.values[field.id]),
  );
  if (entry.check || entry.answers || entry.assignment || entry.sheet || entry.spoken) {
    const extra: WireExtra = {
      ...(entry.check ? { c: entry.check } : {}),
      ...(entry.answers ? { a: entry.answers } : {}),
      ...(entry.assignment ? { w: entry.assignment } : {}),
      ...(entry.sheet ? { s: entry.sheet } : {}),
      ...(entry.spoken ? { p: entry.spoken } : {}),
    };
    return [entry.id, minutes(entry.at), values, entry.note ?? '', extra];
  }
  return entry.note
    ? [entry.id, minutes(entry.at), values, entry.note]
    : [entry.id, minutes(entry.at), values];
}

function entryFromWire(invitation: DiaryInvitation, wire: unknown): unknown {
  if (!Array.isArray(wire) || wire.length < 3 || wire.length > 5 || !Array.isArray(wire[2])) {
    throw new DiaryFormatError('Повреждённая запись дневника.');
  }
  const [id, at, values, rawNote, extra] = wire as [unknown, unknown, unknown[], unknown, unknown];
  const note = rawNote === '' ? undefined : rawNote;
  const {
    c: check,
    a: answers,
    w: assignment,
    s: sheet,
    p: spoken,
  } = typeof extra === 'object' && extra !== null ? (extra as Record<string, unknown>) : {};
  if (values.length !== invitation.fields.length) {
    throw new DiaryFormatError('Повреждённая запись дневника.');
  }
  const decoded: Record<string, unknown> = {};
  invitation.fields.forEach((field, index) => {
    const value = valueFromWire(invitation, field, values[index]);
    if (value !== undefined) decoded[field.id] = value;
  });
  return {
    id,
    at: fromMinutes(at),
    values: decoded,
    ...(note === undefined ? {} : { note }),
    ...(check === undefined ? {} : { check }),
    ...(answers === undefined ? {} : { answers }),
    ...(assignment === undefined ? {} : { assignment }),
    ...(sheet === undefined ? {} : { sheet }),
    ...(spoken === undefined ? {} : { spoken }),
  };
}

const V1_GLUCOSE_CONTEXTS = ['fasting', 'before-meal', 'after-meal', 'bedtime', 'other'] as const;

/** Codes shown by a v1 patient page: fixed columns per diary kind. */
function legacyEntryFromWire(kind: unknown, wire: unknown): unknown {
  if (!Array.isArray(wire) || wire.length < 4 || wire.length > 6) {
    throw new DiaryFormatError('Повреждённая запись дневника.');
  }
  const [id, at, first, second, third, fourth] = wire as unknown[];
  if (kind === 'blood-pressure') {
    return {
      id,
      at: fromMinutes(at),
      systolic: first,
      diastolic: second,
      ...(third === 0 || third === undefined ? {} : { pulse: third }),
      ...(fourth === undefined ? {} : { note: fourth }),
    };
  }
  if (kind === 'glucose') {
    return {
      id,
      at: fromMinutes(at),
      mmol: typeof first === 'number' ? first / 10 : first,
      context: typeof second === 'number' ? V1_GLUCOSE_CONTEXTS[second] : second,
      ...(third === undefined ? {} : { note: third }),
    };
  }
  return {
    id,
    at: fromMinutes(at),
    medication: first,
    taken: second === 1 ? true : second === 0 ? false : second,
    ...(third === undefined ? {} : { note: third }),
  };
}

async function checksum(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return toBase64Url(new Uint8Array(digest).slice(0, 6));
}

/** Splits results into QR texts `MMD1.<sum>.<index>.<count>.<chunk>`, 1-based index. */
export async function encodeDiaryResults(results: DiaryResults): Promise<readonly string[]> {
  const wireEntries = results.entries.map((entry) => entryToWire(results.invitation, entry));
  const tuple = results.passiveDaily?.length
    ? [DIARY_FORMAT_VERSION, results.invitation, wireEntries, results.passiveDaily]
    : [DIARY_FORMAT_VERSION, results.invitation, wireEntries];
  const payload = await encodePayload(tuple);
  if (payload.length > MAX_PAYLOAD) {
    throw new DiaryFormatError('В дневнике слишком много записей для передачи кодами.');
  }
  const sum = await checksum(payload);
  const count = Math.max(1, Math.ceil(payload.length / DIARY_QR_CHUNK));
  return Array.from(
    { length: count },
    (_, index) =>
      `${RESULT_PREFIX}.${sum}.${index + 1}.${count}.${payload.slice(index * DIARY_QR_CHUNK, (index + 1) * DIARY_QR_CHUNK)}`,
  );
}

export interface DiaryPart {
  readonly sum: string;
  readonly index: number;
  readonly count: number;
  readonly chunk: string;
}

export function parseDiaryPart(text: string): DiaryPart | null {
  const match = /^MMD1\.([A-Za-z0-9_-]{8})\.(\d{1,2})\.(\d{1,2})\.([A-Za-z0-9_-]+)$/u.exec(
    text.trim(),
  );
  if (!match) return null;
  const index = Number(match[2]);
  const count = Number(match[3]);
  const chunk = match[4] ?? '';
  if (
    count < 1 ||
    count > MAX_PARTS ||
    index < 1 ||
    index > count ||
    chunk.length === 0 ||
    chunk.length > DIARY_QR_CHUNK
  ) {
    return null;
  }
  return { sum: match[1] ?? '', index, count, chunk };
}

/** Collects scanned parts in any order; ignores duplicates and parts of another transfer. */
export class DiaryPartCollector {
  private sum: string | null = null;
  private count = 0;
  private readonly chunks = new Map<number, string>();

  /** Returns false when the text is not a diary code or belongs to another transfer. */
  add(text: string): boolean {
    const part = parseDiaryPart(text);
    if (!part) return false;
    if (this.sum === null) {
      this.sum = part.sum;
      this.count = part.count;
    }
    if (part.sum !== this.sum || part.count !== this.count) return false;
    this.chunks.set(part.index, part.chunk);
    return true;
  }

  get received(): number {
    return this.chunks.size;
  }

  get total(): number {
    return this.count;
  }

  get complete(): boolean {
    return this.count > 0 && this.chunks.size === this.count;
  }

  reset(): void {
    this.sum = null;
    this.count = 0;
    this.chunks.clear();
  }

  async results(now = Date.now()): Promise<DiaryResults> {
    if (!this.complete || this.sum === null) {
      throw new DiaryFormatError('Отсканированы не все коды дневника.');
    }
    const payload = Array.from({ length: this.count }, (_, index) =>
      this.chunks.get(index + 1),
    ).join('');
    if ((await checksum(payload)) !== this.sum) {
      throw new DiaryFormatError('Контрольная сумма не совпала: отсканируйте коды заново.');
    }
    return decodeDiaryResultsPayload(payload, now);
  }
}

export async function decodeDiaryResultsPayload(
  payload: string,
  now = Date.now(),
): Promise<DiaryResults> {
  const value = await decodePayload(payload);
  if (!Array.isArray(value) || value.length < 3 || value.length > 4 || !Array.isArray(value[2])) {
    throw new DiaryFormatError('Повреждённые данные дневника.');
  }
  const wires = value[2] as unknown[];
  if (value[0] === 1) {
    const legacyKind = (value[1] as { kind?: unknown } | null)?.kind;
    return parseDiaryResults(
      {
        v: 1,
        invitation: value[1],
        entries: wires.map((wire) => legacyEntryFromWire(legacyKind, wire)),
      },
      now,
    );
  }
  const invitation = parseDiaryInvitation(value[1], now);
  return parseDiaryResults(
    {
      v: value[0],
      invitation,
      entries: wires.map((wire) => entryFromWire(invitation, wire)),
      ...(value[3] === undefined ? {} : { passiveDaily: value[3] }),
    },
    now,
  );
}

// --- Results as one text (file, message, clipboard) ----------------------------------------------

/** The QR texts one per line: what a saved file or a pasted message carries. */
export async function encodeDiaryResultsText(results: DiaryResults): Promise<string> {
  return (await encodeDiaryResults(results)).join('\n');
}

/**
 * Reads results from text that holds the QR parts, in any order and surrounded by anything
 * (a messenger adds captions and wraps lines). Parts of another transfer are ignored.
 */
export async function decodeDiaryResultsText(
  text: string,
  now = Date.now(),
): Promise<DiaryResults> {
  const collector = new DiaryPartCollector();
  let found = 0;
  for (const match of text.matchAll(PART_TEXT_PATTERN)) {
    found += 1;
    collector.add(match[0]);
  }
  if (found === 0) throw new DiaryFormatError('В этом тексте нет данных дневника MiniMed.');
  if (!collector.complete) {
    throw new DiaryFormatError(
      `Данные неполные: найдено частей ${collector.received} из ${collector.total}. Скопируйте текст целиком.`,
    );
  }
  return collector.results(now);
}
