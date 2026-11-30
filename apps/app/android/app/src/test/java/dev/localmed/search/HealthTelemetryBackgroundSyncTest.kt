package dev.localmed.search

import java.io.ByteArrayOutputStream
import java.nio.charset.StandardCharsets
import java.security.KeyPairGenerator
import java.security.SecureRandom
import java.security.Signature
import java.security.spec.ECGenParameterSpec
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class HealthTelemetryBackgroundSyncTest {
    @Test
    fun base64UrlRoundTripsWithoutPadding() {
        val input = ByteArray(37) { (it * 7 + 3).toByte() }
        val encoded = HealthTelemetryBackgroundSync.base64UrlEncode(input)
        assertTrue(!encoded.contains('='))
        assertTrue(!encoded.contains('+'))
        assertTrue(!encoded.contains('/'))
        assertArrayEquals(input, HealthTelemetryBackgroundSync.base64UrlDecode(encoded))
    }

    @Test
    fun sealRecordPartsMatchesWebCryptoAesGcmAndEcdsaP1363Format() {
        val kpg = KeyPairGenerator.getInstance("EC")
        kpg.initialize(ECGenParameterSpec("secp256r1"))
        val pair = kpg.generateKeyPair()
        val pkcs8 = pair.private.encoded
        val imported = HealthTelemetryBackgroundSync.importEcPrivateKeyPkcs8(pkcs8)

        val dataKey = ByteArray(32).also { SecureRandom().nextBytes(it) }
        val patientId = "patient1234567890abcd"
        val id = "pd-1763067600000"
        val rev = 3
        val epoch = 2
        val author = "p:device1234567890abcd"
        val payloadJson = """{"kind":"passive_daily","summary":{"dayStartMs":1763067600000}}"""

        val (body, sigB64) = HealthTelemetryBackgroundSync.sealRecordParts(
            patientId = patientId,
            id = id,
            rev = rev,
            epoch = epoch,
            author = author,
            payloadJson = payloadJson,
            dataKeyBytes = dataKey,
            signKey = imported,
        )

        // 1. Verify AES-256-GCM ciphertext with AAD binding.
        val parts = body.split(".")
        assertEquals(2, parts.size)
        val iv = HealthTelemetryBackgroundSync.base64UrlDecode(parts[0])
        val ct = HealthTelemetryBackgroundSync.base64UrlDecode(parts[1])
        assertEquals(12, iv.size)

        val binding = "$patientId|$id|$rev|$epoch|$author"
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(
            Cipher.DECRYPT_MODE,
            SecretKeySpec(dataKey, "AES"),
            GCMParameterSpec(128, iv),
        )
        cipher.updateAAD(binding.toByteArray(StandardCharsets.UTF_8))
        val plain = String(cipher.doFinal(ct), StandardCharsets.UTF_8)
        assertEquals(payloadJson, plain)

        // 2. Verify IEEE P1363 64-byte raw ECDSA P-256 signature.
        val p1363 = HealthTelemetryBackgroundSync.base64UrlDecode(sigB64)
        assertEquals(64, p1363.size)
        val der = p1363ToDer(p1363)
        val verifier = Signature.getInstance("SHA256withECDSA")
        verifier.initVerify(pair.public)
        verifier.update("$binding|$body".toByteArray(StandardCharsets.UTF_8))
        assertTrue(verifier.verify(der))
    }

    @Test
    fun localDayStartMsAlignsMidnightForPositiveAndNegativeOffsets() {
        // 2026-11-12T01:30:00+03:00 -> 2026-11-12T00:00:00+03:00 (2026-11-11T21:00:00Z)
        val midnightUtc3 = 1_794_430_800_000L // 2026-11-11T21:00:00Z
        val sample = midnightUtc3 + 90L * 60_000L
        assertEquals(midnightUtc3, HealthTelemetryBackgroundSync.localDayStartMs(sample, 180))
        // 1 ms before local midnight belongs to previous local day.
        assertEquals(
            midnightUtc3 - 86_400_000L,
            HealthTelemetryBackgroundSync.localDayStartMs(midnightUtc3 - 1L, 180),
        )
    }

    private fun p1363ToDer(raw: ByteArray): ByteArray {
        val r = toDerInt(raw.copyOfRange(0, 32))
        val s = toDerInt(raw.copyOfRange(32, 64))
        val out = ByteArrayOutputStream()
        out.write(0x30)
        out.write(r.size + s.size)
        out.write(r)
        out.write(s)
        return out.toByteArray()
    }

    private fun toDerInt(unsigned: ByteArray): ByteArray {
        var offset = 0
        while (offset < unsigned.size - 1 && unsigned[offset] == 0.toByte()) offset += 1
        val needsZero = (unsigned[offset].toInt() and 0x80) != 0
        val len = unsigned.size - offset + if (needsZero) 1 else 0
        val out = ByteArrayOutputStream()
        out.write(0x02)
        out.write(len)
        if (needsZero) out.write(0x00)
        out.write(unsigned, offset, unsigned.size - offset)
        return out.toByteArray()
    }
}
