import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  ReferenceImageResolver,
  type ResolvedReferenceImage,
} from '@/features/library/reference-image-assets';

import {
  decodeReferenceImageManifest,
  type ReferenceManifestResponse,
} from '@/features/library/reference-image-manifest';

async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', Uint8Array.from(bytes));
  return `sha256:${[...new Uint8Array(digest)]
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('')}`;
}

async function imageFixture(): Promise<{
  manifest: Uint8Array;
  image: Uint8Array;
  path: string;
  source: string;
  documentId: string;
}> {
  const image = new TextEncoder().encode('reference-image');
  const imageHash = (await sha256(image)).slice('sha256:'.length);
  const source = 'https://www.krasotaimedicina.ru/upload/iblock/a/a.jpg';
  const documentId = 'krasotaimedicina.disease.0123456789abcdef';
  const manifest = new TextEncoder().encode(
    JSON.stringify({
      schemaVersion: 1,
      sourceUrl: 'https://www.krasotaimedicina.ru',
      images: {
        [documentId]: [
          {
            alt: 'Иллюстрация',
            contentType: 'image/jpeg',
            path: `assets/${imageHash}.jpg`,
            sha256: await sha256(image),
            size: image.byteLength,
            sourceUrl: source,
          },
        ],
      },
    }),
  );
  return { manifest, image, path: `assets/${imageHash}.jpg`, source, documentId };
}

function fixtureResponse(bytes: Uint8Array, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    arrayBuffer: async () => bytes.slice().buffer,
  } as Response;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('ReferenceImageResolver', () => {
  it('transfers verified manifest bytes to the parser worker and shares the result', async () => {
    const fixture = await imageFixture();
    vi.stubGlobal('window', {
      location: { origin: 'http://localhost' },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    const terminate = vi.fn();
    const transfer = vi.fn();
    class ManifestWorker {
      onmessage?: (event: { data: ReferenceManifestResponse }) => void;
      terminate = terminate;
      postMessage(bytes: ArrayBuffer, list: readonly ArrayBuffer[]): void {
        transfer(bytes, list);
        expect(list).toEqual([bytes]);
        queueMicrotask(() => {
          this.onmessage?.({ data: { images: [...decodeReferenceImageManifest(bytes).images] } });
          this.onmessage?.({ data: { done: true } });
        });
      }
    }
    vi.stubGlobal('Worker', ManifestWorker);
    const fetchValue = vi.fn(async (input: RequestInfo | URL) =>
      fixtureResponse(
        String(input).includes('/manifest.json?sha256=') ? fixture.manifest : fixture.image,
      ),
    );
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:worker');
    const resolver = new ReferenceImageResolver({
      fetch: fetchValue,
      baseUrl: 'http://localhost/content/reference-images/',
      manifestSha256: await sha256(fixture.manifest),
    });
    const images = await Promise.all([
      resolver.resolveFirst(fixture.documentId),
      resolver.resolve(fixture.documentId, fixture.source),
    ]);
    expect(images).toEqual([
      expect.objectContaining({ url: 'blob:worker' }),
      expect.objectContaining({ url: 'blob:worker' }),
    ]);
    expect(transfer).toHaveBeenCalledTimes(1);
    expect(terminate).toHaveBeenCalledTimes(1);
    resolver.dispose();
  });

  it('rejects corrupted image bytes and retries after a failed read', async () => {
    const fixture = await imageFixture();
    vi.stubGlobal('window', {
      location: { origin: 'http://localhost' },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    let corrupt = true;
    const fetchValue = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/manifest.json?sha256=')) {
        return fixtureResponse(fixture.manifest);
      }
      return fixtureResponse(corrupt ? new Uint8Array([0]) : fixture.image);
    });
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:verified');
    const resolver = new ReferenceImageResolver({
      fetch: fetchValue,
      baseUrl: 'http://localhost/content/reference-images/',
      manifestSha256: await sha256(fixture.manifest),
    });
    await expect(resolver.resolveFirst(fixture.documentId)).rejects.toThrow('контрольной суммы');
    expect(createObjectURL).not.toHaveBeenCalled();
    corrupt = false;
    await expect(resolver.resolveFirst(fixture.documentId)).resolves.toMatchObject({
      url: 'blob:verified',
    });
    resolver.dispose();
  });

  it('resolves only a manifest member for its stable document and verifies bytes', async () => {
    const fixture = await imageFixture();
    vi.stubGlobal('window', {
      location: { origin: 'http://localhost' },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    const fetchValue = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/manifest.json?sha256=')) return fixtureResponse(fixture.manifest);
      if (url.endsWith(`/${fixture.path}`)) return fixtureResponse(fixture.image);
      return fixtureResponse(new Uint8Array(), 404);
    });
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:reference-1');
    const resolver = new ReferenceImageResolver({
      fetch: fetchValue,
      baseUrl: 'http://localhost/content/reference-images/',
      manifestSha256: await sha256(fixture.manifest),
    });
    const image = await resolver.resolve(fixture.documentId, fixture.source);

    expect(image).toEqual<ResolvedReferenceImage>({
      alt: 'Иллюстрация',
      contentType: 'image/jpeg',
      sourceUrl: fixture.source,
      url: 'blob:reference-1',
    });
    await expect(resolver.resolveFirst(fixture.documentId)).resolves.toBe(image);
    await expect(
      resolver.resolve('krasotaimedicina.disease.ffffffffffffffff', fixture.source),
    ).resolves.toBeNull();
    await expect(
      resolver.resolve(fixture.documentId, 'https://example.test/a.jpg'),
    ).resolves.toBeNull();
    expect(fetchValue).toHaveBeenCalledTimes(2);
    resolver.dispose();
  });

  it('resumes verified files after cancellation, opens them offline, and deletes the download', async () => {
    const fixture = await imageFixture();
    vi.stubGlobal('window', {
      location: { origin: 'http://localhost' },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    const entries = new Map<string, Response>();
    const cache = {
      match: async (key: string) => entries.get(key)?.clone(),
      put: async (key: string, response: Response) => {
        entries.set(key, response.clone());
      },
      delete: async (key: string) => entries.delete(key),
      keys: async () => [...entries.keys()].map((key) => new Request(key)),
    };
    vi.stubGlobal('caches', {
      open: async () => cache,
      delete: async () => {
        entries.clear();
        return true;
      },
    });
    let imageFetches = 0;
    const resolver = new ReferenceImageResolver({
      baseUrl: 'http://localhost/content/reference-images/',
      manifestSha256: await sha256(fixture.manifest),
      fetch: async (input) => {
        if (String(input).includes('/manifest.json?sha256='))
          return fixtureResponse(fixture.manifest);
        if (++imageFetches > 1) throw new Error('offline');
        return fixtureResponse(fixture.image);
      },
    });
    const cancelled = new AbortController();
    await expect(
      resolver.downloadAll(cancelled.signal, (loaded) => {
        if (loaded > 0) cancelled.abort();
      }),
    ).rejects.toThrow();
    expect(await resolver.downloadStatus()).toMatchObject({ complete: false, files: 1 });
    await resolver.downloadAll(new AbortController().signal, () => undefined);
    const readResponse = vi.spyOn(Response.prototype, 'arrayBuffer');
    const readBlob = vi.spyOn(Response.prototype, 'blob');
    expect(await resolver.downloadStatus(false)).toMatchObject({ complete: true });
    expect(readResponse).not.toHaveBeenCalled();
    expect(readBlob).not.toHaveBeenCalled();
    expect(await resolver.downloadStatus()).toMatchObject({
      complete: true,
      files: 1,
      totalBytes: fixture.image.byteLength,
    });
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:offline');
    await expect(resolver.resolveFirst(fixture.documentId)).resolves.toMatchObject({
      url: 'blob:offline',
    });
    expect(imageFetches).toBe(1);
    expect(readBlob).toHaveBeenCalledTimes(1);
    expect(readResponse).not.toHaveBeenCalled();
    // Size mismatch is rejected without materializing the cached blob's bytes.
    entries.set(`http://localhost/content/reference-images/${fixture.path}`, new Response('bad'));
    const readBlobBytes = vi.spyOn(Blob.prototype, 'arrayBuffer');
    expect(await resolver.cachedSamples(1)).toEqual([]);
    expect(readBlobBytes).not.toHaveBeenCalled();
    await resolver.removeDownloaded();
    expect(await resolver.downloadStatus()).toMatchObject({ complete: false, files: 0 });
    resolver.dispose();
  });

  it('clears cached blobs explicitly', async () => {
    const fixture = await imageFixture();
    const fetchValue = vi.fn(async (input: RequestInfo | URL) => {
      return String(input).includes('/manifest.json?sha256=')
        ? fixtureResponse(fixture.manifest)
        : fixtureResponse(fixture.image);
    });
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:reference-1');
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    vi.stubGlobal('window', {
      location: { origin: 'http://localhost' },
    });
    const resolver = new ReferenceImageResolver({
      fetch: fetchValue,
      baseUrl: 'http://localhost/content/reference-images/',
      manifestSha256: await sha256(fixture.manifest),
    });
    await resolver.resolve(fixture.documentId, fixture.source);
    resolver.clear();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:reference-1');
    resolver.dispose();
  });
});
