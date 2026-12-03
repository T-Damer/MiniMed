const SOURCE_ORIGIN = 'https://www.krasotaimedicina.ru';
const DOCUMENT_ID = /^krasotaimedicina\.disease\.[a-f0-9]{16}$/u;
/** True for the ids of the documents the reference-image set illustrates. */
export function isReferenceImageDocumentId(value: unknown): value is string {
  return typeof value === 'string' && DOCUMENT_ID.test(value);
}
const ASSET_PATH = /^assets\/[a-f0-9]{64}\.(?:jpg|jpeg|png|gif|webp|bmp)$/iu;
const CONTENT_TYPE = /^image\/(?:bmp|gif|jpeg|png|webp)$/u;

export interface ManifestImageRecord {
  readonly alt: string;
  readonly contentType: string;
  readonly path: string;
  readonly sha256: string;
  readonly size: number;
  readonly sourceUrl: string;
}

export interface ParsedImageManifest {
  readonly images: ReadonlyMap<string, readonly ManifestImageRecord[]>;
}

function recordValue(value: unknown): Readonly<Record<string, unknown>> | null {
  return typeof value === 'object' && value !== null
    ? (value as Readonly<Record<string, unknown>>)
    : null;
}

function stringValue(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

export function sourceUrl(value: string): string | null {
  try {
    const url = new URL(value);
    return url.origin === SOURCE_ORIGIN &&
      url.pathname.startsWith('/upload/') &&
      !url.search &&
      !url.hash
      ? url.href
      : null;
  } catch {
    return null;
  }
}

function manifestRecord(value: unknown): ManifestImageRecord | null {
  const record = recordValue(value);
  const alt = stringValue(record?.['alt']);
  const contentType = stringValue(record?.['contentType']);
  const path = stringValue(record?.['path']);
  const sha256 = stringValue(record?.['sha256']);
  const size = record?.['size'];
  const source = stringValue(record?.['sourceUrl']);
  const pathHash = path?.match(/^assets\/([a-f0-9]{64})\./iu)?.[1];
  if (
    !alt ||
    !contentType ||
    !CONTENT_TYPE.test(contentType) ||
    !path ||
    !ASSET_PATH.test(path) ||
    !sha256 ||
    !/^sha256:[a-f0-9]{64}$/u.test(sha256) ||
    sha256.slice('sha256:'.length) !== pathHash ||
    typeof size !== 'number' ||
    !Number.isSafeInteger(size) ||
    size < 1 ||
    !source ||
    sourceUrl(source) === null
  ) {
    return null;
  }
  return { alt, contentType, path, sha256, size, sourceUrl: source };
}

function parseManifest(value: unknown): ParsedImageManifest | null {
  const manifest = recordValue(value);
  if (manifest?.['schemaVersion'] !== 1 || manifest?.['sourceUrl'] !== SOURCE_ORIGIN) return null;
  const images = recordValue(manifest?.['images']);
  if (!images) return null;
  const result = new Map<string, readonly ManifestImageRecord[]>();
  for (const [documentId, valueForDocument] of Object.entries(images)) {
    if (!DOCUMENT_ID.test(documentId) || !Array.isArray(valueForDocument)) continue;
    const records = valueForDocument.flatMap((value) => {
      const record = manifestRecord(value);
      return record ? [record] : [];
    });
    if (records.length > 0) result.set(documentId, records);
  }
  return { images: result };
}

export function decodeReferenceImageManifest(bytes: ArrayBuffer): ParsedImageManifest {
  let manifest: unknown;
  try {
    manifest = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Error('Манифест иллюстраций повреждён.');
  }
  const parsed = parseManifest(manifest);
  if (!parsed) throw new Error('Манифест иллюстраций имеет неподдерживаемый формат.');
  return parsed;
}

export type ReferenceManifestResponse =
  | { readonly images: readonly (readonly [string, readonly ManifestImageRecord[]])[] }
  | { readonly done: true }
  | { readonly error: string };
