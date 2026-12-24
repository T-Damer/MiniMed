package dev.localmed.search

import android.content.ActivityNotFoundException
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.res.Configuration
import android.graphics.Color
import android.net.Uri
import android.os.BatteryManager
import android.os.Bundle
import android.os.PowerManager
import android.webkit.JavascriptInterface
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

@CapacitorPlugin(name = "LocalMedSystemUi")
class LocalMedSystemUiPlugin : Plugin() {
    /**
     * `window.MiniMedBoot` for the boot surface in index.html. A JavaScript interface rather than
     * plugin methods: plugin calls share one background thread with the database plugin, which is
     * busy opening the core at start-up. Added in load(), before the first page loads.
     */
    private inner class BootBridge {
        @Volatile private var shiftY = 0f

        init {
            val webView = bridge.webView
            webView.addOnLayoutChangeListener { view, _, _, _, _, _, _, _, _ ->
                val location = IntArray(2)
                view.getLocationOnScreen(location)
                val screenHeight = view.rootView.height
                val viewCenter = location[1] + view.height / 2f
                shiftY = (screenHeight / 2f - viewCenter) / view.resources.displayMetrics.density
            }
        }

        /** The page's first screen is painted: the native splash may play its exit onto it. */
        @JavascriptInterface
        fun ready() {
            (activity as? MainActivity)?.markWebBootReady()
        }

        /** First-run onboarding hands off from `#boot-surface`: fade the native splash quickly. */
        @JavascriptInterface
        fun readyForHandOff() {
            (activity as? MainActivity)?.markWebBootReadyForHandOff()
        }

        /** CSS px from the WebView's centre to the screen's, where the native splash icon sits. */
        @JavascriptInterface
        fun iconShiftY(): Float = shiftY
    }

    private var lastPowerState: String? = null
    private var powerReceiverRegistered = false
    private val powerReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            emitPowerStateIfChanged()
        }
    }

    private fun emitPowerStateIfChanged() {
        val state = powerState()
        val encoded = state.toString()
        if (encoded == lastPowerState) return
        lastPowerState = encoded
        notifyListeners("powerStateChanged", state)
    }

    private fun registerPowerReceiver() {
        if (powerReceiverRegistered) return
        ContextCompat.registerReceiver(context, powerReceiver, IntentFilter().apply {
            addAction(Intent.ACTION_BATTERY_CHANGED)
            addAction(PowerManager.ACTION_POWER_SAVE_MODE_CHANGED)
        }, ContextCompat.RECEIVER_NOT_EXPORTED)
        powerReceiverRegistered = true
    }

    private fun unregisterPowerReceiver() {
        if (!powerReceiverRegistered) return
        context.unregisterReceiver(powerReceiver)
        powerReceiverRegistered = false
    }

    private fun powerState(): JSObject {
        val battery = context.getSystemService(BatteryManager::class.java)
        val power = context.getSystemService(PowerManager::class.java)
        val level = battery.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
        return JSObject().apply {
            put("powerSave", power.isPowerSaveMode)
            if (level in 0..100) put("batteryLevel", level / 100.0)
        }
    }

    override fun load() {
        bridge.webView.addJavascriptInterface(BootBridge(), "MiniMedBoot")
        registerPowerReceiver()
    }

    override fun handleOnStart() {
        registerPowerReceiver()
        emitPowerStateIfChanged()
    }

    override fun handleOnStop() {
        unregisterPowerReceiver()
    }

    override fun handleOnDestroy() {
        unregisterPowerReceiver()
    }

    @PluginMethod
    fun getPowerState(call: PluginCall) {
        call.resolve(powerState())
    }

    @PluginMethod
    fun setStatusBar(call: PluginCall) {
        val backgroundColor = call.getString("backgroundColor")
        if (backgroundColor == null) {
            call.reject("Status bar background color is required.")
            return
        }
        val parsedBackgroundColor = try {
            Color.parseColor(backgroundColor)
        } catch (_: IllegalArgumentException) {
            call.reject("Invalid status bar background color.")
            return
        }
        val darkIcons = call.getBoolean("darkIcons")
        val hostActivity = activity ?: run {
            call.reject("Activity is not available.")
            return
        }
        hostActivity.runOnUiThread {
            val controller =
                WindowCompat.getInsetsController(hostActivity.window, hostActivity.window.decorView)
            val darkMode =
                (hostActivity.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
                    Configuration.UI_MODE_NIGHT_YES
            hostActivity.window.statusBarColor = parsedBackgroundColor
            controller.setAppearanceLightStatusBars(darkIcons ?: !darkMode)
            call.resolve()
        }
    }

    /**
     * Opens an http(s) URL in Android's native Custom Tabs in-app browser so the user never leaves
     * MiniMed and Back returns straight to the current reader scroll position. Uses the standard
     * Custom Tabs intent extras directly (no extra Gradle dependency needed) with plain ACTION_VIEW
     * fallback when no Custom-Tabs-capable browser is installed.
     */
    @PluginMethod
    fun openInAppBrowser(call: PluginCall) {
        val rawUrl = call.getString("url")?.trim()
        if (rawUrl.isNullOrEmpty()) {
            call.reject("URL is required.")
            return
        }
        val uri = Uri.parse(rawUrl)
        val scheme = uri.scheme?.lowercase()
        if (scheme != "http" && scheme != "https") {
            call.reject("Only http and https URLs are supported.")
            return
        }
        val toolbarColor = call.getString("toolbarColor")?.let { color ->
            try {
                Color.parseColor(color)
            } catch (_: IllegalArgumentException) {
                null
            }
        }
        val dark = call.getBoolean("dark")
        val hostActivity = activity ?: run {
            call.reject("Activity is not available.")
            return
        }
        hostActivity.runOnUiThread {
            val customTabIntent = Intent(Intent.ACTION_VIEW, uri).apply {
                val sessionExtras = Bundle().apply {
                    putBinder("android.support.customtabs.extra.SESSION", null)
                }
                putExtras(sessionExtras)
                if (toolbarColor != null) {
                    putExtra("android.support.customtabs.extra.TOOLBAR_COLOR", toolbarColor)
                }
                if (dark != null) {
                    putExtra("androidx.browser.customtabs.extra.COLOR_SCHEME", if (dark) 2 else 1)
                }
                putExtra("android.support.customtabs.extra.TITLE_VISIBILITY", 1)
                putExtra("android.support.customtabs.extra.SHARE_STATE", 1)
                putExtra("androidx.browser.customtabs.extra.SHARE_STATE", 1)
                putExtra("android.support.customtabs.extra.ENABLE_URLBAR_HIDING", true)
            }
            try {
                hostActivity.startActivity(customTabIntent)
                call.resolve()
            } catch (_: ActivityNotFoundException) {
                try {
                    hostActivity.startActivity(Intent(Intent.ACTION_VIEW, uri))
                    call.resolve()
                } catch (cause: ActivityNotFoundException) {
                    call.reject("No browser available to open URL.", cause)
                }
            }
        }
    }
}
