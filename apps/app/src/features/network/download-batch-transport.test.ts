import { afterEach, expect, it, vi } from 'vitest';

import { resetDownloadQueueForTests } from '@/features/downloads/download-service';
import { downloadWithRetry } from '@/features/network/download-retry';
import { downloadNativeBytes, hasRetainedNativeDownload } from '@/features/network/native-download';

vi.mock('@/features/network/native-download', () => ({
  shouldUseNativeDownload: () => true,
  hasRetainedNativeDownload: vi.fn(),
  downloadNativeBytes: vi.fn(),
  withNativeDownloadedFile: vi.fn(),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  resetDownloadQueueForTests();
});

function downloadMember(index: number) {
  return downloadWithRetry({
    url: `https://example.com/section/${index}`,
    cacheKey: `section-${index}`,
    expectedBytes: 1,
    appManaged: true,
    retryDelaysMs: [],
  });
}

it('downloads ten new batch members without creating any Android download tasks', async () => {
  const fetch = vi.fn(async () => new Response(new Uint8Array([42])));
  vi.stubGlobal('fetch', fetch);
  vi.stubGlobal('indexedDB', undefined);
  vi.mocked(hasRetainedNativeDownload).mockResolvedValue(false);
  const files = await Promise.all(Array.from({ length: 10 }, (_, index) => downloadMember(index)));
  expect(files.map((file) => file[0])).toEqual(Array(10).fill(42));
  expect(fetch).toHaveBeenCalledTimes(10);
  expect(downloadNativeBytes).not.toHaveBeenCalled();
});

it('consumes an existing Android transfer after an upgrade', async () => {
  vi.mocked(hasRetainedNativeDownload).mockResolvedValue(true);
  vi.mocked(downloadNativeBytes).mockResolvedValue(new Uint8Array([24]));
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  expect(await downloadMember(1)).toEqual(new Uint8Array([24]));
  expect(downloadNativeBytes).toHaveBeenCalledOnce();
  expect(fetch).not.toHaveBeenCalled();
});
