package dev.localmed.search

import org.junit.Assert.assertEquals
import org.junit.Test

class SplashExitPolicyTest {
    @Test
    fun returnsZeroWhenAnimatorsAreDisabled() {
        val remaining = SplashExitPolicy.remainingIconAnimationMs(
            animatorsEnabled = false,
            fastHandOff = false,
            iconAnimationStartEpochMs = 10_000L,
            iconAnimationDurationMs = 850L,
            nowEpochMs = 10_100L,
            splashStartUptimeMs = 1_000L,
            nowUptimeMs = 1_100L,
        )
        assertEquals(0L, remaining)
    }

    @Test
    fun returnsZeroForOnboardingFastHandOff() {
        val remaining = SplashExitPolicy.remainingIconAnimationMs(
            animatorsEnabled = true,
            fastHandOff = true,
            iconAnimationStartEpochMs = 10_000L,
            iconAnimationDurationMs = 850L,
            nowEpochMs = 10_100L,
            splashStartUptimeMs = 1_000L,
            nowUptimeMs = 1_100L,
        )
        assertEquals(0L, remaining)
    }

    @Test
    fun waitsRemainingTimeFromSystemIconClock() {
        val remaining = SplashExitPolicy.remainingIconAnimationMs(
            animatorsEnabled = true,
            fastHandOff = false,
            iconAnimationStartEpochMs = 10_000L,
            iconAnimationDurationMs = 850L,
            nowEpochMs = 10_350L,
            splashStartUptimeMs = 1_000L,
            nowUptimeMs = 1_200L,
        )
        assertEquals(500L, remaining)
    }

    @Test
    fun returnsZeroWhenColdBootAlreadyExceededIconDuration() {
        val remaining = SplashExitPolicy.remainingIconAnimationMs(
            animatorsEnabled = true,
            fastHandOff = false,
            iconAnimationStartEpochMs = 10_000L,
            iconAnimationDurationMs = 850L,
            nowEpochMs = 11_200L,
            splashStartUptimeMs = 1_000L,
            nowUptimeMs = 2_200L,
        )
        assertEquals(0L, remaining)
    }

    @Test
    fun fallsBackToUptimeWhenOemReportsZeroIconClock() {
        val remaining = SplashExitPolicy.remainingIconAnimationMs(
            animatorsEnabled = true,
            fastHandOff = false,
            iconAnimationStartEpochMs = 0L,
            iconAnimationDurationMs = 0L,
            nowEpochMs = 10_000L,
            splashStartUptimeMs = 5_000L,
            nowUptimeMs = 5_400L,
        )
        assertEquals(450L, remaining)
    }

    @Test
    fun capsOversizedOemReportedDuration() {
        val remaining = SplashExitPolicy.remainingIconAnimationMs(
            animatorsEnabled = true,
            fastHandOff = false,
            iconAnimationStartEpochMs = 10_000L,
            iconAnimationDurationMs = 15_000L,
            nowEpochMs = 10_100L,
            splashStartUptimeMs = 1_000L,
            nowUptimeMs = 1_100L,
        )
        assertEquals(750L, remaining)
    }
}
