package dev.localmed.search

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.net.Uri
import android.os.Binder
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.security.GeneralSecurityException
import java.security.KeyStore
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Only an explicit selection in the unlocked vault grants a short, process-local session. */
internal object GlassesSession {
    const val CLIENT = "com.damer.capribridge"
    private const val DURATION = 15 * 60 * 1000L
    private val handler = Handler(Looper.getMainLooper())
    private data class Grant(
        val uid: Int, val patient: String, val visit: String, val medications: String,
        val expires: Long, val id: String = UUID.randomUUID().toString(),
    )
    private var grant: Grant? = null
    private var request: String? = null
    private val expire = Runnable { revoke() }

    @Synchronized fun revoke() {
        handler.removeCallbacks(expire)
        grant = null
        request = null
    }

    @Synchronized fun consume(patient: String): String? {
        if (grant?.patient != patient || (grant?.expires ?: 0) <= SystemClock.elapsedRealtime()) return null
        return request.also { request = null }
    }

    @Synchronized fun forget(ctx: Context, patient: String) {
        if (grant?.patient == patient) revoke()
        GlassesDrafts.forget(ctx, patient)
    }

    @Synchronized fun select(uid: Int, patient: String, visit: String, medications: String) {
        revoke()
        grant = Grant(uid, patient, visit.take(2000), medications.take(1400), SystemClock.elapsedRealtime() + DURATION)
        handler.postDelayed(expire, DURATION)
    }

    @Synchronized fun handle(ctx: Context, uid: Int, method: String, id: String?, data: Bundle?): Bundle {
        val active = grant?.takeIf { it.uid == uid && it.expires > SystemClock.elapsedRealtime() }
            ?: return Bundle.EMPTY
        if (method == "session") return Bundle().apply { putString("session", active.id) }
        if (id != active.id) return Bundle.EMPTY
        return Bundle().apply {
            when (method) {
                "record", "form" -> {
                    request = method
                    putBoolean("pending", true)
                }
                "visit" -> putString("text", active.visit)
                "medications" -> putString("text", active.medications)
                "draft" -> {
                    val body = data?.getString("text") ?: return Bundle.EMPTY
                    if (body.isBlank() || body.length > 2000) return Bundle.EMPTY
                    GlassesDrafts.save(ctx, active.patient, body)
                    putBoolean("saved", true)
                }
                "close" -> { revoke(); putBoolean("closed", true) }
            }
        }
    }
}

/** A separate write key allows dictation while locked without opening the patient vault. */
internal object GlassesDrafts {
    private const val ALIAS = "minimed.glasses.drafts.v1"
    private fun key(create: Boolean): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(ALIAS, null) as? SecretKey)?.let { return it }
        if (!create) throw GeneralSecurityException()
        return KeyGenerator.getInstance("AES", "AndroidKeyStore").apply {
            init(KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setKeySize(256).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
        }.generateKey()
    }
    private fun directory(ctx: Context) = File(ctx.noBackupFilesDir, "glasses")
    private fun queue(ctx: Context) = directory(ctx).listFiles()?.filter { it.name.endsWith(".draft") }.orEmpty()
    private fun read(file: File): JSONObject {
        val bytes = AtomicFile(file).readFully()
        if (bytes.size !in 28..16384) throw IOException()
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key(false), GCMParameterSpec(128, bytes, 0, 12))
        cipher.updateAAD(file.name.toByteArray())
        return JSONObject(String(cipher.doFinal(bytes, 12, bytes.size - 12), Charsets.UTF_8))
    }

    @Synchronized fun save(ctx: Context, patient: String, text: String) {
        if (queue(ctx).size >= 64) throw IOException()
        val id = UUID.randomUUID().toString()
        val file = File(directory(ctx), "$id.draft")
        val row = JSONObject().put("id", id).put("patient", patient).put("text", text)
            .put("time", System.currentTimeMillis())
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key(true))
        cipher.updateAAD(file.name.toByteArray())
        val sealed = cipher.iv + cipher.doFinal(row.toString().toByteArray())
        val atomic = AtomicFile(file)
        val output = atomic.startWrite()
        try {
            output.write(sealed)
            atomic.finishWrite(output)
        } catch (e: IOException) {
            atomic.failWrite(output)
            throw e
        }
        if (!file.isFile() || file.length() != sealed.size.toLong()) throw IOException()
    }

    @Synchronized fun next(ctx: Context, patient: String, remove: String?): JSONObject? {
        for (file in queue(ctx).sortedBy { it.lastModified() }) {
            val item = read(file)
            if (item.getString("patient") != patient) continue
            if (remove == null) return item
            if (item.getString("id") == remove) {
                if (!file.delete()) throw IOException()
                return next(ctx, patient, null)
            }
        }
        return null
    }

    @Synchronized fun forget(ctx: Context, patient: String) {
        for (file in queue(ctx)) {
            if (read(file).getString("patient") == patient && !file.delete()) throw IOException()
        }
    }

    @Synchronized fun clear(ctx: Context) {
        KeyStore.getInstance("AndroidKeyStore").apply { load(null); deleteEntry(ALIAS) }
        if (!directory(ctx).deleteRecursively()) throw IOException()
    }
}

class GlassesProvider : ContentProvider() {
    override fun onCreate() = true
    override fun call(method: String, arg: String?, extras: Bundle?): Bundle {
        if (callingPackage != GlassesSession.CLIENT) return Bundle.EMPTY
        return try {
            GlassesSession.handle(requireNotNull(context), Binder.getCallingUid(), method, arg, extras)
        } catch (_: IOException) { Bundle.EMPTY } catch (_: GeneralSecurityException) { Bundle.EMPTY }
    }
    override fun query(uri: Uri, projection: Array<out String>?, selection: String?, args: Array<out String>?, sort: String?): Cursor? = null
    override fun insert(uri: Uri, values: ContentValues?): Uri? = null
    override fun getType(uri: Uri): String? = null
    override fun update(uri: Uri, values: ContentValues?, selection: String?, args: Array<out String>?) = 0
    override fun delete(uri: Uri, selection: String?, args: Array<out String>?) = 0
}
