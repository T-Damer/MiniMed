import { describe, expect, it } from 'vitest';
import { type PerfSession, selectPerfSessionsToDelete } from './perf-log-collector';

type SessionStub = Pick<PerfSession, 'id' | 'startedAt' | 'version' | 'entries'>;

function session(id: string, startedAt: string, version: string, entryCount: number): SessionStub {
  return {
    id,
    startedAt,
    version,
    entries: Array.from({ length: entryCount }, (_, index) => ({
      t: index,
      k: 'mark' as const,
      n: 'test.mark',
    })),
  };
}

describe('selectPerfSessionsToDelete', () => {
  it('prunes sessions from older versions while keeping current-version sessions', () => {
    const stored = [
      session('old-1', '2026-12-01T10:00:00.000Z', '0.6.159', 100),
      session('old-2', '2026-12-02T10:00:00.000Z', '0.6.160', 100),
      session('cur-1', '2026-12-06T08:00:00.000Z', '0.6.161', 200),
      session('cur-2', '2026-12-06T09:00:00.000Z', '0.6.161', 300),
    ];
    expect(selectPerfSessionsToDelete(stored, '0.6.161', 10, 5_000)).toEqual(['old-1', 'old-2']);
  });

  it('caps retained current-version sessions by count and total entries, newest first', () => {
    const stored = [
      session('s1', '2026-12-06T06:00:00.000Z', '0.6.161', 300),
      session('s2', '2026-12-06T07:00:00.000Z', '0.6.161', 300),
      session('s3', '2026-12-06T08:00:00.000Z', '0.6.161', 300),
      session('s4', '2026-12-06T09:00:00.000Z', '0.6.161', 300),
    ];
    expect(selectPerfSessionsToDelete(stored, '0.6.161', 2, 10_000)).toEqual(['s2', 's1']);
    expect(selectPerfSessionsToDelete(stored, '0.6.161', 10, 650)).toEqual(['s2', 's1']);
  });
});
