import { buildPreparedNameIndex } from '@localmed/core/prepared-name-index';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadPreparedDiscoveryNames } from '@/composition/prepared-name-index-loader';

const checksum = 'sha256:edition';
const asset = buildPreparedNameIndex(
  checksum,
  [
    {
      id: 'ref.pneumonia',
      title: 'Пневмония',
      shortTitle: null,
      sourceType: 'medical_reference',
      metadata: {},
    },
  ],
  [],
);

const compressedResponse = () =>
  new Response(
    new Blob([JSON.stringify(asset)]).stream().pipeThrough(new CompressionStream('gzip')),
  );

afterEach(() => vi.unstubAllGlobals());

describe('prepared discovery asset', () => {
  it('reads the gzipped offline asset without rebuilding the vocabulary', async () => {
    const fetcher = vi.fn(async () => compressedResponse());
    vi.stubGlobal('fetch', fetcher);
    const loaded = await loadPreparedDiscoveryNames('http://localhost/', checksum);
    expect(loaded?.quickNameIds('пневмония')).toEqual(new Set(['ref.pneumonia']));
    expect(fetcher.mock.calls).toHaveLength(1);
  });

  it('reads the plain JSON emitted by Android aapt from a gzip asset', async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify(asset)));
    vi.stubGlobal('fetch', fetcher);
    const loaded = await loadPreparedDiscoveryNames('http://localhost/', checksum, true);
    expect(loaded?.quickNameIds('пневмония')).toEqual(new Set(['ref.pneumonia']));
    expect(fetcher.mock.calls).toHaveLength(1);
  });

  it('falls back when the asset belongs to another core edition', async () => {
    vi.stubGlobal('fetch', async () => compressedResponse());
    expect(await loadPreparedDiscoveryNames('http://localhost/', 'sha256:other')).toBeUndefined();
  });

  it('falls back on a missing asset', async () => {
    vi.stubGlobal('fetch', async () => new Response(null, { status: 404 }));
    expect(await loadPreparedDiscoveryNames('http://localhost/', checksum)).toBeUndefined();
  });
});
