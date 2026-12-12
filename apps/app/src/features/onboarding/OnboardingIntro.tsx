import { createEffect, createSignal, type JSX, on, onCleanup, Show } from 'solid-js';
import { Button } from '@/components/Button';
import { CORE_DOWNLOAD_SIZE_LABEL } from '@/composition/core-download';
import { currentInstallAdvice, requestInstall } from '@/diary/install-state';
import { OnboardingArrow } from './OnboardingArrow';
import { OnboardingDocuments } from './OnboardingDocuments';
import type { CoreChoice, IntroPhase } from './onboarding-controller';
import type { Point } from './onboarding-geometry';
import { SpecialtyProfilePicker } from './SpecialtyProfilePicker';

/** Clear space between the arrow's tip and the progress label it points at. */
const LABEL_GAP = 10;

/**
 * Where the arrow of the intro starts and ends, in viewport pixels. It ends just above the
 * progress label along the bottom edge, measured from the label itself so the arrow follows it
 * whatever its text, width or the device's bottom inset.
 */
function introArrow(
  text: HTMLElement,
  viewport: { width: number; height: number },
): {
  readonly from: Point;
  readonly to: Point;
} {
  const box = text.getBoundingClientRect();
  const label = document
    .querySelector<HTMLElement>('.core-progress-line__caption')
    ?.getBoundingClientRect();
  // Point at the right end of the label: the footer's buttons sit in the middle, and the arrow
  // must come down beside them, never across.
  const to = label
    ? { x: label.right - Math.min(36, label.width / 2), y: label.top - LABEL_GAP }
    : { x: viewport.width - 48, y: viewport.height - 48 };
  return { from: { x: Math.min(box.right - 8, to.x - 6), y: box.bottom + 16 }, to };
}

/**
 * Step 1: the full-screen intro over the blurred app. Three scenes crossfade, each moving on only
 * when the user presses «Далее» — the greeting over the app icon, a few words about the app, and
 * the core download (the icon opens up and its documents float; an arrow points to the progress
 * line along the bottom edge).
 */
function InstallOffer(): JSX.Element {
  const [guide, setGuide] = createSignal(false);
  const advice = currentInstallAdvice;
  return (
    <Show when={advice() !== 'none' && advice() !== 'installed'}>
      <Button
        class="onboarding-intro__install"
        onClick={async () => {
          if (advice() === 'prompt' && (await requestInstall()) !== 'unavailable') return;
          setGuide((value) => !value);
        }}
      >
        Установить MiniMed
      </Button>
      <Show when={guide()}>
        <p class="onboarding-intro__about" role="status">
          {advice() === 'ios'
            ? 'В Safari нажмите «Поделиться» → На экран «Домой» → «Добавить».'
            : 'В меню браузера выберите «Установить приложение» или «Добавить на главный экран».'}
        </p>
      </Show>
    </Show>
  );
}

export function OnboardingIntro(props: {
  readonly phase: IntroPhase;
  readonly native: boolean;
  readonly coreReady: boolean;
  /** The main database is being fetched right now. */
  readonly coreDownloading: boolean;
  /** The main database waits for the person to choose what to download. */
  readonly awaitingChoice: boolean;
  /** The choice made so far; `undefined` while nothing is chosen. */
  readonly chosen: CoreChoice | undefined;
  /** The size of «Скачать всё», e.g. «1,5 ГБ»; undefined while the catalog is being read. */
  readonly fullSize: string | undefined;
  readonly coreError: string | undefined;
  readonly specialtyProfiles: readonly string[];
  readonly onSpecialtyProfilesChange: (ids: readonly string[]) => void;
  readonly onNext: (button: HTMLElement) => void;
  readonly onSkip: () => void;
  readonly onChoose: (choice: CoreChoice) => void;
}): JSX.Element {
  const [arrow, setArrow] = createSignal<{ readonly from: Point; readonly to: Point }>();
  let coreText: HTMLElement | undefined;

  const coreVisible = () => props.phase === 'core';
  const profileVisible = () => props.phase === 'profile';
  const choosing = () => props.awaitingChoice && props.chosen === undefined;
  // The arrow points at the progress line: only once there is a download to show on it.
  const arrowWanted = () =>
    coreVisible() &&
    !props.coreReady &&
    !choosing() &&
    props.chosen !== 'later' &&
    (props.coreDownloading || props.chosen !== undefined);

  const placeArrow = (): void => {
    if (!coreText || !arrowWanted()) {
      setArrow(undefined);
      return;
    }
    setArrow(introArrow(coreText, { width: window.innerWidth, height: window.innerHeight }));
  };
  createEffect(
    on([arrowWanted, () => props.phase, () => props.chosen, () => props.coreError], () => {
      // After layout: the scene's text has its final box one frame after it is shown.
      const frame = requestAnimationFrame(() => requestAnimationFrame(placeArrow));
      onCleanup(() => cancelAnimationFrame(frame));
    }),
  );
  window.addEventListener('resize', placeArrow, { passive: true });
  onCleanup(() => window.removeEventListener('resize', placeArrow));
  // The label grows and shrinks with its text («37 %»): keep the arrow on it.
  const labelWatcher = new ResizeObserver(() => placeArrow());
  createEffect(() => {
    if (!arrow()) return;
    const label = document.querySelector('.core-progress-line__caption');
    if (!label) return;
    labelWatcher.observe(label);
    onCleanup(() => labelWatcher.unobserve(label));
  });
  onCleanup(() => labelWatcher.disconnect());

  const coreHeadline = (): string => {
    if (props.coreReady) return 'Основная база уже на месте';
    if (props.coreError)
      return 'Основную базу скачать не получилось — проверьте интернет и нажмите «Повторить» внизу';
    if (choosing()) return 'Что скачать сейчас?';
    if (props.chosen === 'later') {
      return 'Хорошо, скачаете позже: кнопка будет в поиске и внизу экрана';
    }
    // Say what is true: until the person chooses (or the app resumed an earlier download) nothing
    // is being fetched, and the choice itself appears once the app knows the base is missing.
    if (props.coreDownloading || props.chosen !== undefined) {
      return 'Продолжаем настройку приложения в фоне. Давайте посмотрим возможности!';
    }
    return 'Проверяем, что уже есть на устройстве…';
  };
  const nextHint = (): string => {
    if (props.coreReady) return 'Нажмите «Далее» — покажем, что умеет приложение';
    // «Позже» already says it: no line under the choices.
    if (choosing()) return '';
    if (!props.coreDownloading && props.chosen === undefined) {
      return 'Нажмите «Далее», чтобы продолжить знакомство';
    }
    // The headline already says the setup continues in the background: one line is enough.
    return '';
  };
  const footerShown = () => props.phase !== 'wait';

  return (
    <div
      class="onboarding-intro"
      role="dialog"
      aria-modal="true"
      aria-label="Добро пожаловать в MiniMed"
      tabindex="-1"
    >
      <div class="onboarding-intro__stage">
        <div
          class="onboarding-intro__logo"
          classList={{ 'onboarding-intro__logo--compact': profileVisible() }}
        >
          <OnboardingDocuments out={coreVisible()} />
          {/* The anchor of the intro from the first moment: the splash icon flies onto it. */}
          <img
            class="onboarding-intro__mark"
            classList={{ 'onboarding-intro__mark--away': coreVisible() }}
            src={`${import.meta.env.BASE_URL}boot-icon.png`}
            alt=""
            width="104"
            height="104"
            decoding="async"
          />
        </div>
        <div class="onboarding-intro__scenes" aria-live="polite">
          <section
            class="onboarding-intro__scene onboarding-intro__scene--hello"
            classList={{ 'onboarding-intro__scene--shown': props.phase === 'hello' }}
            aria-hidden={props.phase === 'hello' ? undefined : 'true'}
          >
            <p class="onboarding-intro__hello">Привет</p>
          </section>

          <section
            class="onboarding-intro__scene onboarding-intro__scene--welcome"
            classList={{ 'onboarding-intro__scene--shown': props.phase === 'welcome' }}
            aria-hidden={props.phase === 'welcome' ? undefined : 'true'}
          >
            <h1 class="onboarding-intro__title">Добро пожаловать в MiniMed</h1>
            <p class="onboarding-intro__subtitle">Твой персональный помощник по медицине</p>
            <p class="onboarding-intro__about">
              Поиск по справочникам и рекомендациям, опросники, калькуляторы и личные файлы — всё
              хранится и работает на вашем устройстве, без интернета.
            </p>
            <Show when={!props.native && props.phase === 'welcome'}>
              <InstallOffer />
            </Show>
          </section>

          <section
            class="onboarding-intro__scene onboarding-intro__scene--profile"
            classList={{ 'onboarding-intro__scene--shown': profileVisible() }}
            aria-hidden={profileVisible() ? undefined : 'true'}
          >
            <Show when={profileVisible()}>
              <h1 class="onboarding-intro__title">Ваш профиль</h1>
              <p class="onboarding-intro__about">
                Выберите одну или несколько специальностей — поиск, главная и калькуляторы
                подстроятся под них. Позже профиль можно изменить в Настройках.
              </p>
              <SpecialtyProfilePicker
                selected={props.specialtyProfiles}
                onChange={props.onSpecialtyProfilesChange}
                compact
                testId="onboarding-specialty-picker"
              />
            </Show>
          </section>

          <section
            class="onboarding-intro__scene onboarding-intro__scene--core"
            classList={{ 'onboarding-intro__scene--shown': coreVisible() }}
            aria-hidden={coreVisible() ? undefined : 'true'}
          >
            <div
              class="onboarding-intro__core"
              ref={(element) => {
                coreText = element;
              }}
            >
              <p class="onboarding-intro__lead">{coreHeadline()}</p>
              <Show when={choosing() && !props.coreReady}>
                <div class="onboarding-intro__choices">
                  <Button
                    class="onboarding-intro__choice"
                    variant="primary"
                    data-testid="core-choice-all"
                    disabled={props.fullSize === undefined}
                    onClick={() => props.onChoose('all')}
                  >
                    <span class="onboarding-intro__choice-title">
                      Скачать всё · {props.fullSize ?? '…'}
                    </span>
                    <span class="onboarding-intro__choice-note">
                      Рекомендуем: справочники и поиск по жалобам
                    </span>
                  </Button>
                  <Button
                    class="onboarding-intro__choice"
                    variant="secondary"
                    data-testid="core-choice-core"
                    onClick={() => props.onChoose('core')}
                  >
                    <span class="onboarding-intro__choice-title">
                      Только основа · {CORE_DOWNLOAD_SIZE_LABEL}
                    </span>
                  </Button>
                  <Button
                    class="onboarding-intro__choice"
                    variant="quiet"
                    data-testid="core-choice-later"
                    onClick={() => props.onChoose('later')}
                  >
                    Позже
                  </Button>
                </div>
              </Show>
              <Show when={nextHint()}>
                {(hint) => <p class="onboarding-intro__hint">{hint()}</p>}
              </Show>
            </div>
          </section>
        </div>
      </div>

      <Show when={arrow()}>
        {(points) => (
          <OnboardingArrow
            from={points().from}
            to={points().to}
            seed={11}
            width={window.innerWidth}
            height={window.innerHeight}
            delayMs={350}
          />
        )}
      </Show>

      <div class="onboarding-intro__footer">
        <Button
          class="onboarding-intro__next"
          classList={{
            'onboarding-intro__next--shown': footerShown(),
            'onboarding-intro__next--ready': props.coreReady && coreVisible(),
          }}
          variant="primary"
          tabindex={footerShown() ? undefined : -1}
          aria-hidden={footerShown() ? undefined : 'true'}
          onClick={(event) => props.onNext(event.currentTarget)}
        >
          Далее
        </Button>
        <Button
          class="onboarding-intro__skip"
          classList={{ 'onboarding-intro__skip--shown': footerShown() }}
          variant="quiet"
          tabindex={footerShown() ? undefined : -1}
          onClick={(event) => {
            if (profileVisible()) {
              props.onSpecialtyProfilesChange([]);
              props.onNext(event.currentTarget);
            } else props.onSkip();
          }}
        >
          {profileVisible() ? 'Продолжить без специальности' : 'Пропустить обучение'}
        </Button>
      </div>
    </div>
  );
}
