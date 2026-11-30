package dev.localmed.search

import android.content.Context
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.nio.charset.StandardCharsets
import java.security.KeyFactory
import java.security.MessageDigest
import java.security.PrivateKey
import java.security.SecureRandom
import java.security.Signature
import java.security.spec.PKCS8EncodedKeySpec
import java.util.TimeZone
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec
import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.roundToLong
import org.json.JSONArray
import org.json.JSONObject

/**
 * Pure aggregation + E2EE sealing + relay upload for closed-app background telemetry delivery.
 *
 * Wire-compatible with `@localmed/diary-sync` (`sealRecord`: AES-256-GCM with AAD binding +
 * ECDSA P-256 SHA-256 IEEE P1363 64-byte signature) and `@localmed/contracts`
 * (`PassiveDailySummarySchema`, record id `pd-<dayStartMs>`).
 *
 * Privacy invariants:
 *   - Never logs clinical values, tokens, private keys, or patient identifiers.
 *   - Credentials live only in app-private `MODE_PRIVATE` SharedPreferences excluded from cloud
 *     backup, and are wiped immediately on consent revocation or 401/410 from the relay.
 */
object HealthTelemetryBackgroundSync {
    const val CONFIG_PREFS_NAME = "LocalMedHealthTelemetryBgConfig"
    private const val KEY_CONFIG_JSON = "bg_upload_config_json"

    private const val MIN_UNIX_MS = 946_684_800_000L
    private const val MAX_UNIX_MS = 4_102_444_800_000L
    private const val MS_PER_DAY = 86_400_000L
    private const val MS_PER_MINUTE = 60_000L
    private const val NIGHT_WINDOW_MS = 5L * 3_600_000L
    private const val SLEEP_MERGE_GAP_MS = 90L * MS_PER_MINUTE
    private const val MIN_MAIN_SLEEP_MIN = 60
    private const val MAX_DAILY_STEPS = 200_000
    private const val MAX_NIGHT_STEPS = 50_000
    private const val MAX_ACTIVE_MINUTES = 1440
    private const val MAX_AWAKENINGS = 200
    private const val PHONE_COVERAGE_FULL_MS = 8L * 3_600_000L
    private const val CONNECT_TIMEOUT_MS = 15_000
    private const val READ_TIMEOUT_MS = 20_000

    private val WEARABLE_TOKENS = listOf(
        "mi fitness",
        "xiaomi",
        "mi.health",
        "zepp",
        "amazfit",
        "huami",
        "garmin",
        "samsung health",
        "shealth",
        "samsung",
        "watch",
        "fitbit",
        "polar",
        "oura",
        "whoop",
        "withings",
        "huawei",
        "coros",
        "suunto",
        "gadgetbridge",
        "wearos",
        "wear",
        "mi band",
    )

    private val B64_URL_CHARS =
        "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_".toCharArray()

    data class BackgroundUploadConfig(
        val apiBase: String,
        val patientId: String,
        val deviceId: String,
        val token: String,
        val epoch: Int,
        val dataKey: String,
        val signKeyPkcs8: String,
        val cursor: Long,
        val revs: MutableMap<String, Int>,
        val uploadedHashes: MutableMap<String, String>,
    )

    sealed class UploadOutcome {
        data class Uploaded(val count: Int) : UploadOutcome()
        object NoConfig : UploadOutcome()
        object NothingChanged : UploadOutcome()
        object AuthExpired : UploadOutcome()
        object EpochRotated : UploadOutcome()
        object RetryableError : UploadOutcome()
    }

    data class DailySummaryRecord(
        val recordId: String,
        val dayStartMs: Long,
        val contentHash: String,
        val summaryJson: JSONObject,
    )

    fun saveConfig(context: Context, raw: JSONObject): Boolean {
        val apiBase = raw.optString("apiBase", "").trim().trimEnd('/')
        val patientId = raw.optString("patientId", "").trim()
        val deviceId = raw.optString("deviceId", "").trim()
        val token = raw.optString("token", "").trim()
        val epoch = raw.optInt("epoch", 0)
        val dataKey = raw.optString("dataKey", "").trim()
        val signKeyPkcs8 = raw.optString("signKeyPkcs8", "").trim()
        if (!isAllowedApiBase(apiBase) ||
            patientId.isEmpty() ||
            deviceId.isEmpty() ||
            token.isEmpty() ||
            epoch < 1 ||
            dataKey.isEmpty() ||
            signKeyPkcs8.isEmpty()
        ) {
            return false
        }

        // Preserve any hashes/revs already known by the worker for the same patientId + deviceId.
        val existing = loadConfig(context)
        val mergedRevs = mutableMapOf<String, Int>()
        val mergedHashes = mutableMapOf<String, String>()
        if (existing != null &&
            existing.patientId == patientId &&
            existing.deviceId == deviceId
        ) {
            mergedRevs.putAll(existing.revs)
            mergedHashes.putAll(existing.uploadedHashes)
        }

        val incomingRevs = raw.optJSONObject("revs")
        if (incomingRevs != null) {
            val keys = incomingRevs.keys()
            while (keys.hasNext()) {
                val key = keys.next()
                val rev = incomingRevs.optInt(key, 0)
                if (rev > (mergedRevs[key] ?: 0)) {
                    mergedRevs[key] = rev
                }
            }
        }

        val incomingCursor = raw.optLong("cursor", 0L)
        val mergedCursor = if (existing != null && existing.patientId == patientId) {
            max(existing.cursor, incomingCursor)
        } else {
            incomingCursor
        }

        val config = BackgroundUploadConfig(
            apiBase = apiBase,
            patientId = patientId,
            deviceId = deviceId,
            token = token,
            epoch = epoch,
            dataKey = dataKey,
            signKeyPkcs8 = signKeyPkcs8,
            cursor = mergedCursor,
            revs = mergedRevs,
            uploadedHashes = mergedHashes,
        )
        persistConfig(context, config)
        return true
    }

    fun clearConfig(context: Context) {
        context
            .getSharedPreferences(CONFIG_PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .remove(KEY_CONFIG_JSON)
            .apply()
    }

    fun hasConfig(context: Context): Boolean = loadConfig(context) != null

    fun loadConfig(context: Context): BackgroundUploadConfig? {
        val rawStr = context
            .getSharedPreferences(CONFIG_PREFS_NAME, Context.MODE_PRIVATE)
            .getString(KEY_CONFIG_JSON, null)
            ?: return null
        return try {
            val obj = JSONObject(rawStr)
            val apiBase = obj.optString("apiBase", "")
            val patientId = obj.optString("patientId", "")
            val deviceId = obj.optString("deviceId", "")
            val token = obj.optString("token", "")
            val epoch = obj.optInt("epoch", 0)
            val dataKey = obj.optString("dataKey", "")
            val signKeyPkcs8 = obj.optString("signKeyPkcs8", "")
            if (!isAllowedApiBase(apiBase) ||
                patientId.isEmpty() ||
                deviceId.isEmpty() ||
                token.isEmpty() ||
                epoch < 1 ||
                dataKey.isEmpty() ||
                signKeyPkcs8.isEmpty()
            ) {
                return null
            }
            val revs = mutableMapOf<String, Int>()
            obj.optJSONObject("revs")?.let { revObj ->
                val keys = revObj.keys()
                while (keys.hasNext()) {
                    val key = keys.next()
                    val v = revObj.optInt(key, 0)
                    if (v > 0) revs[key] = v
                }
            }
            val hashes = mutableMapOf<String, String>()
            obj.optJSONObject("uploadedHashes")?.let { hashObj ->
                val keys = hashObj.keys()
                while (keys.hasNext()) {
                    val key = keys.next()
                    val v = hashObj.optString(key, "")
                    if (v.isNotEmpty()) hashes[key] = v
                }
            }
            BackgroundUploadConfig(
                apiBase = apiBase,
                patientId = patientId,
                deviceId = deviceId,
                token = token,
                epoch = epoch,
                dataKey = dataKey,
                signKeyPkcs8 = signKeyPkcs8,
                cursor = obj.optLong("cursor", 0L),
                revs = revs,
                uploadedHashes = hashes,
            )
        } catch (_: Exception) {
            null
        }
    }

    private fun persistConfig(context: Context, config: BackgroundUploadConfig) {
        val revsObj = JSONObject()
        for ((k, v) in config.revs) revsObj.put(k, v)
        val hashesObj = JSONObject()
        // Keep at most 45 most-recent daily hashes to keep SharedPreferences tiny.
        for ((k, v) in config.uploadedHashes.entries.sortedBy { it.key }.takeLast(45)) {
            hashesObj.put(k, v)
        }
        val obj = JSONObject()
            .put("apiBase", config.apiBase)
            .put("patientId", config.patientId)
            .put("deviceId", config.deviceId)
            .put("token", config.token)
            .put("epoch", config.epoch)
            .put("dataKey", config.dataKey)
            .put("signKeyPkcs8", config.signKeyPkcs8)
            .put("cursor", config.cursor)
            .put("revs", revsObj)
            .put("uploadedHashes", hashesObj)
        context
            .getSharedPreferences(CONFIG_PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_CONFIG_JSON, obj.toString())
            .apply()
    }

    private fun isAllowedApiBase(base: String): Boolean = base.startsWith("https://")

    fun uploadFromRawPayload(
        context: Context,
        rawPayload: JSONObject,
        fromMs: Long,
        toMs: Long,
        nowMs: Long,
    ): UploadOutcome {
        val config = loadConfig(context) ?: return UploadOutcome.NoConfig
        val tzOffsetMin = (TimeZone.getDefault().getOffset(nowMs) / MS_PER_MINUTE.toInt())
            .coerceIn(-720, 840)
        val summaries = aggregateRawPayloadToDailySummaries(
            raw = rawPayload,
            fromMs = fromMs,
            toMs = toMs,
            tzOffsetMin = tzOffsetMin,
            nowMs = nowMs,
        )
        val changed = summaries.filter { config.uploadedHashes[it.recordId] != it.contentHash }
        if (changed.isEmpty()) return UploadOutcome.NothingChanged

        val dataKeyBytes = try {
            base64UrlDecode(config.dataKey)
        } catch (_: Exception) {
            return UploadOutcome.RetryableError
        }
        val signKey = try {
            importEcPrivateKeyPkcs8(base64UrlDecode(config.signKeyPkcs8))
        } catch (_: Exception) {
            return UploadOutcome.RetryableError
        }

        val author = "p:${config.deviceId}"
        var currentCursor = config.cursor

        for (attempt in 0..1) {
            val envelopes = JSONArray()
            val plannedRevs = mutableMapOf<String, Int>()
            for (record in changed) {
                val nextRev = (config.revs[record.recordId] ?: 0) + 1
                plannedRevs[record.recordId] = nextRev
                val payload = JSONObject()
                    .put("kind", "passive_daily")
                    .put("summary", record.summaryJson)
                val envelope = sealRecord(
                    patientId = config.patientId,
                    id = record.recordId,
                    rev = nextRev,
                    epoch = config.epoch,
                    author = author,
                    payloadJson = payload.toString(),
                    dataKeyBytes = dataKeyBytes,
                    signKey = signKey,
                )
                envelopes.put(envelope)
            }

            val postBody = JSONObject().put("records", envelopes).toString()
            val status = httpPostJson(
                url = "${config.apiBase}/api/patients/${config.patientId}/records",
                token = config.token,
                body = postBody,
            )

            when {
                status in 200..299 -> {
                    for ((id, rev) in plannedRevs) {
                        config.revs[id] = rev
                    }
                    for (record in changed) {
                        config.uploadedHashes[record.recordId] = record.contentHash
                    }
                    persistConfig(context, config.copy(cursor = currentCursor))
                    return UploadOutcome.Uploaded(changed.size)
                }
                status == 401 || status == 410 -> {
                    clearConfig(context)
                    return UploadOutcome.AuthExpired
                }
                status == 409 && attempt == 0 -> {
                    // Refresh record revs & check whether epoch rotated on server.
                    val syncInfo = pullServerRevisionMeta(
                        apiBase = config.apiBase,
                        patientId = config.patientId,
                        token = config.token,
                        afterCursor = currentCursor,
                    ) ?: return UploadOutcome.RetryableError
                    if (syncInfo.maxEpoch > config.epoch) {
                        return UploadOutcome.EpochRotated
                    }
                    for ((id, rev) in syncInfo.revs) {
                        if (rev > (config.revs[id] ?: 0)) {
                            config.revs[id] = rev
                        }
                    }
                    currentCursor = max(currentCursor, syncInfo.lastCursor)
                    persistConfig(context, config.copy(cursor = currentCursor))
                }
                else -> return UploadOutcome.RetryableError
            }
        }
        return UploadOutcome.RetryableError
    }

    private data class ServerRevisionMeta(
        val lastCursor: Long,
        val maxEpoch: Int,
        val revs: Map<String, Int>,
    )

    private fun pullServerRevisionMeta(
        apiBase: String,
        patientId: String,
        token: String,
        afterCursor: Long,
    ): ServerRevisionMeta? {
        var cursor = afterCursor
        var maxEpoch = 0
        val revs = mutableMapOf<String, Int>()
        var pages = 0
        while (pages < 20) {
            pages += 1
            val resp = httpGetJson(
                url = "$apiBase/api/patients/$patientId/records?after=$cursor",
                token = token,
            ) ?: return null
            if (resp.first !in 200..299) return null
            val obj = try {
                JSONObject(resp.second)
            } catch (_: Exception) {
                return null
            }
            val records = obj.optJSONArray("records") ?: JSONArray()
            for (i in 0 until records.length()) {
                val rec = records.optJSONObject(i) ?: continue
                val id = rec.optString("id", "")
                val rev = rec.optInt("rev", 0)
                val epoch = rec.optInt("epoch", 0)
                if (epoch > maxEpoch) maxEpoch = epoch
                if (id.isNotEmpty() && rev > (revs[id] ?: 0)) {
                    revs[id] = rev
                }
            }
            cursor = max(cursor, obj.optLong("last", cursor))
            if (!obj.optBoolean("more", false)) break
        }
        return ServerRevisionMeta(lastCursor = cursor, maxEpoch = maxEpoch, revs = revs)
    }

    private fun httpPostJson(url: String, token: String, body: String): Int {
        var conn: HttpURLConnection? = null
        return try {
            conn = (URL(url).openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = CONNECT_TIMEOUT_MS
                readTimeout = READ_TIMEOUT_MS
                doOutput = true
                useCaches = false
                setRequestProperty("Content-Type", "application/json")
                setRequestProperty("Authorization", "Bearer $token")
            }
            val bytes = body.toByteArray(StandardCharsets.UTF_8)
            conn.setFixedLengthStreamingMode(bytes.size)
            conn.outputStream.use { it.write(bytes) }
            conn.responseCode
        } catch (_: Exception) {
            0
        } finally {
            conn?.disconnect()
        }
    }

    private fun httpGetJson(url: String, token: String): Pair<Int, String>? {
        var conn: HttpURLConnection? = null
        return try {
            conn = (URL(url).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = CONNECT_TIMEOUT_MS
                readTimeout = READ_TIMEOUT_MS
                useCaches = false
                setRequestProperty("Authorization", "Bearer $token")
            }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val text = if (stream != null) {
                BufferedReader(InputStreamReader(stream, StandardCharsets.UTF_8)).use { it.readText() }
            } else {
                ""
            }
            code to text
        } catch (_: Exception) {
            null
        } finally {
            conn?.disconnect()
        }
    }

    // --- E2EE Record Sealing (wire-compatible with @localmed/diary-sync) -------------------------

    fun importEcPrivateKeyPkcs8(pkcs8Bytes: ByteArray): PrivateKey =
        KeyFactory.getInstance("EC").generatePrivate(PKCS8EncodedKeySpec(pkcs8Bytes))

    fun sealRecordParts(
        patientId: String,
        id: String,
        rev: Int,
        epoch: Int,
        author: String,
        payloadJson: String,
        dataKeyBytes: ByteArray,
        signKey: PrivateKey,
    ): Pair<String, String> {
        val bindingStr = "$patientId|$id|$rev|$epoch|$author"
        val bindingBytes = bindingStr.toByteArray(StandardCharsets.UTF_8)
        val iv = ByteArray(12)
        SecureRandom().nextBytes(iv)

        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(
            Cipher.ENCRYPT_MODE,
            SecretKeySpec(dataKeyBytes, "AES"),
            GCMParameterSpec(128, iv),
        )
        cipher.updateAAD(bindingBytes)
        val ciphertext = cipher.doFinal(payloadJson.toByteArray(StandardCharsets.UTF_8))
        val body = "${base64UrlEncode(iv)}.${base64UrlEncode(ciphertext)}"

        val sigInput = "$bindingStr|$body".toByteArray(StandardCharsets.UTF_8)
        val signer = Signature.getInstance("SHA256withECDSA")
        signer.initSign(signKey)
        signer.update(sigInput)
        val derSig = signer.sign()
        val p1363Sig = derToP1363(derSig, 32)
        return body to base64UrlEncode(p1363Sig)
    }

    fun sealRecord(
        patientId: String,
        id: String,
        rev: Int,
        epoch: Int,
        author: String,
        payloadJson: String,
        dataKeyBytes: ByteArray,
        signKey: PrivateKey,
    ): JSONObject {
        val (body, sig) = sealRecordParts(
            patientId = patientId,
            id = id,
            rev = rev,
            epoch = epoch,
            author = author,
            payloadJson = payloadJson,
            dataKeyBytes = dataKeyBytes,
            signKey = signKey,
        )
        return JSONObject()
            .put("id", id)
            .put("rev", rev)
            .put("epoch", epoch)
            .put("author", author)
            .put("body", body)
            .put("sig", sig)
    }

    /** Converts an ASN.1 DER ECDSA signature (`SEQUENCE { INTEGER r, INTEGER s }`) to IEEE P1363 `r || s`. */
    fun derToP1363(der: ByteArray, componentLen: Int = 32): ByteArray {
        require(der.size >= 8 && der[0] == 0x30.toByte()) { "Invalid DER ECDSA signature" }
        var offset = 2
        if ((der[1].toInt() and 0x80) != 0) {
            val lenBytes = der[1].toInt() and 0x7F
            offset = 2 + lenBytes
        }
        require(offset < der.size && der[offset] == 0x02.toByte()) { "Missing r INTEGER" }
        val rLen = der[offset + 1].toInt() and 0xFF
        val rStart = offset + 2
        val rEnd = rStart + rLen
        require(rEnd + 2 <= der.size && der[rEnd] == 0x02.toByte()) { "Missing s INTEGER" }
        val sLen = der[rEnd + 1].toInt() and 0xFF
        val sStart = rEnd + 2
        val sEnd = sStart + sLen
        require(sEnd <= der.size) { "Truncated s INTEGER" }

        val out = ByteArray(componentLen * 2)
        copyUnsignedInteger(der, rStart, rLen, out, 0, componentLen)
        copyUnsignedInteger(der, sStart, sLen, out, componentLen, componentLen)
        return out
    }

    private fun copyUnsignedInteger(
        src: ByteArray,
        srcOffset: Int,
        srcLen: Int,
        dst: ByteArray,
        dstOffset: Int,
        componentLen: Int,
    ) {
        var start = srcOffset
        var len = srcLen
        while (len > 0 && src[start] == 0.toByte()) {
            start += 1
            len -= 1
        }
        require(len <= componentLen) { "ECDSA integer exceeds component size" }
        System.arraycopy(src, start, dst, dstOffset + (componentLen - len), len)
    }

    fun base64UrlEncode(bytes: ByteArray): String {
        val sb = StringBuilder(((bytes.size + 2) / 3) * 4)
        var i = 0
        while (i < bytes.size) {
            val b0 = bytes[i].toInt() and 0xFF
            val has1 = i + 1 < bytes.size
            val has2 = i + 2 < bytes.size
            val b1 = if (has1) bytes[i + 1].toInt() and 0xFF else 0
            val b2 = if (has2) bytes[i + 2].toInt() and 0xFF else 0
            sb.append(B64_URL_CHARS[b0 ushr 2])
            sb.append(B64_URL_CHARS[((b0 and 0x03) shl 4) or (b1 ushr 4)])
            if (has1) sb.append(B64_URL_CHARS[((b1 and 0x0F) shl 2) or (b2 ushr 6)])
            if (has2) sb.append(B64_URL_CHARS[b2 and 0x3F])
            i += 3
        }
        return sb.toString()
    }

    fun base64UrlDecode(text: String): ByteArray {
        val clean = text.trimEnd('=')
        val out = ByteArray((clean.length * 3) / 4)
        var outIdx = 0
        var buf = 0
        var bits = 0
        for (ch in clean) {
            val v = when (ch) {
                in 'A'..'Z' -> ch.code - 'A'.code
                in 'a'..'z' -> ch.code - 'a'.code + 26
                in '0'..'9' -> ch.code - '0'.code + 52
                '-', '+' -> 62
                '_', '/' -> 63
                else -> throw IllegalArgumentException("Invalid base64url char")
            }
            buf = (buf shl 6) or v
            bits += 6
            if (bits >= 8) {
                bits -= 8
                out[outIdx++] = ((buf ushr bits) and 0xFF).toByte()
            }
        }
        return if (outIdx == out.size) out else out.copyOf(outIdx)
    }

    // --- Pure Daily Telemetry Aggregator (mirrors health-plugin.ts invariants) -------------------

    private data class SleepFragment(
        val startMs: Long,
        val endMs: Long,
        val durationMin: Int?,
        val awakenings: Int?,
        val sourceApp: String?,
        val wearable: Boolean?,
        val deviceLabel: String?,
    )

    private data class MergedSleep(
        val onsetMs: Long,
        val wakeMs: Long,
        val durationMin: Int,
        val inBedMin: Int,
        val awakenings: Int?,
        val wearable: Boolean,
        val deviceLabel: String?,
    )

    private data class ActivityBucket(
        var stepsSum: Double = 0.0,
        var nightStepsSum: Double = 0.0,
        var activeMinSum: Double = 0.0,
        var hasActiveMinutes: Boolean = false,
        val coveredIntervals: MutableList<Pair<Long, Long>> = mutableListOf(),
        var wearable: Boolean = false,
        var deviceLabel: String? = null,
    )

    private data class HrSample(
        val index: Int,
        val atMs: Long,
        val bpm: Double,
        val duringSleep: Boolean?,
        val resting: Boolean?,
        val wearable: Boolean,
        val deviceLabel: String?,
    )

    fun localDayStartMs(atMs: Long, tzOffsetMin: Int): Long {
        val offsetMs = tzOffsetMin.toLong() * MS_PER_MINUTE
        val shifted = Math.floorDiv(atMs + offsetMs, MS_PER_DAY) * MS_PER_DAY
        return shifted - offsetMs
    }

    private fun isValidUnixMs(value: Long): Boolean = value in MIN_UNIX_MS..MAX_UNIX_MS

    private fun isKnownWearableText(value: String?): Boolean {
        if (value.isNullOrBlank()) return false
        val lower = value.lowercase()
        return WEARABLE_TOKENS.any { lower.contains(it) }
    }

    private fun cleanDeviceLabel(value: String?): String? {
        val trimmed = value?.trim() ?: return null
        return if (trimmed.isEmpty()) null else trimmed.take(80)
    }

    private fun round1(v: Double): Double = (v * 10.0).roundToLong() / 10.0
    private fun round2(v: Double): Double = (v * 100.0).roundToLong() / 100.0

    fun aggregateRawPayloadToDailySummaries(
        raw: JSONObject,
        fromMs: Long,
        toMs: Long,
        tzOffsetMin: Int,
        nowMs: Long,
    ): List<DailySummaryRecord> {
        val clampedTz = tzOffsetMin.coerceIn(-720, 840)
        if (!isValidUnixMs(fromMs) || !isValidUnixMs(toMs) || toMs < fromMs) return emptyList()
        val capturedAtMs = nowMs.coerceIn(MIN_UNIX_MS, MAX_UNIX_MS)
        val source = raw.optString("source", "health_connect").ifBlank { "health_connect" }

        val startDayMs = localDayStartMs(fromMs, clampedTz)
        val endBoundMs = if (toMs > fromMs) toMs - 1L else toMs
        val endDayMs = localDayStartMs(endBoundMs, clampedTz)

        val candidateDays = sortedSetOf<Long>()

        // 1. Sleep sessions merged within 90m gap and attributed to local wake day.
        val sleepArr = raw.optJSONArray("sleepSessions") ?: JSONArray()
        val sleepFragments = mutableListOf<SleepFragment>()
        for (i in 0 until sleepArr.length()) {
            val item = sleepArr.optJSONObject(i) ?: continue
            val sMs = item.optLong("startMs", -1L)
            val eMs = item.optLong("endMs", -1L)
            if (!isValidUnixMs(sMs) || !isValidUnixMs(eMs) || eMs <= sMs) continue
            val dur = if (item.has("durationMin") && !item.isNull("durationMin")) {
                max(1, item.optDouble("durationMin").roundToInt())
            } else {
                null
            }
            val awak = if (item.has("awakenings") && !item.isNull("awakenings")) {
                max(0, item.optDouble("awakenings").roundToInt())
            } else {
                null
            }
            val wearable = if (item.has("wearable") && !item.isNull("wearable")) {
                item.optBoolean("wearable")
            } else {
                null
            }
            sleepFragments.add(
                SleepFragment(
                    startMs = sMs,
                    endMs = eMs,
                    durationMin = dur,
                    awakenings = awak,
                    sourceApp = item.optString("sourceApp", "").ifBlank { null },
                    wearable = wearable,
                    deviceLabel = cleanDeviceLabel(item.optString("deviceLabel", "")),
                ),
            )
        }
        sleepFragments.sortWith(compareBy<SleepFragment> { it.startMs }.thenBy { it.endMs })
        val clusters = mutableListOf<MutableList<SleepFragment>>()
        for (frag in sleepFragments) {
            val last = clusters.lastOrNull()
            if (last == null) {
                clusters.add(mutableListOf(frag))
            } else {
                val maxEnd = last.maxOf { it.endMs }
                if (frag.startMs - maxEnd <= SLEEP_MERGE_GAP_MS) {
                    last.add(frag)
                } else {
                    clusters.add(mutableListOf(frag))
                }
            }
        }
        val mergedSleep = clusters.map { buildMergedSleep(it) }
        val sleepByDay = mutableMapOf<Long, MutableList<MergedSleep>>()
        for (period in mergedSleep) {
            val wakeDay = localDayStartMs(period.wakeMs, clampedTz)
            if (wakeDay in startDayMs..endDayMs) {
                sleepByDay.getOrPut(wakeDay) { mutableListOf() }.add(period)
            }
        }
        val selectedSleep = mutableMapOf<Long, MergedSleep>()
        for ((dayMs, periods) in sleepByDay) {
            val best = selectMainSleepForDay(periods, dayMs)
            if (best != null) {
                selectedSleep[dayMs] = best
                candidateDays.add(dayMs)
            }
        }

        // 2. Step intervals split across local midnight.
        val activityByDay = mutableMapOf<Long, ActivityBucket>()
        val stepArr = raw.optJSONArray("stepIntervals") ?: JSONArray()
        for (i in 0 until stepArr.length()) {
            val item = stepArr.optJSONObject(i) ?: continue
            val sMs = item.optLong("startMs", -1L)
            val eMs = item.optLong("endMs", -1L)
            val steps = item.optDouble("steps", -1.0)
            if (!isValidUnixMs(sMs) || !isValidUnixMs(eMs) || eMs < sMs || !steps.isFinite() || steps < 0.0) {
                continue
            }
            val sourceApp = item.optString("sourceApp", "").ifBlank { null }
            val label = cleanDeviceLabel(item.optString("deviceLabel", ""))
            val isWearable = (item.has("wearable") && item.optBoolean("wearable")) ||
                isKnownWearableText(sourceApp) ||
                isKnownWearableText(label)
            val hasActive = item.has("activeMinutes") && !item.isNull("activeMinutes") &&
                item.optDouble("activeMinutes").isFinite()
            val activeMin = if (hasActive) max(0.0, item.optDouble("activeMinutes")) else 0.0

            val firstDay = localDayStartMs(sMs, clampedTz)
            val lastBound = if (eMs > sMs) eMs - 1L else eMs
            val lastDay = localDayStartMs(lastBound, clampedTz)
            val totalSpan = eMs - sMs

            var dayMs = firstDay
            while (dayMs <= lastDay) {
                if (dayMs in startDayMs..endDayMs) {
                    val dayEndMs = dayMs + MS_PER_DAY
                    val overlapStart = max(sMs, dayMs)
                    val overlapEnd = if (totalSpan == 0L) overlapStart else min(eMs, dayEndMs)
                    val fraction = if (totalSpan == 0L) {
                        1.0
                    } else {
                        max(0L, overlapEnd - overlapStart).toDouble() / totalSpan.toDouble()
                    }
                    if (fraction > 0.0) {
                        val bucket = activityByDay.getOrPut(dayMs) { ActivityBucket() }
                        bucket.stepsSum += steps * fraction
                        val nightEndMs = dayMs + NIGHT_WINDOW_MS
                        if (totalSpan == 0L) {
                            if (sMs in dayMs until nightEndMs) bucket.nightStepsSum += steps
                        } else {
                            val nightOverlap = max(0L, min(eMs, nightEndMs) - max(sMs, dayMs))
                            if (nightOverlap > 0L) {
                                bucket.nightStepsSum += steps * (nightOverlap.toDouble() / totalSpan.toDouble())
                            }
                        }
                        if (hasActive) {
                            bucket.hasActiveMinutes = true
                            bucket.activeMinSum += activeMin * fraction
                        }
                        if (overlapEnd > overlapStart) {
                            bucket.coveredIntervals.add(overlapStart to overlapEnd)
                        }
                        if (isWearable) bucket.wearable = true
                        if (bucket.deviceLabel == null && label != null) bucket.deviceLabel = label
                        candidateDays.add(dayMs)
                    }
                }
                dayMs += MS_PER_DAY
            }
        }

        // 3. Heart-rate samples: match sleep window first, then daytime/resting per local day.
        val hrArr = raw.optJSONArray("heartRateSamples") ?: JSONArray()
        val hrSamples = mutableListOf<HrSample>()
        for (i in 0 until hrArr.length()) {
            val item = hrArr.optJSONObject(i) ?: continue
            val atMs = item.optLong("atMs", -1L)
            val bpm = item.optDouble("bpm", Double.NaN)
            if (!isValidUnixMs(atMs) || !bpm.isFinite() || bpm < 25.0 || bpm > 220.0) continue
            val sourceApp = item.optString("sourceApp", "").ifBlank { null }
            val label = cleanDeviceLabel(item.optString("deviceLabel", ""))
            val wearableRaw = if (item.has("wearable") && !item.isNull("wearable")) {
                item.optBoolean("wearable")
            } else {
                null
            }
            val wearable = wearableRaw == true ||
                wearableRaw == null ||
                isKnownWearableText(sourceApp) ||
                isKnownWearableText(label)
            hrSamples.add(
                HrSample(
                    index = i,
                    atMs = atMs,
                    bpm = bpm,
                    duringSleep = if (item.has("duringSleep") && !item.isNull("duringSleep")) {
                        item.optBoolean("duringSleep")
                    } else {
                        null
                    },
                    resting = if (item.has("resting") && !item.isNull("resting")) {
                        item.optBoolean("resting")
                    } else {
                        null
                    },
                    wearable = wearable,
                    deviceLabel = label,
                ),
            )
        }

        val sleepHrIndices = mutableSetOf<Int>()
        val sleepHrByDay = mutableMapOf<Long, MutableList<HrSample>>()
        for ((dayMs, sleep) in selectedSleep) {
            val matched = hrSamples.filter { it.atMs in sleep.onsetMs..sleep.wakeMs }
            if (matched.isNotEmpty()) {
                sleepHrByDay.getOrPut(dayMs) { mutableListOf() }.addAll(matched)
                for (s in matched) sleepHrIndices.add(s.index)
                candidateDays.add(dayMs)
            }
        }
        val dayHrByDay = mutableMapOf<Long, MutableList<HrSample>>()
        for (sample in hrSamples) {
            val dayMs = localDayStartMs(sample.atMs, clampedTz)
            if (dayMs !in startDayMs..endDayMs) continue
            if (sample.duringSleep == true && sample.index !in sleepHrIndices) {
                sleepHrByDay.getOrPut(dayMs) { mutableListOf() }.add(sample)
                sleepHrIndices.add(sample.index)
                candidateDays.add(dayMs)
                continue
            }
            dayHrByDay.getOrPut(dayMs) { mutableListOf() }.add(sample)
            candidateDays.add(dayMs)
        }

        // 4. Assemble schema-valid PassiveDailySummary records.
        val result = mutableListOf<DailySummaryRecord>()
        for (dayMs in candidateDays) {
            val sleep = selectedSleep[dayMs]
            val activityBucket = activityByDay[dayMs]
            val sleepHrs = sleepHrByDay[dayMs].orEmpty()
            val dayHrs = dayHrByDay[dayMs].orEmpty()

            val sleepJson = sleep?.let {
                JSONObject()
                    .put("onsetMs", it.onsetMs)
                    .put("wakeMs", it.wakeMs)
                    .put("durationMin", it.durationMin)
                    .put("inBedMin", it.inBedMin)
                    .apply { if (it.awakenings != null) put("awakenings", it.awakenings) }
            }

            val activityJson = activityBucket?.let { bucket ->
                val steps = bucket.stepsSum.roundToInt().coerceIn(0, MAX_DAILY_STEPS)
                val nightSteps = bucket.nightStepsSum.roundToInt().coerceIn(0, min(steps, MAX_NIGHT_STEPS))
                JSONObject()
                    .put("steps", steps)
                    .put("nightSteps", nightSteps)
                    .apply {
                        if (bucket.hasActiveMinutes) {
                            put("activeMinutes", bucket.activeMinSum.roundToInt().coerceIn(0, MAX_ACTIVE_MINUTES))
                        }
                    }
            }

            val sleepMeanHr = if (sleepHrs.isNotEmpty()) {
                round1(sleepHrs.map { it.bpm }.average()).coerceIn(25.0, 220.0)
            } else {
                null
            }
            val explicitResting = dayHrs.filter { it.resting == true }.map { it.bpm }
            val restingRaw = if (explicitResting.isNotEmpty()) {
                median(explicitResting)
            } else {
                val daytime = dayHrs
                    .filter { it.duringSleep != true && it.index !in sleepHrIndices }
                    .map { it.bpm }
                    .sorted()
                if (daytime.isNotEmpty()) {
                    val count = max(1, ceil(daytime.size * 0.1).toInt())
                    daytime.take(count).average()
                } else {
                    null
                }
            }
            val restingHr = restingRaw?.let { round1(it).coerceIn(25.0, 220.0) }
            val cardioJson = if (sleepMeanHr != null || restingHr != null) {
                JSONObject().apply {
                    if (restingHr != null) put("restingHr", restingHr)
                    if (sleepMeanHr != null) put("sleepMeanHr", sleepMeanHr)
                }
            } else {
                null
            }

            if (sleepJson == null && activityJson == null && cardioJson == null) continue

            val wearableConnected = sleep != null ||
                cardioJson != null ||
                activityBucket?.wearable == true ||
                sleepHrs.any { it.wearable } ||
                dayHrs.any { it.wearable }

            val deviceLabel = sleep?.deviceLabel
                ?: sleepHrs.firstNotNullOfOrNull { it.deviceLabel }
                ?: dayHrs.firstNotNullOfOrNull { it.deviceLabel }
                ?: activityBucket?.deviceLabel

            val completeness = if (wearableConnected) {
                var score = 0.0
                if (sleepJson != null) score += 0.45
                if (activityJson != null) score += 0.35
                if (cardioJson != null) score += 0.2
                round2(score).coerceIn(0.0, 1.0)
            } else {
                val coveredMs = computeUnionCoverageMs(activityBucket?.coveredIntervals.orEmpty())
                val ratio = min(1.0, coveredMs.toDouble() / PHONE_COVERAGE_FULL_MS.toDouble())
                if (activityJson != null) round2(0.5 + 0.3 * ratio).coerceIn(0.0, 0.8) else 0.0
            }

            // Semantic content hash (excludes capturedAtMs) so unchanged days are not re-uploaded.
            val semantic = JSONObject()
                .put("dayStartMs", dayMs)
                .put("tzOffsetMin", clampedTz)
                .put("source", source)
                .put("wearableConnected", wearableConnected)
                .put("deviceLabel", deviceLabel ?: "")
                .put("completeness", completeness)
                .put("sleep", sleepJson ?: JSONObject.NULL)
                .put("activity", activityJson ?: JSONObject.NULL)
                .put("cardio", cardioJson ?: JSONObject.NULL)
            val hash = sha256Hex(semantic.toString())

            val summaryJson = JSONObject()
                .put("kind", "passive_daily")
                .put("dayStartMs", dayMs)
                .put("tzOffsetMin", clampedTz)
                .put("source", source)
                .put("wearableConnected", wearableConnected)
                .put("completeness", completeness)
                .put("capturedAtMs", capturedAtMs)
                .apply {
                    if (deviceLabel != null) put("deviceLabel", deviceLabel)
                    if (sleepJson != null) put("sleep", sleepJson)
                    if (activityJson != null) put("activity", activityJson)
                    if (cardioJson != null) put("cardio", cardioJson)
                }

            result.add(
                DailySummaryRecord(
                    recordId = "pd-$dayMs",
                    dayStartMs = dayMs,
                    contentHash = hash,
                    summaryJson = summaryJson,
                ),
            )
        }
        return result
    }

    private fun buildMergedSleep(cluster: List<SleepFragment>): MergedSleep {
        var onsetMs = cluster[0].startMs
        var wakeMs = cluster[0].endMs
        var explicitAwakenings = 0
        var hasExplicitAwakenings = false
        var gapAwakenings = 0
        var cursorEnd = cluster[0].endMs
        var asleepMs = 0.0
        var wearable = false
        var deviceLabel: String? = null

        for (i in cluster.indices) {
            val frag = cluster[i]
            if (frag.startMs < onsetMs) onsetMs = frag.startMs
            if (frag.endMs > wakeMs) wakeMs = frag.endMs
            if (frag.awakenings != null) {
                hasExplicitAwakenings = true
                explicitAwakenings += frag.awakenings
            }
            if (i > 0 && frag.startMs > cursorEnd) gapAwakenings += 1

            val spanMs = (frag.endMs - frag.startMs).toDouble()
            val fragAsleep = if (frag.durationMin != null) {
                min(spanMs, frag.durationMin.toDouble() * MS_PER_MINUTE.toDouble())
            } else {
                spanMs
            }
            if (i == 0 || frag.startMs >= cursorEnd) {
                asleepMs += fragAsleep
                cursorEnd = frag.endMs
            } else if (frag.endMs > cursorEnd) {
                val nonOverlap = (frag.endMs - cursorEnd).toDouble()
                val ratio = if (spanMs > 0.0) nonOverlap / spanMs else 0.0
                asleepMs += fragAsleep * ratio
                cursorEnd = frag.endMs
            }

            if (frag.wearable == true ||
                frag.wearable == null ||
                isKnownWearableText(frag.sourceApp) ||
                isKnownWearableText(frag.deviceLabel)
            ) {
                wearable = true
            }
            if (deviceLabel == null && frag.deviceLabel != null) {
                deviceLabel = frag.deviceLabel
            }
        }

        val inBedMin = ((wakeMs - onsetMs).toDouble() / MS_PER_MINUTE.toDouble())
            .roundToInt()
            .coerceIn(1, 1440)
        val durationMin = (asleepMs / MS_PER_MINUTE.toDouble()).roundToInt().coerceIn(1, inBedMin)
        val awakenings = if (hasExplicitAwakenings || gapAwakenings > 0) {
            (explicitAwakenings + gapAwakenings).coerceIn(0, MAX_AWAKENINGS)
        } else {
            null
        }
        return MergedSleep(
            onsetMs = onsetMs,
            wakeMs = wakeMs,
            durationMin = durationMin,
            inBedMin = inBedMin,
            awakenings = awakenings,
            wearable = wearable,
            deviceLabel = deviceLabel,
        )
    }

    private fun selectMainSleepForDay(periods: List<MergedSleep>, dayStartMs: Long): MergedSleep? {
        val candidates = periods.filter { period ->
            if (period.durationMin < MIN_MAIN_SLEEP_MIN) return@filter false
            val onsetOffsetMin = (period.onsetMs - dayStartMs).toDouble() / MS_PER_MINUTE.toDouble()
            val wakeOffsetMin = (period.wakeMs - dayStartMs).toDouble() / MS_PER_MINUTE.toDouble()
            onsetOffsetMin in -720.0..720.0 &&
                wakeOffsetMin in -180.0..1440.0 &&
                period.wakeMs > period.onsetMs
        }
        return candidates.maxWithOrNull(
            compareBy<MergedSleep> { it.durationMin }.thenBy { it.wakeMs },
        )
    }

    private fun computeUnionCoverageMs(intervals: List<Pair<Long, Long>>): Long {
        if (intervals.isEmpty()) return 0L
        val sorted = intervals.sortedWith(compareBy<Pair<Long, Long>> { it.first }.thenBy { it.second })
        var total = 0L
        var curStart = sorted[0].first
        var curEnd = sorted[0].second
        for (i in 1 until sorted.size) {
            val (s, e) = sorted[i]
            if (s <= curEnd) {
                if (e > curEnd) curEnd = e
            } else {
                total += max(0L, curEnd - curStart)
                curStart = s
                curEnd = e
            }
        }
        total += max(0L, curEnd - curStart)
        return total
    }

    private fun median(values: List<Double>): Double? {
        if (values.isEmpty()) return null
        val sorted = values.sorted()
        val mid = sorted.size / 2
        return if (sorted.size % 2 == 1) sorted[mid] else (sorted[mid - 1] + sorted[mid]) / 2.0
    }

    private fun sha256Hex(text: String): String {
        val digest = MessageDigest.getInstance("SHA-256")
            .digest(text.toByteArray(StandardCharsets.UTF_8))
        val sb = StringBuilder(digest.size * 2)
        for (b in digest) {
            val v = b.toInt() and 0xFF
            sb.append("0123456789abcdef"[v ushr 4])
            sb.append("0123456789abcdef"[v and 0x0F])
        }
        return sb.toString()
    }
}
