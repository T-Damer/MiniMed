import type { JSX } from 'solid-js';

import { AppGlyph } from '@/components/AppGlyph';
import { Carousel, type CarouselSlide } from '@/components/Carousel';
import { onboardingOnScreen } from '@/features/onboarding/onboarding-state';
import { featureOfDayIndex } from '@/features/search/feature-of-day';
import { historyRevealVisible } from '@/state/history-reveal';

import './search-home-intro.css';

export type HomeFeature = CarouselSlide;

/** Autoplay step for «Полезные функции»: long enough to read a card's two lines. */
const USEFUL_FEATURES_AUTOPLAY_MS = 7000;

/**
 * Under the empty search field: useful capabilities one card at a time (the tool row is the
 * workspace's own strip, which stays during a search). The carousel opens on today's capability so
 * a returning doctor sees something new each day. It holds still while the onboarding is open, so
 * a capability the tour points at stays in view.
 */
export function SearchHomeIntro(props: {
  readonly active: boolean;
  readonly features: readonly HomeFeature[];
  readonly onHideFeatures: () => void;
}): JSX.Element {
  return (
    <div class="search-home-intro">
      <div class="search-home-intro__content">
        <Carousel
          class="useful-features"
          label="Полезные функции"
          itemLabel="Функция"
          slides={props.features}
          startIndex={featureOfDayIndex(props.features.length, new Date())}
          autoplayMs={USEFUL_FEATURES_AUTOPLAY_MS}
          autoplayPaused={() => !props.active || onboardingOnScreen() || historyRevealVisible()}
          controlsEnd={
            <button
              type="button"
              class="useful-features__hide"
              aria-label="Скрыть полезные функции"
              title="Скрыть полезные функции"
              onClick={props.onHideFeatures}
            >
              <AppGlyph name="eye-slash" class="useful-features__hide-icon" />
            </button>
          }
        />
      </div>
    </div>
  );
}
