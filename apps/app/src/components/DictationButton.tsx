import { createSignal, type JSX, onCleanup, Show } from 'solid-js';

import { AppGlyph } from '@/components/AppGlyph';
import { activateSelectedAsrModel, isAsrReady, transcribeBlob } from '@/features/asr/asr-models';
import { createVoiceCapture } from '@/features/notes/voice-capture';

import '@/components/dictation-button.css';

interface BrowserSpeechRecognitionAlternative {
  readonly transcript: string;
}

interface BrowserSpeechRecognitionResult {
  readonly isFinal: boolean;
  readonly length: number;
  readonly [index: number]: BrowserSpeechRecognitionAlternative | undefined;
}

interface BrowserSpeechRecognitionEvent extends Event {
  readonly resultIndex: number;
  readonly results: {
    readonly length: number;
    readonly [index: number]: BrowserSpeechRecognitionResult | undefined;
  };
}

interface BrowserSpeechRecognitionErrorEvent extends Event {
  readonly error?: string;
}

interface BrowserSpeechRecognition extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((event: BrowserSpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type BrowserSpeechRecognitionCtor = new () => BrowserSpeechRecognition;

function browserSpeechRecognitionCtor(): BrowserSpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const host = window as unknown as {
    readonly SpeechRecognition?: BrowserSpeechRecognitionCtor;
    readonly webkitSpeechRecognition?: BrowserSpeechRecognitionCtor;
  };
  return host.SpeechRecognition ?? host.webkitSpeechRecognition ?? null;
}

/**
 * Reusable voice dictation button for notes (offline-first):
 * 1) Uses local on-device ASR (`transcribeBlob`) when installed/ready.
 * 2) Otherwise falls back to the platform Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`)
 *    when available (iOS Safari/PWA, Chrome, Edge, macOS Safari).
 * 3) Reports a plain Russian error when neither engine is available.
 */
export function DictationButton(props: {
  readonly onText: (spoken: string) => void;
  readonly onError?: ((message: string) => void) | undefined;
  readonly disabled?: boolean | undefined;
  readonly compact?: boolean | undefined;
  readonly class?: string | undefined;
  readonly label?: string | undefined;
}): JSX.Element {
  const [speechListening, setSpeechListening] = createSignal(false);
  const [transcribing, setTranscribing] = createSignal(false);
  let recognition: BrowserSpeechRecognition | undefined;

  const stopSpeech = (): void => {
    const active = recognition;
    recognition = undefined;
    setSpeechListening(false);
    if (!active) return;
    active.onresult = null;
    active.onerror = null;
    active.onend = null;
    try {
      active.stop();
    } catch {
      // Recognition may already have stopped.
    }
  };

  const capture = createVoiceCapture({
    maxSeconds: 180,
    onComplete: (file) => {
      setTranscribing(true);
      void transcribeBlob(file, { singleSpeaker: true })
        .then((output) => {
          const text = output.text.trim();
          if (!text) {
            props.onError?.('Речь не распознана. Попробуйте говорить ближе к микрофону.');
            return;
          }
          props.onText(text);
        })
        .catch((cause: unknown) => {
          props.onError?.(
            cause instanceof Error ? cause.message : 'Не удалось распознать голосовую заметку.',
          );
        })
        .finally(() => {
          setTranscribing(false);
        });
    },
    onError: (message) => {
      props.onError?.(message);
    },
  });

  onCleanup(() => {
    stopSpeech();
  });

  const isRecording = (): boolean => speechListening() || capture.recording();

  const durationText = (): string => {
    const total = capture.seconds();
    const min = Math.floor(total / 60);
    const sec = total % 60;
    return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  };

  const startBrowserSpeech = (Ctor: BrowserSpeechRecognitionCtor): void => {
    const engine = new Ctor();
    engine.lang = 'ru-RU';
    engine.continuous = true;
    engine.interimResults = false;
    engine.onresult = (event) => {
      const parts: string[] = [];
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index];
        if (!result?.isFinal) continue;
        const transcript = result[0]?.transcript?.trim();
        if (transcript) parts.push(transcript);
      }
      if (parts.length > 0) props.onText(parts.join(' '));
    };
    engine.onerror = (event) => {
      const code = event.error;
      stopSpeech();
      if (code === 'aborted' || code === 'no-speech') return;
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        props.onError?.('Нет доступа к микрофону. Разрешите микрофон в настройках браузера.');
        return;
      }
      props.onError?.('Не удалось распознать речь. Проверьте микрофон или скачайте офлайн-модель.');
    };
    engine.onend = () => {
      if (recognition === engine) {
        recognition = undefined;
        setSpeechListening(false);
      }
    };
    recognition = engine;
    setSpeechListening(true);
    try {
      engine.start();
    } catch {
      stopSpeech();
      props.onError?.('Не удалось запустить диктовку в этом браузере.');
    }
  };

  const toggle = async (): Promise<void> => {
    if (transcribing()) return;
    if (speechListening()) {
      stopSpeech();
      return;
    }
    if (capture.recording()) {
      capture.stop();
      return;
    }
    if (isAsrReady()) {
      await capture.start();
      return;
    }
    const SpeechCtor = browserSpeechRecognitionCtor();
    if (SpeechCtor) {
      startBrowserSpeech(SpeechCtor);
      return;
    }
    setTranscribing(true);
    let activated = false;
    try {
      activated = await activateSelectedAsrModel();
    } catch {
      activated = false;
    } finally {
      setTranscribing(false);
    }
    if (activated && isAsrReady()) {
      await capture.start();
      return;
    }
    props.onError?.(
      'Диктовка недоступна: включите микрофон или установите офлайн-модель речи в «Настройки → Функции ИИ».',
    );
  };

  const ariaLabel = (): string => {
    if (transcribing()) return 'Распознаём речь';
    if (isRecording()) return 'Остановить диктовку';
    return props.label ?? 'Надиктовать текст';
  };

  return (
    <button
      type="button"
      class={`dictation-btn${props.compact ? ' dictation-btn--compact' : ''}${isRecording() ? ' dictation-btn--recording' : ''}${transcribing() ? ' dictation-btn--busy' : ''}${props.class ? ` ${props.class}` : ''}`}
      data-testid="dictation-button"
      aria-label={ariaLabel()}
      title={ariaLabel()}
      aria-pressed={isRecording()}
      disabled={props.disabled || transcribing()}
      onClick={() => void toggle()}
    >
      <AppGlyph name={isRecording() ? 'stop-circle' : 'microphone'} class="dictation-btn__icon" />
      <Show when={!props.compact || isRecording() || transcribing()}>
        <span class="dictation-btn__label">
          {transcribing()
            ? 'Распознаём…'
            : capture.recording()
              ? durationText()
              : speechListening()
                ? 'Слушаю…'
                : (props.label ?? 'Диктовать')}
        </span>
      </Show>
    </button>
  );
}
