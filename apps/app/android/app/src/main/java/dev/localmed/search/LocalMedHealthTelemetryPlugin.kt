package dev.localmed.search

import android.os.Build
import androidx.activity.result.ActivityResult
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.records.RestingHeartRateRecord
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.records.metadata.Device
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import java.time.Instant
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

/**
 * Capacitor plugin bridging Android Health Connect sleep, step, and heart-rate records to JS.
 *
 * Privacy invariants:
 *   - Never logs clinical values, raw telemetry samples, or query payloads.
 *   - Emits Unix epoch milliseconds only; never exposes REM/Deep sleep stage breakdowns.
 */
@CapacitorPlugin(name = "LocalMedHealthTelemetry")
class LocalMedHealthTelemetryPlugin : Plugin() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private val requiredPermissions: Set<String> by lazy {
        setOf(
            HealthPermission.getReadPermission(SleepSessionRecord::class),
            HealthPermission.getReadPermission(StepsRecord::class),
            HealthPermission.getReadPermission(HeartRateRecord::class),
            HealthPermission.getReadPermission(RestingHeartRateRecord::class),
        )
    }

    @PluginMethod
    fun getStatus(call: PluginCall) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            call.resolve(statusPayload("unsupported", "none", emptySet()))
            return
        }
        when (HealthConnectClient.getSdkStatus(context)) {
            HealthConnectClient.SDK_UNAVAILABLE -> {
                call.resolve(statusPayload("unsupported", "none", emptySet()))
                return
            }
            HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> {
                call.resolve(statusPayload("install_required", "none", emptySet()))
                return
            }
        }

        scope.launch {
            try {
                val client = HealthConnectClient.getOrCreate(context)
                val granted = client.permissionController.getGrantedPermissions()
                    .intersect(requiredPermissions)
                if (granted.isEmpty()) {
                    call.resolve(statusPayload("permission_required", "none", emptySet()))
                } else {
                    call.resolve(statusPayload("available", "health_connect", granted))
                }
            } catch (_: SecurityException) {
                call.resolve(statusPayload("permission_required", "none", emptySet()))
            } catch (_: Exception) {
                call.resolve(statusPayload("unsupported", "none", emptySet()))
            }
        }
    }

    @PluginMethod
    override fun requestPermissions(call: PluginCall) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            call.resolve(statusPayload("unsupported", "none", emptySet()))
            return
        }
        when (HealthConnectClient.getSdkStatus(context)) {
            HealthConnectClient.SDK_UNAVAILABLE -> {
                call.resolve(statusPayload("unsupported", "none", emptySet()))
                return
            }
            HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> {
                call.resolve(statusPayload("install_required", "none", emptySet()))
                return
            }
        }

        scope.launch {
            try {
                val client = HealthConnectClient.getOrCreate(context)
                val granted = client.permissionController.getGrantedPermissions()
                    .intersect(requiredPermissions)
                if (granted.containsAll(requiredPermissions)) {
                    call.resolve(statusPayload("available", "health_connect", granted))
                    return@launch
                }
                val contract = PermissionController.createRequestPermissionResultContract()
                val intent = contract.createIntent(context, requiredPermissions)
                startActivityForResult(call, intent, "onPermissionsResult")
            } catch (_: Exception) {
                call.resolve(statusPayload("unsupported", "none", emptySet()))
            }
        }
    }

    @ActivityCallback
    fun onPermissionsResult(call: PluginCall?, @Suppress("UNUSED_PARAMETER") result: ActivityResult) {
        if (call == null) return
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            call.resolve(statusPayload("unsupported", "none", emptySet()))
            return
        }
        scope.launch {
            try {
                val client = HealthConnectClient.getOrCreate(context)
                val granted = client.permissionController.getGrantedPermissions()
                    .intersect(requiredPermissions)
                if (granted.isEmpty()) {
                    call.resolve(statusPayload("permission_required", "none", emptySet()))
                } else {
                    call.resolve(statusPayload("available", "health_connect", granted))
                }
            } catch (_: Exception) {
                call.resolve(statusPayload("permission_required", "none", emptySet()))
            }
        }
    }

    @PluginMethod
    fun readRawTelemetry(call: PluginCall) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            call.resolve(emptyReadPayload("unsupported"))
            return
        }
        when (HealthConnectClient.getSdkStatus(context)) {
            HealthConnectClient.SDK_UNAVAILABLE -> {
                call.resolve(emptyReadPayload("unsupported"))
                return
            }
            HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> {
                call.resolve(emptyReadPayload("install_required"))
                return
            }
        }

        val fromMs = readEpochMs(call, "fromMs")
        val toMs = readEpochMs(call, "toMs")
        if (fromMs == null || toMs == null || toMs < fromMs) {
            call.reject("Invalid time window.")
            return
        }

        scope.launch {
            try {
                val client = HealthConnectClient.getOrCreate(context)
                val granted = client.permissionController.getGrantedPermissions()
                    .intersect(requiredPermissions)
                if (granted.isEmpty()) {
                    call.resolve(emptyReadPayload("permission_required"))
                    return@launch
                }

                val payload = readHealthConnectWindow(
                    client = client,
                    granted = granted,
                    fromMs = fromMs,
                    toMs = toMs,
                )
                call.resolve(payload)
            } catch (_: SecurityException) {
                call.resolve(emptyReadPayload("permission_required"))
            } catch (_: Exception) {
                call.reject("Unable to read Health Connect telemetry.")
            }
        }
    }

    @PluginMethod
    fun scheduleBackgroundSync(call: PluginCall) {
        try {
            HealthTelemetrySyncWorker.schedule(context)
            call.resolve(JSObject().put("scheduled", true))
        } catch (_: Exception) {
            call.resolve(JSObject().put("scheduled", false))
        }
    }

    @PluginMethod
    fun cancelBackgroundSync(call: PluginCall) {
        try {
            HealthTelemetrySyncWorker.cancel(context)
            call.resolve(JSObject().put("cancelled", true))
        } catch (_: Exception) {
            call.resolve(JSObject().put("cancelled", false))
        }
    }

    @PluginMethod
    fun consumeCachedTelemetry(call: PluginCall) {
        val raw = HealthTelemetrySyncWorker.consumeCached(context)
        if (raw == null) {
            call.resolve(JSObject().put("hasCached", false))
            return
        }
        try {
            val payload = JSObject(raw)
            payload.put("hasCached", true)
            call.resolve(payload)
        } catch (_: Exception) {
            call.resolve(JSObject().put("hasCached", false))
        }
    }

    private fun readEpochMs(call: PluginCall, key: String): Long? {
        val raw = call.data.opt(key)
        return (raw as? Number)?.toLong()
    }

    private fun statusPayload(
        status: String,
        source: String,
        granted: Set<String>,
    ): JSObject {
        val list = JSArray()
        for (perm in granted.sorted()) {
            list.put(perm.substringAfterLast('.'))
        }
        return JSObject()
            .put("status", status)
            .put("source", source)
            .put("grantedPermissions", list)
    }

    private fun emptyReadPayload(status: String): JSObject =
        JSObject()
            .put("status", status)
            .put("source", "health_connect")
            .put("sleepSessions", JSArray())
            .put("stepIntervals", JSArray())
            .put("heartRateSamples", JSArray())

    override fun handleOnDestroy() {
        scope.cancel()
        super.handleOnDestroy()
    }

    companion object {
        private const val SLEEP_LOOKBACK_MS = 12L * 3_600_000L
        private val WEARABLE_PACKAGES = listOf(
            "xiaomi",
            "mi.health",
            "huami",
            "zepp",
            "garmin",
            "shealth",
            "samsung",
            "fitbit",
            "polar",
            "oura",
            "whoop",
            "withings",
            "huawei",
            "coros",
            "suunto",
            "gadgetbridge",
            "wear",
        )

        internal suspend fun readHealthConnectWindow(
            client: HealthConnectClient,
            granted: Set<String>,
            fromMs: Long,
            toMs: Long,
        ): JSObject {
            val sleepSessions = JSArray()
            val stepIntervals = JSArray()
            val heartRateSamples = JSArray()

            val startInstant = Instant.ofEpochMilli(fromMs)
            val endInstant = Instant.ofEpochMilli(toMs)
            val sleepStartInstant = Instant.ofEpochMilli(fromMs - SLEEP_LOOKBACK_MS)

            val sleepPerm = HealthPermission.getReadPermission(SleepSessionRecord::class)
            if (sleepPerm in granted) {
                readAllPages(
                    client = client,
                    recordType = SleepSessionRecord::class,
                    range = TimeRangeFilter.between(sleepStartInstant, endInstant),
                ) { record ->
                    val startMs = record.startTime.toEpochMilli()
                    val endMs = record.endTime.toEpochMilli()
                    if (endMs > startMs) {
                        val item = JSObject()
                            .put("startMs", startMs)
                            .put("endMs", endMs)
                        val sourceApp = record.metadata.dataOrigin.packageName
                        item.put("sourceApp", sourceApp)
                        item.put(
                            "wearable",
                            isWearableMetadata(record.metadata.device, sourceApp, isSleepOrHr = true),
                        )
                        formatDeviceLabel(record.metadata.device)?.let {
                            item.put("deviceLabel", it)
                        }
                        if (record.stages.isNotEmpty()) {
                            var awakenings = 0
                            var asleepMs = 0L
                            for (stage in record.stages) {
                                if (stage.stage == SleepSessionRecord.STAGE_TYPE_AWAKE) {
                                    awakenings += 1
                                } else if (stage.stage != SleepSessionRecord.STAGE_TYPE_OUT_OF_BED) {
                                    val span = stage.endTime.toEpochMilli() - stage.startTime.toEpochMilli()
                                    if (span > 0L) asleepMs += span
                                }
                            }
                            item.put("awakenings", awakenings)
                            if (asleepMs > 0L) {
                                item.put("durationMin", maxOf(1L, asleepMs / 60_000L))
                            }
                        }
                        sleepSessions.put(item)
                    }
                }
            }

            val stepsPerm = HealthPermission.getReadPermission(StepsRecord::class)
            if (stepsPerm in granted) {
                readAllPages(
                    client = client,
                    recordType = StepsRecord::class,
                    range = TimeRangeFilter.between(startInstant, endInstant),
                ) { record ->
                    val startMs = record.startTime.toEpochMilli()
                    val endMs = record.endTime.toEpochMilli()
                    if (endMs >= startMs && record.count >= 0L) {
                        val sourceApp = record.metadata.dataOrigin.packageName
                        val item = JSObject()
                            .put("startMs", startMs)
                            .put("endMs", endMs)
                            .put("steps", record.count)
                            .put("sourceApp", sourceApp)
                            .put(
                                "wearable",
                                isWearableMetadata(record.metadata.device, sourceApp, isSleepOrHr = false),
                            )
                        formatDeviceLabel(record.metadata.device)?.let {
                            item.put("deviceLabel", it)
                        }
                        stepIntervals.put(item)
                    }
                }
            }

            val hrPerm = HealthPermission.getReadPermission(HeartRateRecord::class)
            if (hrPerm in granted) {
                readAllPages(
                    client = client,
                    recordType = HeartRateRecord::class,
                    range = TimeRangeFilter.between(startInstant, endInstant),
                ) { record ->
                    val sourceApp = record.metadata.dataOrigin.packageName
                    val wearable = isWearableMetadata(record.metadata.device, sourceApp, isSleepOrHr = true)
                    val label = formatDeviceLabel(record.metadata.device)
                    for (sample in record.samples) {
                        val item = JSObject()
                            .put("atMs", sample.time.toEpochMilli())
                            .put("bpm", sample.beatsPerMinute)
                            .put("sourceApp", sourceApp)
                            .put("wearable", wearable)
                        label?.let { item.put("deviceLabel", it) }
                        heartRateSamples.put(item)
                    }
                }
            }

            val restingPerm = HealthPermission.getReadPermission(RestingHeartRateRecord::class)
            if (restingPerm in granted) {
                readAllPages(
                    client = client,
                    recordType = RestingHeartRateRecord::class,
                    range = TimeRangeFilter.between(startInstant, endInstant),
                ) { record ->
                    val sourceApp = record.metadata.dataOrigin.packageName
                    val item = JSObject()
                        .put("atMs", record.time.toEpochMilli())
                        .put("bpm", record.beatsPerMinute)
                        .put("resting", true)
                        .put("sourceApp", sourceApp)
                        .put(
                            "wearable",
                            isWearableMetadata(record.metadata.device, sourceApp, isSleepOrHr = true),
                        )
                    formatDeviceLabel(record.metadata.device)?.let {
                        item.put("deviceLabel", it)
                    }
                    heartRateSamples.put(item)
                }
            }

            return JSObject()
                .put("status", "available")
                .put("source", "health_connect")
                .put("sleepSessions", sleepSessions)
                .put("stepIntervals", stepIntervals)
                .put("heartRateSamples", heartRateSamples)
        }

        private suspend fun <T : androidx.health.connect.client.records.Record> readAllPages(
            client: HealthConnectClient,
            recordType: kotlin.reflect.KClass<T>,
            range: TimeRangeFilter,
            onRecord: (T) -> Unit,
        ) {
            var pageToken: String? = null
            do {
                val response = client.readRecords(
                    ReadRecordsRequest(
                        recordType = recordType,
                        timeRangeFilter = range,
                        pageToken = pageToken,
                    ),
                )
                for (record in response.records) {
                    onRecord(record)
                }
                pageToken = response.pageToken
            } while (pageToken != null)
        }

        private fun formatDeviceLabel(device: Device?): String? {
            if (device == null) return null
            val joined = listOfNotNull(device.manufacturer, device.model)
                .map { it.trim() }
                .filter { it.isNotEmpty() }
                .joinToString(" ")
            return joined.take(80).takeIf { it.isNotEmpty() }
        }

        private fun isWearableMetadata(
            device: Device?,
            sourceApp: String?,
            isSleepOrHr: Boolean,
        ): Boolean {
            if (device != null) {
                when (device.type) {
                    Device.TYPE_WATCH,
                    Device.TYPE_FITNESS_BAND,
                    Device.TYPE_RING,
                    Device.TYPE_CHEST_STRAP -> return true
                    Device.TYPE_PHONE -> if (!isSleepOrHr) return false
                }
            }
            if (isSleepOrHr) return true
            val pkg = sourceApp?.lowercase() ?: return false
            return WEARABLE_PACKAGES.any { pkg.contains(it) }
        }
    }
}
