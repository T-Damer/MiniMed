package dev.localmed.search

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.Intent
import android.util.Base64
import androidx.activity.result.ActivityResult
import androidx.core.content.FileProvider
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.File
import java.util.UUID
import java.util.concurrent.Executors

@CapacitorPlugin(name = "LocalMedShare")
class LocalMedSharePlugin : Plugin() {
    private val executor = Executors.newSingleThreadExecutor()

    @PluginMethod
    fun shareText(call: PluginCall) {
        val title = call.getString("title").orEmpty()
        val text = call.getString("text").orEmpty()
        if (title.isEmpty() && text.isEmpty()) {
            call.reject("Share text is required.")
            return
        }
        val activity = activity ?: run {
            call.reject("Activity is not available.")
            return
        }
        activity.runOnUiThread {
            try {
                val send = Intent(Intent.ACTION_SEND).apply {
                    type = "text/plain"
                    putExtra(Intent.EXTRA_SUBJECT, title)
                    putExtra(Intent.EXTRA_TEXT, text.ifEmpty { title })
                }
                activity.startActivity(Intent.createChooser(send, title.ifEmpty { null }))
                call.resolve()
            } catch (error: ActivityNotFoundException) {
                call.reject(error.message ?: "No application can share this text.")
            }
        }
    }

    /** Android WebView does not reliably download blob URLs. Use the user's document picker. */
    @PluginMethod
    fun saveFile(call: PluginCall) {
        val fileName = call.getString("fileName").orEmpty()
        val mimeType = call.getString("mimeType").orEmpty().ifEmpty { "application/octet-stream" }
        if (fileName.isEmpty() || call.getString("data") == null) {
            call.reject("Не выбраны данные для сохранения.")
            return
        }
        try {
            startActivityForResult(call, Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = mimeType.substringBefore(';')
                putExtra(Intent.EXTRA_TITLE, File(fileName).name)
            }, "onFileDestination")
        } catch (_: ActivityNotFoundException) {
            call.reject("Не удалось открыть выбор файла.")
        }
    }

    @ActivityCallback
    fun onFileDestination(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        val uri = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || uri == null) {
            call.reject("Сохранение отменено.", "SAVE_CANCELLED")
            return
        }
        executor.execute {
            try {
                val stream = context.contentResolver.openOutputStream(uri, "wt")
                    ?: throw IllegalStateException("Не удалось открыть файл.")
                stream.use { it.write(Base64.decode(call.getString("data").orEmpty(), Base64.DEFAULT)) }
                call.resolve()
            } catch (_: Exception) {
                call.reject("Не удалось сохранить файл.")
            }
        }
    }

    @PluginMethod
    fun shareFile(call: PluginCall) {
        val title = call.getString("title").orEmpty()
        val fileName = call.getString("fileName").orEmpty()
        val mimeType = call.getString("mimeType").orEmpty().ifEmpty { "application/octet-stream" }
        val data = call.getString("data").orEmpty()
        if (fileName.isEmpty() || data.isEmpty()) {
            call.reject("Share file data is required.")
            return
        }
        val hostActivity = activity ?: run {
            call.reject("Activity is not available.")
            return
        }

        executor.execute {
            try {
                val sourceName = File(fileName).name.replace(Regex("[\\u0000-\\u001f]"), "_")
                val extension = sourceName.substringAfterLast('.', "").take(12)
                val suffix = if (extension.isEmpty()) "" else ".$extension"
                val safeName = sourceName.substringBeforeLast('.', sourceName)
                    .take(48 - suffix.length)
                    .ifEmpty { "document" } + suffix
                val directory = File(context.cacheDir, "localmed/share/${UUID.randomUUID()}")
                if (!directory.mkdirs()) throw IllegalStateException("Unable to prepare shared file.")
                val target = File(directory, safeName)
                target.writeBytes(Base64.decode(data, Base64.DEFAULT))
                val uri = FileProvider.getUriForFile(
                    context,
                    "${context.packageName}.fileprovider",
                    target,
                )
                val send = Intent(Intent.ACTION_SEND).apply {
                    type = mimeType
                    putExtra(Intent.EXTRA_SUBJECT, title)
                    putExtra(Intent.EXTRA_STREAM, uri)
                    clipData = ClipData.newRawUri(safeName, uri)
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                }
                hostActivity.runOnUiThread {
                    try {
                        hostActivity.startActivity(Intent.createChooser(send, title.ifEmpty { null }))
                        call.resolve()
                    } catch (error: ActivityNotFoundException) {
                        call.reject(error.message ?: "No application can share this file.")
                    }
                }
            } catch (error: Exception) {
                hostActivity.runOnUiThread {
                    call.reject(error.message ?: "Unable to share this file.")
                }
            }
        }
    }
}
