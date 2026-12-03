import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/state/patient-vault', () => ({
  addPatientBlob: vi.fn(),
  createPatientVault: vi.fn(),
  deletePatientBlob: vi.fn(),
  encryptPatientVault: vi.fn(),
  isEncryptedPatientVaultMode: (mode: string | undefined) =>
    mode === 'native-keychain' || mode === 'browser-device-key',
  isPatientVaultUnlocked: vi.fn(),
  PatientVaultLockedError: class PatientVaultLockedError extends Error {},
  patientVaultStorageMode: vi.fn(),
  readPatientBlob: vi.fn(),
  unlockPatientVault: vi.fn(),
}));
vi.mock('@/state/patient-vault-native', () => ({
  isNativePatientVaultAuthAvailable: vi.fn(),
  isNativePatientVaultKeychainAvailable: vi.fn(),
  isPatientVaultNativePlatform: vi.fn(),
}));

import {
  addPatientBlob,
  createPatientVault,
  isPatientVaultUnlocked,
  patientVaultStorageMode,
  unlockPatientVault,
} from '@/state/patient-vault';
import {
  isNativePatientVaultAuthAvailable,
  isNativePatientVaultKeychainAvailable,
  isPatientVaultNativePlatform,
} from '@/state/patient-vault-native';
import {
  createTranscriptSaver,
  type DraftSaveResult,
  decodeTranscript,
  encodeTranscript,
  readConversationTranscript,
  saveDraftTranscript,
  TRANSCRIPT_SAVE_DELAY_MS,
  type TranscriptSaveState,
  transcriptBlobId,
  transcriptEventText,
  vaultOffer,
} from './conversation-transcript';

/** Untimed segments from plain lines: the saver and the note text do not look at times. */
const seg = (...lines: string[]) => lines.map((text) => ({ text }));

describe('transcript encoding', () => {
  it('round-trips timed segments and names the recording', () => {
    const segments = [
      { startMs: 0, endMs: 2_100, text: 'Добрый день' },
      { startMs: 2_400, endMs: 5_000, text: 'Что беспокоит?' },
    ];
    const bytes = encodeTranscript('conv-1', segments);
    expect(decodeTranscript(bytes)).toEqual(segments);
    expect(transcriptBlobId('conv-1')).toBe('conversation-transcript-conv-1');
  });

  it('still reads text saved before REC1 as untimed segments', () => {
    const raw = new TextEncoder().encode(
      JSON.stringify({
        kind: 'minimed-conversation-transcript',
        version: 1,
        recordingId: 'conv-1',
        lines: ['раз', 'два'],
      }),
    );
    expect(decodeTranscript(raw)).toEqual(seg('раз', 'два'));
  });

  it('rejects anything but the stored shape', () => {
    const raw = (value: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(value));
    expect(() => decodeTranscript(new TextEncoder().encode('{'))).toThrow();
    expect(() => decodeTranscript(raw({ kind: 'other', version: 1, lines: [] }))).toThrow();
    expect(() =>
      decodeTranscript(raw({ kind: 'minimed-conversation-transcript', version: 2, lines: [] })),
    ).toThrow();
    expect(() =>
      decodeTranscript(
        raw({ kind: 'minimed-conversation-transcript', version: 2, segments: [{ text: 1 }] }),
      ),
    ).toThrow();
    expect(() =>
      decodeTranscript(
        raw({
          kind: 'minimed-conversation-transcript',
          version: 2,
          segments: [{ text: 'a', startMs: -5 }],
        }),
      ),
    ).toThrow();
    expect(() =>
      decodeTranscript(raw({ kind: 'minimed-conversation-transcript', version: 1, lines: [1] })),
    ).toThrow();
  });

  it('keeps the spoken lines, and no notice, in a patient note', () => {
    expect(transcriptEventText(seg('раз', 'два'))).toBe('раз\nдва');
  });
});

describe('createTranscriptSaver', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  type Save = (segments: readonly { readonly text: string }[]) => Promise<DraftSaveResult>;
  const setup = (save = vi.fn<Save>(async () => 'saved')) => {
    const states: TranscriptSaveState[] = [];
    const saver = createTranscriptSaver({ save, onState: (state) => states.push(state) });
    return { save, states, saver };
  };

  it('writes once after a quiet moment, whatever the number of updates', async () => {
    const { save, states, saver } = setup();
    saver.update(seg('a'));
    await vi.advanceTimersByTimeAsync(TRANSCRIPT_SAVE_DELAY_MS - 100);
    saver.update(seg('a', 'b'));
    await vi.advanceTimersByTimeAsync(TRANSCRIPT_SAVE_DELAY_MS - 100);
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith(seg('a', 'b'));
    expect(states).toEqual(['pending', 'pending', 'saved']);
  });

  it('still writes when text keeps arriving faster than the quiet moment', async () => {
    const { save, saver } = setup();
    for (let index = 0; index < 20; index += 1) {
      saver.update(seg(...Array.from({ length: index + 1 }, (_, line) => `line ${line}`)));
      await vi.advanceTimersByTimeAsync(TRANSCRIPT_SAVE_DELAY_MS - 100);
    }
    // 20 updates over ~28 s never reach a quiet moment, yet the wait cap forces writes.
    expect(save.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('flushes pending text at once and writes nothing twice', async () => {
    const { save, saver } = setup();
    saver.update(seg('a'));
    await saver.flush();
    await saver.flush();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('reports an unavailable vault as unsaved and keeps trying on new text', async () => {
    const { save, states, saver } = setup(vi.fn<Save>(async () => 'unavailable'));
    saver.update(seg('a'));
    await saver.flush();
    expect(states.at(-1)).toBe('unsaved');
    saver.update(seg('a', 'b'));
    await saver.flush();
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('retry() writes the text that was reported as not saved, once the vault exists', async () => {
    let available = false;
    const { save, states, saver } = setup(
      vi.fn<Save>(async () => (available ? 'saved' : 'unavailable')),
    );
    saver.update(seg('a'));
    await saver.flush();
    expect(states.at(-1)).toBe('unsaved');
    // flush() has nothing left to write: the text was handed over once.
    await saver.flush();
    expect(save).toHaveBeenCalledTimes(1);

    available = true;
    await saver.retry();
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith(seg('a'));
    expect(states.at(-1)).toBe('saved');
  });

  it('retry() with no text yet writes nothing', async () => {
    const { save, saver } = setup();
    await saver.retry();
    expect(save).not.toHaveBeenCalled();
  });

  it('shows a failed write and retries it later without losing the text', async () => {
    let attempts = 0;
    const { save, states, saver } = setup(
      vi.fn<Save>(async () => {
        attempts += 1;
        if (attempts === 1) throw new Error('storage');
        return 'saved';
      }),
    );
    saver.update(seg('a'));
    await saver.flush();
    expect(states.at(-1)).toBe('failed');
    await vi.advanceTimersByTimeAsync(15_000);
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith(seg('a'));
    expect(states.at(-1)).toBe('saved');
  });

  it('never runs two writes at once and ends on the newest text', async () => {
    let running = 0;
    let overlapped = false;
    const written: (readonly { readonly text: string }[])[] = [];
    const { saver } = setup(
      vi.fn<Save>(async (lines) => {
        running += 1;
        overlapped ||= running > 1;
        await new Promise((resolve) => setTimeout(resolve, 500));
        written.push(lines);
        running -= 1;
        return 'saved';
      }),
    );
    saver.update(seg('a'));
    await vi.advanceTimersByTimeAsync(TRANSCRIPT_SAVE_DELAY_MS);
    saver.update(seg('a', 'b'));
    const done = saver.flush();
    await vi.advanceTimersByTimeAsync(2_000);
    await done;
    expect(overlapped).toBe(false);
    expect(written.at(-1)).toEqual(seg('a', 'b'));
  });

  it('cancel() drops pending work', async () => {
    const { save, saver } = setup();
    saver.update(seg('a'));
    saver.cancel();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(save).not.toHaveBeenCalled();
  });
});

describe('deferred vault authorization', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(isPatientVaultNativePlatform).mockReturnValue(true);
    vi.mocked(isNativePatientVaultKeychainAvailable).mockResolvedValue(true);
    vi.mocked(isNativePatientVaultAuthAvailable).mockResolvedValue(true);
  });

  it('never prompts to unlock or create an auth-bound native vault when saving or reading while locked', async () => {
    vi.mocked(isPatientVaultUnlocked).mockReturnValue(false);
    vi.mocked(patientVaultStorageMode).mockResolvedValue('native-keychain');

    expect(await saveDraftTranscript('conv-1', seg('Привет'))).toBe('unavailable');
    expect(await readConversationTranscript('conv-1')).toEqual({ status: 'locked' });
    expect(unlockPatientVault).not.toHaveBeenCalled();
    expect(createPatientVault).not.toHaveBeenCalled();
    expect(addPatientBlob).not.toHaveBeenCalled();

    // First run on an auth-capable phone: never auto-creates (would trigger biometric/PIN prompt).
    vi.mocked(patientVaultStorageMode).mockResolvedValue(undefined);
    expect(await saveDraftTranscript('conv-1', seg('Привет'))).toBe('unavailable');
    expect(createPatientVault).not.toHaveBeenCalled();
  });

  it('offers unlock when an encrypted vault is locked, and saves once already unlocked', async () => {
    vi.mocked(patientVaultStorageMode).mockResolvedValue('native-keychain');
    vi.mocked(isPatientVaultUnlocked).mockReturnValue(false);
    expect(await vaultOffer()).toBe('unlock');

    vi.mocked(isPatientVaultUnlocked).mockReturnValue(true);
    expect(await vaultOffer()).toBeUndefined();
    expect(await saveDraftTranscript('conv-1', seg('Привет'))).toBe('saved');
    expect(addPatientBlob).toHaveBeenCalledTimes(1);
    expect(unlockPatientVault).not.toHaveBeenCalled();
  });
});
