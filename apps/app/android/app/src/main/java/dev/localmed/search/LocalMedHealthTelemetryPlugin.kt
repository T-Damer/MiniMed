package dev.localmed.search

import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.result.ActivityResult
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.HealthConnectFeatures
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.BloodPressureRecord
import androidx.health.connect.client.records.ExerciseSessionRecord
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
 *   - Never logs clinical values, raw telemetry samples, keys, or query payloads.
 *   - Emits Unix epoch milliseconds only; never exposes REM/Deep sleep stage breakdowns.
 *   - Detects installed wearable companion apps purely locally via manifest `<queries>` (no extra
 *     runtime permissions, never uploaded to any server).
 */
@CapacitorPlugin(name = "LocalMedHealthTelemetry")
class LocalMedHealthTelemetryPlugin : Plugin() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private val dataPermissions: Set<String> by lazy {
        setOf(
            HealthPermission.getReadPermission(SleepSessionRecord::class),
            HealthPermission.getReadPermission(StepsRecord::class),
            HealthPermission.getReadPermission(HeartRateRecord::class),
            HealthPermission.getReadPermission(RestingHeartRateRecord::class),
            HealthPermission.getReadPermission(BloodPressureRecord::class),
            HealthPermission.getReadPermission(ExerciseSessionRecord::class),
        )
    }

    private fun isBackgroundReadSupported(client: HealthConnectClient): Boolean =
        try {
            client.features.getFeatureStatus(
                HealthConnectFeatures.FEATURE_READ_HEALTH_DATA_IN_BACKGROUND,
            ) == HealthConnectFeatures.FEATURE_STATUS_AVAILABLE
        } catch (_: Exception) {
            false
        }

    private fun requestedPermissionsFor(client: HealthConnectClient): Pair<Set<String>, Boolean> {
        val bgSupported = isBackgroundReadSupported(client)
        val perms = if (bgSupported) {
            dataPermissions + HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND
        } else {
            dataPermissions
        }
        return perms to bgSupported
    }

    @PluginMethod
    fun getStatus(call: PluginCall) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            call.resolve(statusPayload("unsupported", "none", emptySet(), false, false))
            return
        }
        when (HealthConnectClient.getSdkStatus(context)) {
            HealthConnectClient.SDK_UNAVAILABLE -> {
                call.resolve(statusPayload("unsupported", "none", emptySet(), false, false))
                return
            }
            HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> {
                call.resolve(statusPayload("install_required", "none", emptySet(), false, false))
                return
            }
        }

        scope.launch {
            try {
                val client = HealthConnectClient.getOrCreate(context)
                val (requested, bgSupported) = requestedPermissionsFor(client)
                val allGranted = client.permissionController.getGrantedPermissions()
                val grantedData = allGranted.intersect(dataPermissions)
                val bgGranted = bgSupported &&
                    (HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND in allGranted)
                val grantedRelevant = allGranted.intersect(requested)
                if (grantedData.isEmpty()) {
                    call.resolve(
                        statusPayload("permission_required", "none", emptySet(), bgSupported, false),
                    )
                } else {
                    call.resolve(
                        statusPayload("available", "health_connect", grantedRelevant, bgSupported, bgGranted),
                    )
                }
            } catch (_: SecurityException) {
                call.resolve(statusPayload("permission_required", "none", emptySet(), false, false))
            } catch (_: Exception) {
                call.resolve(statusPayload("unsupported", "none", emptySet(), false, false))
            }
        }
    }

    @PluginMethod
    override fun requestPermissions(call: PluginCall) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            call.resolve(statusPayload("unsupported", "none", emptySet(), false, false))
            return
        }
        when (HealthConnectClient.getSdkStatus(context)) {
            HealthConnectClient.SDK_UNAVAILABLE -> {
                call.resolve(statusPayload("unsupported", "none", emptySet(), false, false))
                return
            }
            HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> {
                call.resolve(statusPayload("install_required", "none", emptySet(), false, false))
                return
            }
        }

        scope.launch {
            try {
                val client = HealthConnectClient.getOrCreate(context)
                val (toRequest, bgSupported) = requestedPermissionsFor(client)
                val allGranted = client.permissionController.getGrantedPermissions()
                val grantedRelevant = allGranted.intersect(toRequest)
                val bgGranted = bgSupported &&
                    (HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND in allGranted)
                if (allGranted.containsAll(toRequest)) {
                    call.resolve(
                        statusPayload("available", "health_connect", grantedRelevant, bgSupported, bgGranted),
                    )
                    return@launch
                }
                val contract = PermissionController.createRequestPermissionResultContract()
                val intent = contract.createIntent(context, toRequest)
                startActivityForResult(call, intent, "onPermissionsResult")
            } catch (_: Exception) {
                call.resolve(statusPayload("unsupported", "none", emptySet(), false, false))
            }
        }
    }

    @ActivityCallback
    fun onPermissionsResult(call: PluginCall?, @Suppress("UNUSED_PARAMETER") result: ActivityResult) {
        if (call == null) return
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            call.resolve(statusPayload("unsupported", "none", emptySet(), false, false))
            return
        }
        scope.launch {
            try {
                val client = HealthConnectClient.getOrCreate(context)
                val (requested, bgSupported) = requestedPermissionsFor(client)
                val allGranted = client.permissionController.getGrantedPermissions()
                val grantedData = allGranted.intersect(dataPermissions)
                val grantedRelevant = allGranted.intersect(requested)
                val bgGranted = bgSupported &&
                    (HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND in allGranted)
                if (grantedData.isEmpty()) {
                    call.resolve(
                        statusPayload("permission_required", "none", emptySet(), bgSupported, false),
                    )
                } else {
                    call.resolve(
                        statusPayload("available", "health_connect", grantedRelevant, bgSupported, bgGranted),
                    )
                }
            } catch (_: Exception) {
                call.resolve(statusPayload("permission_required", "none", emptySet(), false, false))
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
                    .intersect(dataPermissions)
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
    fun configureBackgroundUpload(call: PluginCall) {
        try {
            val saved = HealthTelemetryBackgroundSync.saveConfig(context, call.data)
            call.resolve(JSObject().put("configured", saved))
        } catch (_: Exception) {
            call.resolve(JSObject().put("configured", false))
        }
    }

    @PluginMethod
    fun clearBackgroundUpload(call: PluginCall) {
        try {
            HealthTelemetryBackgroundSync.clearConfig(context)
            call.resolve(JSObject().put("cleared", true))
        } catch (_: Exception) {
            call.resolve(JSObject().put("cleared", false))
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
        backgroundReadSupported: Boolean,
        backgroundReadGranted: Boolean,
    ): JSObject {
        val list = JSArray()
        for (perm in granted.sorted()) {
            list.put(perm.substringAfterLast('.'))
        }
        val detectedApps = detectInstalledWearableApps(context)
        val detectedArray = JSArray()
        for (label in detectedApps) {
            detectedArray.put(label)
        }
        val diag = HealthTelemetrySyncWorker.readDiagnostics(context)
        return JSObject()
            .put("status", status)
            .put("source", source)
            .put("grantedPermissions", list)
            .put("backgroundReadSupported", backgroundReadSupported)
            .put("backgroundReadGranted", backgroundReadGranted)
            .put("backgroundUploadConfigured", HealthTelemetryBackgroundSync.hasConfig(context))
            .put("wearableDetected", detectedApps.isNotEmpty())
            .put("detectedWearableApps", detectedArray)
            .apply {
                if (diag.status != null) put("lastBackgroundStatus", diag.status)
                if (diag.lastSyncAtMs > 0L) put("lastBackgroundSyncAtMs", diag.lastSyncAtMs)
                if (diag.lastUploadAtMs > 0L) put("lastBackgroundUploadAtMs", diag.lastUploadAtMs)
            }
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

        /** Known wearable companion apps queried via `<queries>` with zero runtime permissions. */
        private val WEARABLE_COMPANION_APPS = listOf(
            "com.mi.health" to "Mi Fitness",
            "com.xiaomi.hm.health" to "Zepp Life",
            "com.huami.watch.hmwatchmanager" to "Zepp",
            "com.samsung.android.app.watchmanager" to "Galaxy Wearable",
            "com.sec.android.app.shealth" to "Samsung Health",
            "com.garmin.android.apps.connectmobile" to "Garmin Connect",
            "com.huawei.health" to "Huawei Health",
            "com.fitbit.FitbitMobile" to "Fitbit",
            "fi.polar.polarflow" to "Polar Flow",
            "com.ouraring.oura" to "Oura",
            "com.whoop.android" to "WHOOP",
            "com.withings.wiscale2" to "Withings",
            "com.yf.smart.coros" to "COROS",
            "com.stt.android.suunto" to "Suunto",
            "nodomain.freeyourgadget.gadgetbridge" to "Gadgetbridge",
            "com.google.android.wearable.app" to "Wear OS",
            "com.google.android.apps.wear.companion" to "Pixel Watch",
        )

        internal fun detectInstalledWearableApps(context: Context): List<String> {
            val pm = context.packageManager
            val found = mutableListOf<String>()
            for ((pkg, label) in WEARABLE_COMPANION_APPS) {
                val installed = try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                        pm.getPackageInfo(pkg, PackageManager.PackageInfoFlags.of(0))
                    } else {
                        @Suppress("DEPRECATION")
                        pm.getPackageInfo(pkg, 0)
                    }
                    true
                } catch (_: Exception) {
                    false
                }
                if (installed && label !in found) {
                    found.add(label)
                }
            }
            return found
        }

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

            val workouts = JSArray()
            val exercisePerm = HealthPermission.getReadPermission(ExerciseSessionRecord::class)
            if (exercisePerm in granted) {
                readAllPages(
                    client = client,
                    recordType = ExerciseSessionRecord::class,
                    range = TimeRangeFilter.between(startInstant, endInstant),
                ) { record ->
                    val sMs = record.startTime.toEpochMilli()
                    val eMs = record.endTime.toEpochMilli()
                    if (eMs > sMs) {
                        workouts.put(
                            JSObject()
                                .put("startMs", sMs)
                                .put("endMs", eMs)
                                .put("sourceApp", record.metadata.dataOrigin.packageName),
                        )
                    }
                }
            }

            val bloodPressureSamples = JSArray()
            val bpPerm = HealthPermission.getReadPermission(BloodPressureRecord::class)
            if (bpPerm in granted) {
                readAllPages(
                    client = client,
                    recordType = BloodPressureRecord::class,
                    range = TimeRangeFilter.between(startInstant, endInstant),
                ) { record ->
                    val sys = record.systolic.inMillimetersOfMercury
                    val dia = record.diastolic.inMillimetersOfMercury
                    if (sys in 50.0..280.0 && dia in 30.0..200.0 && dia < sys) {
                        bloodPressureSamples.put(
                            JSObject()
                                .put("atMs", record.time.toEpochMilli())
                                .put("systolic", sys.toInt())
                                .put("diastolic", dia.toInt())
                                .put("sourceApp", record.metadata.dataOrigin.packageName),
                        )
                    }
                }
            }

            return JSObject()
                .put("status", "available")
                .put("source", "health_connect")
                .put("sleepSessions", sleepSessions)
                .put("stepIntervals", stepIntervals)
                .put("heartRateSamples", heartRateSamples)
                .put("workouts", workouts)
                .put("bloodPressureSamples", bloodPressureSamples)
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
