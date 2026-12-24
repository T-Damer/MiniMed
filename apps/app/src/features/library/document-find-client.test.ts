import { describe, expect, it, vi } from 'vitest';

import { DocumentFindClient } from '@/features/library/document-find-client';
import type { DocumentFindWorkerRequest } from '@/features/library/document-find-protocol';

describe('DocumentFindClient', () => {
  it('starts on demand, keeps pending work alive and resends the document after eviction', async () => {
    const units = [{ id: 'a', text: 'Первый раздел' }];
    const messages: DocumentFindWorkerRequest[] = [];
    const terminate = vi.fn();
    const workers: TestWorker[] = [];
    class TestWorker {
      onmessage?: (event: MessageEvent) => void;
      terminate = terminate;
      constructor() {
        workers.push(this);
      }
      postMessage(message: DocumentFindWorkerRequest) {
        messages.push(message);
      }
      reply(index: number) {
        this.onmessage?.(
          new MessageEvent('message', {
            data: { id: messages[index]?.id, error: 'fallback' },
          }),
        );
      }
    }
    vi.useFakeTimers();
    vi.stubGlobal('Worker', TestWorker);
    const client = new DocumentFindClient();
    try {
      client.setUnits(units);
      expect(workers).toHaveLength(0);
      const stale = client.find('Первый', 'exact');
      const current = client.find('раздел', 'exact');
      workers[0]?.reply(1);
      await expect(stale).resolves.toEqual([]);
      vi.advanceTimersByTime(31_000);
      expect(terminate).not.toHaveBeenCalled();
      workers[0]?.reply(2);
      await expect(current).resolves.toHaveLength(1);
      vi.advanceTimersByTime(30_000);
      expect(terminate).toHaveBeenCalledOnce();
      const again = client.find('Первый', 'exact');
      expect(workers).toHaveLength(2);
      expect(messages[3]).toMatchObject({ type: 'set-units', units });
      workers[1]?.reply(4);
      await expect(again).resolves.toHaveLength(1);
    } finally {
      client.dispose();
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it('returns no matches for an empty query without searching', async () => {
    const client = new DocumentFindClient({ allowWorker: false });
    client.setUnits([{ id: 'chunk-1', text: 'Пневмония у детей требует наблюдения.' }]);
    await expect(client.find('', 'exact')).resolves.toEqual([]);
    client.dispose();
  });
});
