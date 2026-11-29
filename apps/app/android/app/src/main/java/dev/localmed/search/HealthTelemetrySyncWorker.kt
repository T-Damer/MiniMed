package dev.localmed.search

import android.content.Context
import android.os.Build
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.records.RestingHeartRateRecord
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit

/**
 * Periodic Android WorkManager background pull for Health Connect passive telemetry (every 6h).
 *
 * Stores the latest 7-day raw Unix-ms payload in app-private SharedPreferences so the Capacitor
 * WebView can aggregate, validate, and E2EE-sync immediately on next launch/resume without blocking
 * the UI or logging clinical data.
 */
class HealthTelemetrySyncWorker(
    appContext: Context,
    params: WorkerParameters,
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return Result.success()
        if (HealthConnectClient.getSdkStatus(applicationContext) != HealthConnectClient.SDK_AVAILABLE) {
            return Result.success()
        }
        return try {
            val client = HealthConnectClient.getOrCreate(applicationContext)
            val required = setOf(
                HealthPermission.getReadPermission(SleepSessionRecord::class),
                HealthPermission.getReadPermission(StepsRecord::class),
                HealthPermission.getReadPermission(HeartRateRecord::class),
                HealthPermission.getReadPermission(RestingHeartRateRecord::class),
            )
            val granted = client.permissionController.getGrantedPermissions().intersect(required)
            if (granted.isEmpty()) return Result.success()

            val toMs = System.currentTimeMillis()
            val fromMs = toMs - WINDOW_DAYS * MS_PER_DAY
            val payload = LocalMedHealthTelemetryPlugin.readHealthConnectWindow(
                client = client,
                granted = granted,
                fromMs = fromMs,
                toMs = toMs,
            )
            payload.put("cachedAtMs", toMs)
            applicationContext
                .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .putString(KEY_LATEST_PAYLOAD, payload.toString())
                .apply()
            Result.success()
        } catch (_: SecurityException) {
            Result.success()
        } catch (_: Exception) {
            Result.retry()
        }
    }

    companion object {
        const val WORK_NAME = "localmed_health_telemetry_sync"
        const val PREFS_NAME = "LocalMedHealthTelemetryCache"
        const val KEY_LATEST_PAYLOAD = "latest_raw_payload_json"
        private const val WINDOW_DAYS = 7L
        private const val MS_PER_DAY = 86_400_000L
        private const val INTERVAL_HOURS = 6L

        fun schedule(context: Context) {
            val constraints = Constraints.Builder()
                .setRequiresBatteryNotLow(true)
                .build()
            val request = PeriodicWorkRequestBuilder<HealthTelemetrySyncWorker>(
                INTERVAL_HOURS,
                TimeUnit.HOURS,
            )
                .setConstraints(constraints)
                .build()
            WorkManager.getInstance(context).enqueueUniquePeriodicWork(
                WORK_NAME,
                ExistingPeriodicWorkPolicy.KEEP,
                request,
            )
        }

        fun cancel(context: Context) {
            WorkManager.getInstance(context).cancelUniqueWork(WORK_NAME)
            context
                .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .remove(KEY_LATEST_PAYLOAD)
                .apply()
        }

        fun consumeCached(context: Context): String? {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val raw = prefs.getString(KEY_LATEST_PAYLOAD, null) ?: return null
            prefs.edit().remove(KEY_LATEST_PAYLOAD).apply()
            return raw
        }
    }
}
