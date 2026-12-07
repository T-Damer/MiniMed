package dev.localmed.search

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.media.MediaRecorder
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import android.util.Base64
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.k2fsa.sherpa.onnx.OfflineRecognizer
import com.k2fsa.sherpa.onnx.OfflineSpeechDenoiser
import java.io.BufferedInputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.security.MessageDigest
import java.util.Locale
import java.util.UUID
import java.util.concurrent.Callable
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ExecutionException
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

@CapacitorPlugin(
    name = "LocalMedTranscriber",
    permissions = [
        Permission(alias = "microphone", strings = [Manifest.permission.RECORD_AUDIO]),
    ],
)
class LocalMedTranscriberPlugin : Plugin() {
    private data class ModelSpec(
        val fileName: String,
        val expectedBytes: Long,
        val expectedSha256: String,
    )

    private data class RecordingSession(
        val recorder: MediaRecorder,
        val file: File,
        val fileName: String,
        val mimeType: String,
        val container: String,
        val startedAtMs: Long,
    )

    companion object {
        private const val BUFFER_BYTES = 64 * 1024
        /** 16 kHz mono 16-bit: one stretch of the conversation recorder is at most ~24 s. */
        private const val MAX_PCM_SECONDS = 120
        private const val SPEECH_IDLE_RELEASE_MINUTES = 5L
        private const val PCM_SAMPLE_RATE = 16_000
        private const val SPEECH_ENCODER = "gigaam-v3-rnnt-punct.encoder.int8.onnx"
        private const val SPEECH_DECODER = "gigaam-v3-rnnt-punct.decoder.onnx"
        private const val SPEECH_JOINER = "gigaam-v3-rnnt-punct.joiner.onnx"
        private const val SPEECH_TOKENS = "gigaam-v3-rnnt-punct.tokens.txt"
        private const val SPEECH_DENOISER = "dpdfnet_baseline_t1_qint8.onnx"

        private val MODEL_SPECS =
            listOf(
                    ModelSpec(
                        SPEECH_ENCODER,
                        224_570_820L,
                        "369f35a71bf288d3b8e0391fabd8dba5f2314088d440bca474056b7b4b6e66bf",
                    ),
                    ModelSpec(
                        SPEECH_DECODER,
                        4_600_132L,
                        "38fc7475443ea2a26f63211ca350f73ac50fff824ab7a3876ee2bd610c53bbc4",
                    ),
                    ModelSpec(
                        SPEECH_JOINER,
                        2_712_896L,
                        "602ff7017a93311aad34df1437c8d7f49911353c13d6eae7a6ee7b041339465c",
                    ),
                    ModelSpec(
                        SPEECH_TOKENS,
                        13_354L,
                        "39abae20e692998290c574e606f11a9edef2902a1995463fcff63d1490cf22b7",
                    ),
                    ModelSpec(
                        "pyannote-segmentation-3.0.int8.onnx",
                        1_540_506L,
                        "d582f4b4c6b48205de7e0643c57df0df5615a3c176189be3fc461e9d18827b5d",
                    ),
                    ModelSpec(
                        "campplus-voxceleb-16k.onnx",
                        29_596_978L,
                        "357a834f702b80161e5b981182c038e18553c1f2ca752ed6cec2052365d4129b",
                    ),
                )
                .associateBy { it.fileName }

        private val OPTIONAL_MODEL_SPECS =
            listOf(
                    ModelSpec(
                        SPEECH_DENOISER,
                        2_896_114L,
                        "6079c2011a2cb6e09c14d2f5a3dc54964acadb463f3c563458d31cc892bce444",
                    ),
                )
                .associateBy { it.fileName }

        private val ALL_MODEL_SPECS = MODEL_SPECS + OPTIONAL_MODEL_SPECS
    }

    private val recordingLock = Any()
    private val transcriptionExecutor = Executors.newSingleThreadExecutor()
    private val transcribing = AtomicBoolean(false)
    /**
     * Short stretches of the conversation recorder: their own thread, so a long visit transcription
     * never holds live text back. The recognizer is built on first use and kept until destroy.
     */
    private val speechExecutor = Executors.newSingleThreadScheduledExecutor()
    private var speechRecognizer: OfflineRecognizer? = null
    private var speechDenoiser: OfflineSpeechDenoiser? = null
    private var speechIdleRelease: ScheduledFuture<*>? = null

    /**
     * The one recognizer of the app, built on first use. Speech thread only: live dictation and
     * file transcription both read speech here, so the 225 MB model is loaded once.
     */
    private fun speechRecognizerOnSpeechThread(): OfflineRecognizer {
        speechIdleRelease?.cancel(false)
        speechIdleRelease = null
        return speechRecognizer
            ?: run {
                verifyModel(MODEL_SPECS.getValue(SPEECH_ENCODER))
                verifyModel(MODEL_SPECS.getValue(SPEECH_DECODER))
                verifyModel(MODEL_SPECS.getValue(SPEECH_JOINER))
                verifyModel(MODEL_SPECS.getValue(SPEECH_TOKENS))
                NativeSherpaTranscriber.createRecognizer(modelDirectory()).also {
                    speechRecognizer = it
                }
            }
    }

    /** Speech thread only: lazy single-speaker denoiser (~2.8 MB), built on first use. */
    private fun speechDenoiserOnSpeechThread(): OfflineSpeechDenoiser {
        speechIdleRelease?.cancel(false)
        speechIdleRelease = null
        return speechDenoiser
            ?: run {
                verifyModel(OPTIONAL_MODEL_SPECS.getValue(SPEECH_DENOISER))
                NativeSherpaTranscriber.createDenoiser(modelDirectory()).also {
                    speechDenoiser = it
                }
            }
    }

    /** Speech thread only: the models leave memory after a few minutes without speech to read. */
    private fun releaseSpeechRecognizerWhenIdle() {
        speechIdleRelease?.cancel(false)
        speechIdleRelease =
            try {
                speechExecutor.schedule(
                    Runnable {
                        speechRecognizer?.release()
                        speechRecognizer = null
                        speechDenoiser?.release()
                        speechDenoiser = null
                        speechIdleRelease = null
                    },
                    SPEECH_IDLE_RELEASE_MINUTES,
                    TimeUnit.MINUTES,
                )
            } catch (_: RejectedExecutionException) {
                // The plugin is shutting down; handleOnDestroy releases the models.
                null
            }
    }
    /** Files whose checksum matched, by (size, mtime): a 225 MB model is hashed once per process. */
    private val verifiedModels = ConcurrentHashMap<String, Pair<Long, Long>>()
    private var recording: RecordingSession? = null

    @PluginMethod
    fun inspectModel(call: PluginCall) {
        try {
            val spec = requireModelSpec(call)
            val target = modelFile(spec)
            call.resolve(modelInspection(spec, target))
        } catch (error: Exception) {
            call.reject(
                "Не удалось проверить модель распознавания.",
                "TRANSCRIPTION_MODEL_INSPECTION_FAILED",
                error,
            )
        }
    }

    @PluginMethod
    fun installModelFile(call: PluginCall) {
        try {
            val spec = requireModelSpec(call)
            val source = stagedDownload(call.getString("sourcePath"))
            if (!source.isFile) throw IOException("Downloaded model file is absent.")
            if (source.length() != spec.expectedBytes) {
                throw IOException("Downloaded model size mismatch.")
            }
            if (!spec.expectedSha256.equals(sha256(source), ignoreCase = true)) {
                throw IOException("Downloaded model checksum mismatch.")
            }

            val target = modelFile(spec)
            ensureDirectory(target.parentFile ?: throw IOException("Model directory is absent."))
            val temporary =
                File(
                    target.parentFile,
                    "." + spec.fileName + "." + UUID.randomUUID() + ".tmp",
                )
            try {
                copyFile(source, temporary)
                if (
                    temporary.length() != spec.expectedBytes ||
                        !spec.expectedSha256.equals(sha256(temporary), ignoreCase = true)
                ) {
                    throw IOException("Copied model checksum mismatch.")
                }
                verifiedModels.remove(spec.fileName)
                if (target.exists() && !target.delete()) {
                    throw IOException("Unable to replace the existing model.")
                }
                if (!temporary.renameTo(target)) {
                    copyFile(temporary, target)
                    if (!temporary.delete()) temporary.deleteOnExit()
                }
                if (
                    target.length() != spec.expectedBytes ||
                        !spec.expectedSha256.equals(sha256(target), ignoreCase = true)
                ) {
                    target.delete()
                    throw IOException("Installed model checksum mismatch.")
                }
            } finally {
                if (temporary.exists() && !temporary.delete()) temporary.deleteOnExit()
            }
            call.resolve(modelInspection(spec, target))
        } catch (error: Exception) {
            call.reject(
                "Не удалось установить модель распознавания.",
                "TRANSCRIPTION_MODEL_INSTALL_FAILED",
                error,
            )
        }
    }

    @PluginMethod
    fun removeOptionalModel(call: PluginCall) {
        val fileName = call.getString("fileName")
        val spec = fileName?.let { OPTIONAL_MODEL_SPECS[it] }
        if (spec == null) {
            call.reject("Неизвестная дополнительная модель.", "OPTIONAL_MODEL_UNKNOWN")
            return
        }
        speechExecutor.execute {
            try {
                if (spec.fileName == SPEECH_DENOISER) {
                    speechDenoiser?.release()
                    speechDenoiser = null
                }
                verifiedModels.remove(spec.fileName)
                val target = modelFile(spec)
                val removed = !target.exists() || target.delete()
                if (!removed) throw IOException("Unable to delete optional model file.")
                call.resolve(JSObject().put("removed", true))
            } catch (error: Exception) {
                call.reject(
                    "Не удалось удалить дополнительную модель.",
                    "OPTIONAL_MODEL_REMOVE_FAILED",
                    error,
                )
            }
        }
    }

    @PluginMethod
    fun startRecording(call: PluginCall) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            call.reject(
                "Нужен доступ к микрофону.",
                "MICROPHONE_PERMISSION_REQUIRED",
            )
            return
        }
        synchronized(recordingLock) {
            if (recording != null) {
                call.reject("Запись уже идёт.", "RECORDING_ALREADY_ACTIVE")
                return
            }
            try {
                val directory = File(context.filesDir, "localmed/recordings")
                ensureDirectory(directory)
                val opus = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                val extension = if (opus) "ogg" else "m4a"
                val mimeType = if (opus) "audio/ogg;codecs=opus" else "audio/mp4"
                val container = if (opus) "ogg-opus" else "m4a-aac"
                val fileName =
                    "visit-" +
                        System.currentTimeMillis() +
                        "-" +
                        UUID.randomUUID() +
                        "." +
                        extension
                val file = File(directory, fileName)
                if (file.canonicalFile.parentFile != directory.canonicalFile) {
                    throw IOException("Recording path escapes its directory.")
                }

                val recorder = MediaRecorder()
                try {
                    recorder.setAudioSource(MediaRecorder.AudioSource.MIC)
                    if (opus) {
                        recorder.setOutputFormat(MediaRecorder.OutputFormat.OGG)
                        recorder.setAudioEncoder(MediaRecorder.AudioEncoder.OPUS)
                        recorder.setAudioEncodingBitRate(64_000)
                        recorder.setAudioSamplingRate(48_000)
                    } else {
                        recorder.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
                        recorder.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
                        recorder.setAudioEncodingBitRate(96_000)
                        recorder.setAudioSamplingRate(44_100)
                    }
                    recorder.setAudioChannels(1)
                    recorder.setOutputFile(file.absolutePath)
                    recorder.prepare()
                    recorder.start()
                } catch (error: Exception) {
                    recorder.reset()
                    recorder.release()
                    if (file.exists()) file.delete()
                    throw error
                }
                recording =
                    RecordingSession(
                        recorder = recorder,
                        file = file,
                        fileName = fileName,
                        mimeType = mimeType,
                        container = container,
                        startedAtMs = SystemClock.elapsedRealtime(),
                    )
                call.resolve()
            } catch (error: Exception) {
                call.reject("Не удалось начать запись.", "RECORDING_START_FAILED", error)
            }
        }
    }

    @PluginMethod
    fun stopRecording(call: PluginCall) {
        synchronized(recordingLock) {
            val session = recording
            if (session == null) {
                call.reject("Запись не запущена.", "RECORDING_NOT_ACTIVE")
                return
            }
            recording = null
            val durationMs = (SystemClock.elapsedRealtime() - session.startedAtMs).coerceAtLeast(0L)
            try {
                try {
                    session.recorder.stop()
                } finally {
                    session.recorder.reset()
                    session.recorder.release()
                }
                if (!session.file.isFile || session.file.length() == 0L) {
                    session.file.delete()
                    throw IOException("Recorded audio is empty.")
                }
                val result = JSObject()
                result.put("filePath", session.file.absolutePath)
                result.put("fileName", session.fileName)
                result.put("mimeType", session.mimeType)
                result.put("container", session.container)
                result.put("durationMs", durationMs)
                call.resolve(result)
            } catch (error: Exception) {
                session.file.delete()
                call.reject("Не удалось завершить запись.", "RECORDING_STOP_FAILED", error)
            }
        }
    }

    /**
     * The microphone permission as the OS stands right after a refusal (getUserMedia rejected or
     * the request dialog was declined). Capacitor's own state would say `prompt` here: it only
     * remembers refusals of its own requestPermissions, not of the WebView's request. Because the
     * request has just been made, "not granted and no rationale" means refused for good (the
     * dialog no longer appears), and "not granted with rationale" means it can still be asked.
     */
    @PluginMethod
    fun microphoneStatusAfterRefusal(call: PluginCall) {
        val granted =
            context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) ==
                PackageManager.PERMISSION_GRANTED
        val state =
            when {
                granted -> "granted"
                activity?.shouldShowRequestPermissionRationale(Manifest.permission.RECORD_AUDIO) == true ->
                    "prompt"
                else -> "denied"
            }
        call.resolve(JSObject().put("microphone", state))
    }

    /** The app's own Android settings page, where a permission refused for good can be granted. */
    @PluginMethod
    fun openAppSettings(call: PluginCall) {
        try {
            val intent =
                Intent(
                    Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.fromParts("package", context.packageName, null),
                ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(intent)
            call.resolve()
        } catch (error: Exception) {
            call.reject("Не удалось открыть настройки приложения.", "APP_SETTINGS_UNAVAILABLE", error)
        }
    }

    /** Removes a visit recording once the app has copied it into the patient vault. */
    @PluginMethod
    fun deleteRecording(call: PluginCall) {
        val path = call.getString("filePath")
        if (path.isNullOrBlank()) {
            call.reject("Путь к записи не указан.", "RECORDING_FILE_REQUIRED")
            return
        }
        val file =
            try {
                recordingFile(path)
            } catch (error: Exception) {
                call.reject("Запись недоступна.", "RECORDING_FILE_INVALID", error)
                return
            }
        if (!file.delete()) {
            call.reject("Не удалось удалить исходную запись.", "RECORDING_DELETE_FAILED")
            return
        }
        call.resolve()
    }

    @PluginMethod
    fun transcribe(call: PluginCall) {
        val path = call.getString("filePath")
        if (path.isNullOrBlank()) {
            call.reject("Путь к записи не указан.", "TRANSCRIPTION_FILE_REQUIRED")
            return
        }
        val file =
            try {
                recordingFile(path)
            } catch (error: Exception) {
                call.reject("Запись недоступна.", "TRANSCRIPTION_FILE_INVALID", error)
                return
            }
        if (!transcribing.compareAndSet(false, true)) {
            call.reject("Распознавание уже выполняется.", "TRANSCRIPTION_ALREADY_ACTIVE")
            return
        }

        transcriptionExecutor.execute {
            try {
                verifyInstalledModels()
                notifyProgress("preparing", 0, 1_000, "Декодируем аудио")
                val decoded =
                    NativeAudioDecoder.decode(file) { completed, total ->
                        notifyProgress("preparing", completed, total, null)
                    }
                notifyProgress("diarizing", 0, 1, "Разделяем спикеров")
                val segments =
                    NativeSherpaTranscriber.transcribe(
                        audio = decoded,
                        modelDirectory = modelDirectory(),
                        onDiarizationProgress = { completed, total ->
                            notifyProgress("diarizing", completed, total, null)
                        },
                        onTranscriptionProgress = { completed, total ->
                            notifyProgress("transcribing", completed, total, null)
                        },
                        recognizeText = { samples ->
                            try {
                                speechExecutor
                                    .submit(
                                        Callable<String> {
                                            try {
                                                NativeSherpaTranscriber.recognizeWindowed(
                                                    speechRecognizerOnSpeechThread(),
                                                    samples,
                                                )
                                            } finally {
                                                releaseSpeechRecognizerWhenIdle()
                                            }
                                        },
                                    ).get()
                            } catch (error: ExecutionException) {
                                throw error.cause ?: error
                            }
                        },
                    )
                notifyProgress("finalizing", 0, 1, "Собираем расшифровку")
                val array = JSArray()
                for (segment in segments) {
                    val value = JSObject()
                    value.put("speakerId", segment.speakerId)
                    value.put("startMs", segment.startMs)
                    value.put("endMs", segment.endMs)
                    value.put("text", segment.text)
                    array.put(value)
                }
                val result = JSObject()
                result.put("language", "ru")
                result.put("durationMs", decoded.durationMs)
                result.put("segments", array)
                notifyProgress("finalizing", 1, 1, null)
                call.resolve(result)
            } catch (error: Exception) {
                call.reject("Не удалось распознать запись.", "TRANSCRIPTION_FAILED", error)
            } catch (error: LinkageError) {
                call.reject(
                    "Нативный runtime распознавания недоступен.",
                    "TRANSCRIPTION_RUNTIME_UNAVAILABLE",
                    Exception(error),
                )
            } finally {
                transcribing.set(false)
            }
        }
    }

    /**
     * Recognises one stretch of speech with GigaAM v3: `pcm` is base64 of 16 kHz mono little-endian
     * 16-bit samples. When `denoise` is true and the optional single-speaker denoiser is installed,
     * denoises the temporary samples before recognition. Only the text is returned; neither the
     * audio nor the text is logged.
     */
    @PluginMethod
    fun recognizePcm(call: PluginCall) {
        val encoded = call.getString("pcm")
        if (encoded.isNullOrEmpty()) {
            call.reject("Нет аудио для распознавания.", "SPEECH_PCM_REQUIRED")
            return
        }
        val denoise = call.getBoolean("denoise", false) ?: false
        speechExecutor.execute {
            try {
                val rawSamples = decodePcm16Base64(encoded)
                val samples =
                    if (denoise && isDenoiserReady()) {
                        try {
                            NativeSherpaTranscriber.denoise(
                                speechDenoiserOnSpeechThread(),
                                rawSamples,
                            )
                        } catch (_: Exception) {
                            rawSamples
                        }
                    } else {
                        rawSamples
                    }
                val text =
                    NativeSherpaTranscriber.recognizeWindowed(
                        speechRecognizerOnSpeechThread(),
                        samples,
                    )
                call.resolve(JSObject().put("text", text))
            } catch (error: Exception) {
                call.reject("Не удалось распознать речь.", "SPEECH_RECOGNITION_FAILED", error)
            } catch (error: LinkageError) {
                call.reject(
                    "Нативный runtime распознавания недоступен.",
                    "TRANSCRIPTION_RUNTIME_UNAVAILABLE",
                    Exception(error),
                )
            } finally {
                releaseSpeechRecognizerWhenIdle()
            }
        }
    }

    /**
     * Denoises one stretch of single-speaker speech (16 kHz mono little-endian 16-bit PCM base64)
     * using Fast-DPDFNet inside sherpa-onnx. Audio is never persisted or logged.
     */
    @PluginMethod
    fun denoisePcm(call: PluginCall) {
        val encoded = call.getString("pcm")
        if (encoded.isNullOrEmpty()) {
            call.reject("Нет аудио для очистки.", "SPEECH_PCM_REQUIRED")
            return
        }
        speechExecutor.execute {
            try {
                val samples = decodePcm16Base64(encoded)
                val denoised =
                    NativeSherpaTranscriber.denoise(speechDenoiserOnSpeechThread(), samples)
                call.resolve(JSObject().put("pcm", encodePcm16Base64(denoised)))
            } catch (error: Exception) {
                call.reject("Не удалось очистить аудио от шума.", "SPEECH_DENOISE_FAILED", error)
            } catch (error: LinkageError) {
                call.reject(
                    "Нативный runtime шумоподавления недоступен.",
                    "TRANSCRIPTION_RUNTIME_UNAVAILABLE",
                    Exception(error),
                )
            } finally {
                releaseSpeechRecognizerWhenIdle()
            }
        }
    }

    /**
     * Loads the speech model ahead of the first stretch. Called when a recording starts: building
     * the recognizer takes about 3 s on a phone, and the first words waited for it.
     */
    @PluginMethod
    fun prepareSpeech(call: PluginCall) {
        speechExecutor.execute {
            try {
                speechRecognizerOnSpeechThread()
                call.resolve()
            } catch (error: Exception) {
                call.reject("Модель распознавания не готова.", "SPEECH_MODEL_UNAVAILABLE", error)
            } catch (error: LinkageError) {
                call.reject(
                    "Нативный runtime распознавания недоступен.",
                    "TRANSCRIPTION_RUNTIME_UNAVAILABLE",
                    Exception(error),
                )
            } finally {
                releaseSpeechRecognizerWhenIdle()
            }
        }
    }

    override fun handleOnDestroy() {
        synchronized(recordingLock) {
            val session = recording
            recording = null
            if (session != null) {
                try {
                    session.recorder.stop()
                } catch (_: RuntimeException) {
                    // A very short unfinished capture can reject stop(); cleanup must still continue.
                }
                session.recorder.reset()
                session.recorder.release()
                if (session.file.length() == 0L) session.file.delete()
            }
        }
        transcriptionExecutor.shutdownNow()
        // Released on its own thread, after any stretch already being read.
        speechExecutor.execute {
            speechIdleRelease?.cancel(false)
            speechIdleRelease = null
            speechRecognizer?.release()
            speechRecognizer = null
            speechDenoiser?.release()
            speechDenoiser = null
        }
        speechExecutor.shutdown()
        super.handleOnDestroy()
    }

    private fun verifyInstalledModels() {
        for (spec in MODEL_SPECS.values) verifyModel(spec)
    }

    private fun verifyModel(spec: ModelSpec) {
        if (!isModelValid(spec, modelFile(spec))) {
            throw IOException("Required transcription model is missing or invalid: " + spec.fileName)
        }
    }

    /** Size and checksum, the checksum skipped for a file already verified in this process. */
    private fun isModelValid(spec: ModelSpec, file: File): Boolean {
        if (!file.isFile || file.length() != spec.expectedBytes) {
            verifiedModels.remove(spec.fileName)
            return false
        }
        val identity = Pair(file.length(), file.lastModified())
        if (verifiedModels[spec.fileName] == identity) return true
        val valid = spec.expectedSha256.equals(sha256(file), ignoreCase = true)
        if (valid) verifiedModels[spec.fileName] = identity else verifiedModels.remove(spec.fileName)
        return valid
    }

    private fun notifyProgress(
        stage: String,
        completed: Int,
        total: Int,
        message: String?,
    ) {
        val value = JSObject()
        value.put("stage", stage)
        value.put("completed", completed.coerceAtLeast(0))
        value.put("total", total.coerceAtLeast(1))
        if (!message.isNullOrBlank()) value.put("message", message)
        notifyListeners("transcriptionProgress", value)
    }

    private fun modelDirectory(): File = File(context.filesDir, "localmed/transcription-models")

    private fun isDenoiserReady(): Boolean {
        val spec = OPTIONAL_MODEL_SPECS.getValue(SPEECH_DENOISER)
        return isModelValid(spec, modelFile(spec))
    }

    private fun decodePcm16Base64(encoded: String): FloatArray {
        val bytes = Base64.decode(encoded, Base64.DEFAULT)
        if (bytes.size % 2 != 0 || bytes.size > MAX_PCM_SECONDS * PCM_SAMPLE_RATE * 2) {
            throw IOException("PCM stretch has an invalid length.")
        }
        val shorts = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN).asShortBuffer()
        val samples = FloatArray(shorts.remaining())
        for (index in samples.indices) samples[index] = shorts.get(index) / 32_768f
        return samples
    }

    private fun encodePcm16Base64(samples: FloatArray): String {
        val bytes = ByteArray(samples.size * 2)
        val buffer = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN)
        for (sample in samples) {
            val clamped = sample.coerceIn(-1f, 1f)
            val scaled = if (clamped < 0f) clamped * 32_768f else clamped * 32_767f
            buffer.putShort(scaled.toInt().coerceIn(-32_768, 32_767).toShort())
        }
        return Base64.encodeToString(bytes, Base64.NO_WRAP)
    }

    private fun requireModelSpec(call: PluginCall): ModelSpec {
        val fileName = call.getString("fileName") ?: throw IOException("Model file name is missing.")
        val spec = ALL_MODEL_SPECS[fileName] ?: throw IOException("Unknown transcription model.")
        // Capacitor's getLong answers null for a JSON number that fits an Int, as every model
        // size here does; the number is read whatever width the bridge parsed it at.
        val requestedBytes =
            (call.data.opt("expectedBytes") as? Number)?.toLong()
                ?: throw IOException("Expected model size is missing.")
        val requestedSha =
            call.getString("expectedSha256")?.lowercase(Locale.ROOT)
                ?: throw IOException("Expected model checksum is missing.")
        if (requestedBytes != spec.expectedBytes || requestedSha != spec.expectedSha256) {
            throw IOException("Model identity does not match the application manifest.")
        }
        return spec
    }

    private fun modelFile(spec: ModelSpec): File = File(modelDirectory(), spec.fileName)

    private fun modelInspection(spec: ModelSpec, file: File): JSObject {
        val valid = isModelValid(spec, file)
        val result = JSObject()
        result.put("valid", valid)
        result.put("sizeBytes", if (file.isFile) file.length() else 0L)
        return result
    }

    private fun stagedDownload(value: String?): File {
        if (value.isNullOrBlank()) throw IOException("Downloaded model path is missing.")
        val external =
            context.getExternalFilesDir(null) ?: throw IOException("External storage unavailable.")
        val directory = File(external, "minimed-downloads").canonicalFile
        val source = File(value).canonicalFile
        if (source.parentFile != directory || !source.name.matches(Regex("[a-f0-9]{64}\\.part"))) {
            throw IOException("Downloaded model path is outside the staging directory.")
        }
        return source
    }

    private fun recordingFile(value: String): File {
        val directory = File(context.filesDir, "localmed/recordings").canonicalFile
        val file = File(value).canonicalFile
        if (
            file.parentFile != directory ||
                !file.name.matches(Regex("visit-[A-Za-z0-9._-]{1,160}"))
        ) {
            throw IOException("Recording path is outside the app recording directory.")
        }
        if (!file.isFile) throw IOException("Recording file is absent.")
        return file
    }

    private fun ensureDirectory(directory: File) {
        if (!directory.exists() && !directory.mkdirs()) {
            throw IOException("Unable to create app storage directory.")
        }
        if (!directory.isDirectory) throw IOException("App storage path is not a directory.")
    }

    private fun copyFile(source: File, target: File) {
        BufferedInputStream(FileInputStream(source), BUFFER_BYTES).use { input ->
            FileOutputStream(target).use { output ->
                val buffer = ByteArray(BUFFER_BYTES)
                while (true) {
                    val read = input.read(buffer)
                    if (read < 0) break
                    if (read > 0) output.write(buffer, 0, read)
                }
                output.fd.sync()
            }
        }
    }

    private fun sha256(file: File): String {
        val digest = MessageDigest.getInstance("SHA-256")
        BufferedInputStream(FileInputStream(file), BUFFER_BYTES).use { input ->
            val buffer = ByteArray(BUFFER_BYTES)
            while (true) {
                val read = input.read(buffer)
                if (read < 0) break
                if (read > 0) digest.update(buffer, 0, read)
            }
        }
        return digest.digest().joinToString("") { byte -> "%02x".format(byte.toInt() and 0xff) }
    }
}
