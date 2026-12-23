package dev.localmed.search

/**
 * Pure timing rules for the Android 12+ book-opening splash screen exit.
 *
 * Keeps the native AnimatedVectorDrawable visible long enough to complete its book-opening
 * choreography when the WebView boots faster than the animation, while adding zero wait when cold
 * start already exceeded the animation or when system animations are disabled.
 */
object SplashExitPolicy {
    const val ICON_ANIMATION_DURATION_MS: Long = 850L
    const val EXIT_FADE_MS: Long = 260L
    const val ICON_EXIT_MS: Long = 220L
    const val EXIT_BG_DELAY_MS: Long = 40L
    const val HANDOFF_EXIT_MS: Long = 180L

    @JvmStatic
    fun remainingIconAnimationMs(
        animatorsEnabled: Boolean,
        fastHandOff: Boolean,
        iconAnimationStartEpochMs: Long,
        iconAnimationDurationMs: Long,
        nowEpochMs: Long,
        splashStartUptimeMs: Long,
        nowUptimeMs: Long,
    ): Long {
        if (!animatorsEnabled || fastHandOff) return 0L

        if (iconAnimationDurationMs > 0L && iconAnimationStartEpochMs > 0L) {
            val cappedDuration = iconAnimationDurationMs.coerceAtMost(ICON_ANIMATION_DURATION_MS)
            val elapsedEpoch = nowEpochMs - iconAnimationStartEpochMs
            if (elapsedEpoch in 0L..cappedDuration) {
                return (cappedDuration - elapsedEpoch).coerceIn(0L, ICON_ANIMATION_DURATION_MS)
            }
            if (elapsedEpoch > cappedDuration) {
                return 0L
            }
        }

        val elapsedUptime = (nowUptimeMs - splashStartUptimeMs).coerceAtLeast(0L)
        return (ICON_ANIMATION_DURATION_MS - elapsedUptime).coerceIn(0L, ICON_ANIMATION_DURATION_MS)
    }
}
