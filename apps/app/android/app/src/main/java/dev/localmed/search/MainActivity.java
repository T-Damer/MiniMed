package dev.localmed.search;

import android.animation.ValueAnimator;
import android.content.ComponentCallbacks2;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.View;
import android.view.animation.PathInterpolator;
import android.webkit.WebView;
import androidx.core.content.ContextCompat;
import androidx.core.content.pm.PackageInfoCompat;
import androidx.core.graphics.Insets;
import androidx.core.splashscreen.SplashScreen;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import java.util.Locale;

public class MainActivity extends BridgeActivity {
    private static final String WEB_ASSET_CACHE_PREFS = "LocalMedWebAssetCache";
    private static final String WEB_ASSET_CACHE_VERSION = "version";
    /** The splash never outstays this, even if the page never reports its first screen. */
    private static final long SPLASH_MAX_MS = 4000;

    private volatile boolean webBootReady = false;
    private volatile boolean webBootHandOff = false;

    /** The page's first screen is painted and ready to be revealed directly under the splash. */
    void markWebBootReady() {
        webBootReady = true;
    }

    /** First-run onboarding keeps `#boot-surface` for its icon view-transition hand-off. */
    void markWebBootReadyForHandOff() {
        webBootHandOff = true;
        webBootReady = true;
    }

    private boolean areSystemAnimatorsEnabled() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            return ValueAnimator.areAnimatorsEnabled();
        }
        return true;
    }

    /**
     * Requests high refresh without locking a display mode, leaving HyperOS's per-app refresh
     * setting available to the user. Reapply after splash, resume or focus transitions.
     */
    private void applyPreferredRefreshRate() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM) {
            getWindow().setFrameRatePowerSavingsBalanced(false);
            float viewVote = View.REQUESTED_FRAME_RATE_CATEGORY_HIGH;
            View decor = getWindow().peekDecorView();
            if (decor != null) {
                decor.setRequestedFrameRate(viewVote);
            }
            WebView webView = getBridge() == null ? null : getBridge().getWebView();
            if (webView != null) {
                webView.setRequestedFrameRate(viewVote);
                if (webView.getParent() instanceof View) {
                    ((View) webView.getParent()).setRequestedFrameRate(viewVote);
                }
            }
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        applyPreferredRefreshRate();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            applyPreferredRefreshRate();
        }
    }

    private boolean shouldClearWebAssetCache() {
        String version;
        try {
            PackageInfo packageInfo =
                    getPackageManager().getPackageInfo(getPackageName(), 0);
            version =
                    String.valueOf(packageInfo.versionName)
                            + ":"
                            + PackageInfoCompat.getLongVersionCode(packageInfo);
        } catch (PackageManager.NameNotFoundException exception) {
            return false;
        }
        SharedPreferences preferences =
                getSharedPreferences(WEB_ASSET_CACHE_PREFS, MODE_PRIVATE);
        if (version.equals(preferences.getString(WEB_ASSET_CACHE_VERSION, null))) {
            return false;
        }
        preferences.edit().putString(WEB_ASSET_CACHE_VERSION, version).apply();
        return true;
    }

    /**
     * The page draws under the status and navigation bars on every WebView. Capacitor's SystemBars
     * only lets WebView 140+ do that and pads older ones between the bars (opaque strips above and
     * below the page); the page reads the insets from the --safe-area-inset-* variables either way,
     * so they are written here and the container only makes room for the keyboard.
     */
    private void drawUnderSystemBars(WebView webView, View host) {
        ViewCompat.setOnApplyWindowInsetsListener(
                host,
                (view, insets) -> {
                    Insets bars =
                            insets.getInsets(
                                    WindowInsetsCompat.Type.systemBars()
                                            | WindowInsetsCompat.Type.displayCutout());
                    boolean keyboard = insets.isVisible(WindowInsetsCompat.Type.ime());
                    int keyboardBottom =
                            keyboard ? insets.getInsets(WindowInsetsCompat.Type.ime()).bottom : 0;
                    view.setPadding(0, 0, 0, keyboardBottom);
                    float density = getResources().getDisplayMetrics().density;
                    String script =
                            String.format(
                                    Locale.US,
                                    "(() => { const s = document.documentElement.style;"
                                            + " s.setProperty('--safe-area-inset-top', '%dpx');"
                                            + " s.setProperty('--safe-area-inset-right', '%dpx');"
                                            + " s.setProperty('--safe-area-inset-bottom', '%dpx');"
                                            + " s.setProperty('--safe-area-inset-left', '%dpx'); })()",
                                    (int) (bars.top / density),
                                    (int) (bars.right / density),
                                    (int) ((keyboard ? 0 : bars.bottom) / density),
                                    (int) (bars.left / density));
                    webView.evaluateJavascript(script, null);
                    return insets;
                });
        ViewCompat.requestApplyInsets(host);
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        SplashScreen splashScreen = SplashScreen.installSplashScreen(this);
        long splashStart = SystemClock.uptimeMillis();
        splashScreen.setKeepOnScreenCondition(
                () -> !webBootReady && SystemClock.uptimeMillis() - splashStart < SPLASH_MAX_MS);
        splashScreen.setOnExitAnimationListener(
                provider -> {
                    boolean animatorsEnabled = areSystemAnimatorsEnabled();
                    if (!animatorsEnabled) {
                        provider.remove();
                        applyPreferredRefreshRate();
                        return;
                    }
                    View splashView = provider.getView();
                    if (webBootHandOff) {
                        splashView
                                .animate()
                                .alpha(0f)
                                .setDuration(SplashExitPolicy.HANDOFF_EXIT_MS)
                                .setInterpolator(new PathInterpolator(0.32f, 0.72f, 0f, 1f))
                                .withEndAction(
                                        () -> {
                                            provider.remove();
                                            applyPreferredRefreshRate();
                                        })
                                .start();
                        return;
                    }
                    long remainingMs =
                            SplashExitPolicy.remainingIconAnimationMs(
                                    true,
                                    false,
                                    provider.getIconAnimationStartMillis(),
                                    provider.getIconAnimationDurationMillis(),
                                    System.currentTimeMillis(),
                                    splashStart,
                                    SystemClock.uptimeMillis());
                    Runnable runExit =
                            () -> {
                                View iconView = null;
                                try {
                                    iconView = provider.getIconView();
                                } catch (RuntimeException ignored) {
                                    // Some OEM SplashScreenView implementations omit the icon view.
                                }
                                if (iconView != null) {
                                    iconView.animate()
                                            .scaleX(1.14f)
                                            .scaleY(1.14f)
                                            .alpha(0f)
                                            .setDuration(SplashExitPolicy.ICON_EXIT_MS)
                                            .setInterpolator(
                                                    new PathInterpolator(0.2f, 0f, 0f, 1f))
                                            .start();
                                }
                                splashView
                                        .animate()
                                        .alpha(0f)
                                        .setStartDelay(SplashExitPolicy.EXIT_BG_DELAY_MS)
                                        .setDuration(SplashExitPolicy.EXIT_FADE_MS)
                                        .setInterpolator(
                                                new PathInterpolator(0.32f, 0.72f, 0f, 1f))
                                        .withEndAction(
                                                () -> {
                                                    provider.remove();
                                                    applyPreferredRefreshRate();
                                                })
                                        .start();
                            };
                    if (remainingMs > 0L) {
                        splashView.postDelayed(runExit, remainingMs);
                    } else {
                        runExit.run();
                    }
                });
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            getWindow().setNavigationBarDividerColor(Color.TRANSPARENT);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            getWindow().setStatusBarContrastEnforced(false);
            getWindow().setNavigationBarContrastEnforced(false);
        }

        registerPlugin(LocalMedDatabasePlugin.class);
        registerPlugin(LlamaInferencePlugin.class);
        registerPlugin(LocalMedUpdatePlugin.class);
        registerPlugin(LocalMedHapticsPlugin.class);
        registerPlugin(LocalMedSharePlugin.class);
        registerPlugin(LocalMedSystemUiPlugin.class);
        registerPlugin(LocalMedPatientVaultPlugin.class);
        registerPlugin(LocalMedCameraPlugin.class);
        registerPlugin(LocalMedTranscriberPlugin.class);
        registerPlugin(LocalMedRecordingActivityPlugin.class);
        registerPlugin(LocalMedPerfPlugin.class);
        registerPlugin(LocalMedSpellingPlugin.class);
        registerPlugin(LocalMedHealthTelemetryPlugin.class);
        registerPlugin(LocalMedSignumWidgetPlugin.class);
        super.onCreate(savedInstanceState);

        WebView webView = getBridge() == null ? null : getBridge().getWebView();
        if (webView != null) {
            // Until the page paints, the WebView shows the splash ground (light or night), not white.
            webView.setBackgroundColor(ContextCompat.getColor(this, R.color.splashBackground));
            // The page draws its own always-visible scroll thumb (components/ScrollIndicator):
            // the WebView's fading bar beside it was a second scrollbar (owner 2026-10-31).
            webView.setVerticalScrollBarEnabled(false);
        }
        if (webView != null && webView.getParent() instanceof View) {
            drawUnderSystemBars(webView, (View) webView.getParent());
        }
        applyPreferredRefreshRate();
        if (webView != null && shouldClearWebAssetCache()) {
            webView.clearCache(true);
            webView.reload();
        }

        WindowInsetsControllerCompat controller =
                WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        boolean darkMode =
                (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
                        == Configuration.UI_MODE_NIGHT_YES;
        controller.setAppearanceLightStatusBars(!darkMode);
        controller.setAppearanceLightNavigationBars(!darkMode);
        applyWidgetRouteIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        applyWidgetRouteIntent(intent);
    }

    @Override
    public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        // UI_HIDDEN is a lifecycle event, handled by BackgroundManager even without pressure.
        if (level != ComponentCallbacks2.TRIM_MEMORY_UI_HIDDEN
                && level >= ComponentCallbacks2.TRIM_MEMORY_RUNNING_MODERATE) {
            dispatchMemoryPressureToWebAndNative();
        }
    }

    @Override
    public void onLowMemory() {
        super.onLowMemory();
        dispatchMemoryPressureToWebAndNative();
    }

    /** Forwards OS memory pressure to the WebView RAM budget and trims native SQLite caches. */
    private void dispatchMemoryPressureToWebAndNative() {
        if (getBridge() != null) {
            com.getcapacitor.PluginHandle handle = getBridge().getPlugin("LocalMedDatabase");
            if (handle != null && handle.getInstance() instanceof LocalMedDatabasePlugin) {
                ((LocalMedDatabasePlugin) handle.getInstance()).trimMemory();
            }
            WebView webView = getBridge().getWebView();
            if (webView != null) {
                webView.post(
                        () ->
                                webView.evaluateJavascript(
                                        "window.dispatchEvent(new Event('minimed:memory-pressure'));",
                                        null));
            }
        }
    }

    /** Navigates the WebView to a validated internal hash route requested by the home-screen widget. */
    private void applyWidgetRouteIntent(Intent intent) {
        if (intent == null) return;
        String routeHash = intent.getStringExtra(LocalMedWidgetProvider.EXTRA_ROUTE_HASH);
        if (routeHash == null || !routeHash.matches("^#/[a-zA-Z0-9/_-]{1,120}$")) return;
        intent.removeExtra(LocalMedWidgetProvider.EXTRA_ROUTE_HASH);
        WebView webView = getBridge() == null ? null : getBridge().getWebView();
        if (webView == null) return;
        webView.post(
                () ->
                        webView.evaluateJavascript(
                                "window.location.hash = " + org.json.JSONObject.quote(routeHash) + ";",
                                null));
    }
}
