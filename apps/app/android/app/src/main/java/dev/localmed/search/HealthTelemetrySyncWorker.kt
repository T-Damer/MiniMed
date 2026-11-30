package dev.localmed.search

import android.content.Context
import android.os.Build
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.HealthConnectFeatures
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
 * Periodic Android WorkManager background pull & E2EE delivery for Health Connect passive
 * telemetry (every 6h).
 *
 * - Explicitly verifies `READ_HEALTH_DATA_IN_BACKGROUND` when supported and records structured
 *   diagnostic status (never silently masking `SecurityException` as a healthy run).
 * - Caches the latest 7-day raw Unix-ms payload locally for instant UI updates on next resume.
 * - When closed-app upload is configured (connected patient diary with consent on), aggregates
 *   changed days into validated `PassiveDailySummary` records and seals/uploads them via E2EE
 *   directly to the diary relay without needing the WebView open.
 */
class HealthTelemetrySyncWorker(
    appContext: Context,
    params: WorkerParameters,
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val nowMs = System.currentTimeMillis()
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return Result.success()
        if (HealthConnectClient.getSdkStatus(applicationContext) != HealthConnectClient.SDK_AVAILABLE) {
            recordDiagnostic(applicationContext, STATUS_UNAVAILABLE, attemptAtMs = nowMs)
            return Result.success()
        }
        return try {
            val client = HealthConnectClient.getOrCreate(applicationContext)
            val dataPermissions = setOf(
                HealthPermission.getReadPermission(SleepSessionRecord::class),
                HealthPermission.getReadPermission(StepsRecord::class),
                HealthPermission.getReadPermission(HeartRateRecord::class),
                HealthPermission.getReadPermission(RestingHeartRateRecord::class),
            )
            val allGranted = client.permissionController.getGrantedPermissions()
            val grantedData = allGranted.intersect(dataPermissions)
            if (grantedData.isEmpty()) {
                recordDiagnostic(applicationContext, STATUS_PERMISSION_DENIED, attemptAtMs = nowMs)
                return Result.success()
            }

            val bgSupported = try {
                client.features.getFeatureStatus(
                    HealthConnectFeatures.FEATURE_READ_HEALTH_DATA_IN_BACKGROUND,
                ) == HealthConnectFeatures.FEATURE_STATUS_AVAILABLE
            } catch (_: Exception) {
                false
            }
            val bgGranted = !bgSupported ||
                (HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND in allGranted)
            if (!bgGranted) {
                recordDiagnostic(
                    applicationContext,
                    STATUS_BACKGROUND_PERMISSION_DENIED,
                    attemptAtMs = nowMs,
                )
                return Result.success()
            }

            val toMs = System.currentTimeMillis()
            val fromMs = toMs - WINDOW_DAYS * MS_PER_DAY
            val payload = LocalMedHealthTelemetryPlugin.readHealthConnectWindow(
                client = client,
                granted = grantedData,
                fromMs = fromMs,
                toMs = toMs,
            )
            payload.put("cachedAtMs", toMs)
            applicationContext
                .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .putString(KEY_LATEST_PAYLOAD, payload.toString())
                .apply()

            when (
                val outcome = HealthTelemetryBackgroundSync.uploadFromRawPayload(
                    context = applicationContext,
                    rawPayload = payload,
                    fromMs = fromMs,
                    toMs = toMs,
                    nowMs = toMs,
                )
            ) {
                is HealthTelemetryBackgroundSync.UploadOutcome.Uploaded -> {
                    recordDiagnostic(
                        applicationContext,
                        STATUS_OK,
                        attemptAtMs = toMs,
                        syncAtMs = toMs,
                        uploadAtMs = toMs,
                    )
                    Result.success()
                }
                HealthTelemetryBackgroundSync.UploadOutcome.NothingChanged -> {
                    recordDiagnostic(
                        applicationContext,
                        STATUS_OK,
                        attemptAtMs = toMs,
                        syncAtMs = toMs,
                    )
                    Result.success()
                }
                HealthTelemetryBackgroundSync.UploadOutcome.NoConfig -> {
                    recordDiagnostic(
                        applicationContext,
                        STATUS_CACHED_ONLY,
                        attemptAtMs = toMs,
                        syncAtMs = toMs,
                    )
                    Result.success()
                }
                HealthTelemetryBackgroundSync.UploadOutcome.AuthExpired -> {
                    recordDiagnostic(
                        applicationContext,
                        STATUS_AUTH_EXPIRED,
                        attemptAtMs = toMs,
                        syncAtMs = toMs,
                    )
                    Result.success()
                }
                HealthTelemetryBackgroundSync.UploadOutcome.EpochRotated -> {
                    recordDiagnostic(
                        applicationContext,
                        STATUS_EPOCH_ROTATED,
                        attemptAtMs = toMs,
                        syncAtMs = toMs,
                    )
                    Result.success()
                }
                HealthTelemetryBackgroundSync.UploadOutcome.RetryableError -> {
                    recordDiagnostic(
                        applicationContext,
                        STATUS_UPLOAD_FAILED,
                        attemptAtMs = toMs,
                        syncAtMs = toMs,
                    )
                    Result.retry()
                }
            }
        } catch (_: SecurityException) {
            recordDiagnostic(
                applicationContext,
                STATUS_BACKGROUND_PERMISSION_DENIED,
                attemptAtMs = nowMs,
            )
            Result.success()
        } catch (_: Exception) {
            recordDiagnostic(applicationContext, STATUS_ERROR, attemptAtMs = nowMs)
            Result.retry()
        }
    }

    data class BackgroundDiagnostics(
        val status: String?,
        val lastAttemptAtMs: Long,
        val lastSyncAtMs: Long,
        val lastUploadAtMs: Long,
    )

    companion object {
        const val WORK_NAME = "localmed_health_telemetry_sync"
        const val PREFS_NAME = "LocalMedHealthTelemetryCache"
        const val KEY_LATEST_PAYLOAD = "latest_raw_payload_json"
        private const val KEY_BG_STATUS = "bg_last_status"
        private const val KEY_BG_ATTEMPT_AT_MS = "bg_last_attempt_at_ms"
        private const val KEY_BG_SYNC_AT_MS = "bg_last_sync_at_ms"
        private const val KEY_BG_UPLOAD_AT_MS = "bg_last_upload_at_ms"

        const val STATUS_OK = "ok"
        const val STATUS_CACHED_ONLY = "cached_only"
        const val STATUS_BACKGROUND_PERMISSION_DENIED = "background_permission_denied"
        const val STATUS_PERMISSION_DENIED = "permission_denied"
        const val STATUS_UPLOAD_FAILED = "upload_failed"
        const val STATUS_AUTH_EXPIRED = "auth_expired"
        const val STATUS_EPOCH_ROTATED = "epoch_rotated"
        const val STATUS_UNAVAILABLE = "unavailable"
        const val STATUS_ERROR = "error"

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
            HealthTelemetryBackgroundSync.clearConfig(context)
            context
                .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .remove(KEY_LATEST_PAYLOAD)
                .remove(KEY_BG_STATUS)
                .remove(KEY_BG_ATTEMPT_AT_MS)
                .remove(KEY_BG_SYNC_AT_MS)
                .remove(KEY_BG_UPLOAD_AT_MS)
                .apply()
        }

        fun consumeCached(context: Context): String? {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val raw = prefs.getString(KEY_LATEST_PAYLOAD, null) ?: return null
            prefs.edit().remove(KEY_LATEST_PAYLOAD).apply()
            return raw
        }

        fun readDiagnostics(context: Context): BackgroundDiagnostics {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            return BackgroundDiagnostics(
                status = prefs.getString(KEY_BG_STATUS, null),
                lastAttemptAtMs = prefs.getLong(KEY_BG_ATTEMPT_AT_MS, 0L),
                lastSyncAtMs = prefs.getLong(KEY_BG_SYNC_AT_MS, 0L),
                lastUploadAtMs = prefs.getLong(KEY_BG_UPLOAD_AT_MS, 0L),
            )
        }

        private fun recordDiagnostic(
            context: Context,
            status: String,
            attemptAtMs: Long,
            syncAtMs: Long? = null,
            uploadAtMs: Long? = null,
        ) {
            val editor = context
                .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .putString(KEY_BG_STATUS, status)
                .putLong(KEY_BG_ATTEMPT_AT_MS, attemptAtMs)
            if (syncAtMs != null) editor.putLong(KEY_BG_SYNC_AT_MS, syncAtMs)
            if (uploadAtMs != null) editor.putLong(KEY_BG_UPLOAD_AT_MS, uploadAtMs)
            editor.apply()
        }
    }
}
