package dev.localmed.search

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * Capacitor plugin persisting a privacy-sanitized Signum check-in snapshot for Android home-screen
 * widgets. Never stores or logs medication names, dosages, or clinical free text.
 */
@CapacitorPlugin(name = "LocalMedSignumWidget")
class LocalMedSignumWidgetPlugin : Plugin() {
    @PluginMethod
    fun updateSnapshot(call: PluginCall) {
        val completed = (call.getInt("completedCount") ?: 0).coerceAtLeast(0)
        val total = (call.getInt("totalCount") ?: 0).coerceAtLeast(0)
        val nextTime = call.getString("nextCheckInTime")?.take(5) ?: ""
        val nextAtMs = (call.data.opt("nextCheckInAtMs") as? Number)?.toLong() ?: 0L
        val obsEndMs = (call.data.opt("observationEndsAtMs") as? Number)?.toLong() ?: 0L
        val updatedAtMs = (call.data.opt("updatedAtMs") as? Number)?.toLong() ?: System.currentTimeMillis()

        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit()
            .putInt(KEY_COMPLETED, completed)
            .putInt(KEY_TOTAL, total)
            .putString(KEY_NEXT_TIME, nextTime)
            .putLong(KEY_NEXT_AT_MS, nextAtMs)
            .putLong(KEY_OBS_END_MS, obsEndMs)
            .putLong(KEY_UPDATED_AT_MS, updatedAtMs)
            .apply()

        refreshWidgets()
        call.resolve(JSObject().put("updated", true))
    }

    @PluginMethod
    fun clearSnapshot(call: PluginCall) {
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit().clear().apply()
        refreshWidgets()
        call.resolve(JSObject().put("cleared", true))
    }

    private fun refreshWidgets() {
        val manager = AppWidgetManager.getInstance(context)
        val component = ComponentName(context, LocalMedWidgetProvider::class.java)
        val ids = manager.getAppWidgetIds(component)
        for (id in ids) {
            LocalMedWidgetProvider.updateWidget(context, manager, id)
        }
    }

    companion object {
        const val PREFS_NAME = "LocalMedSignumWidget"
        const val KEY_COMPLETED = "completedCount"
        const val KEY_TOTAL = "totalCount"
        const val KEY_NEXT_TIME = "nextCheckInTime"
        const val KEY_NEXT_AT_MS = "nextCheckInAtMs"
        const val KEY_OBS_END_MS = "observationEndsAtMs"
        const val KEY_UPDATED_AT_MS = "updatedAtMs"
    }
}
