package io.github.lahkiri.vara.mobile

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.PrivateKey
import java.security.Signature
import java.security.spec.ECGenParameterSpec
import java.util.Base64

/**
 * This phone's device key: ECDSA P-256 in the Android Keystore. The private key is created inside the
 * Keystore and cannot be read out, not even by this app; the host only ever sees the public key.
 */
object DeviceKey {
    private const val ALIAS = "vara-device"

    private fun store(): KeyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }

    fun exists(): Boolean = store().containsAlias(ALIAS)

    /** Create the key if there is none. */
    fun ensure() {
        if (exists()) return
        val gen = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, "AndroidKeyStore")
        gen.initialize(
            KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_SIGN)
                .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
                .setDigests(KeyProperties.DIGEST_SHA256)
                .build(),
        )
        gen.generateKeyPair()
    }

    /** The public key as SPKI DER, base64 (what the host stores). */
    fun publicKey(): String {
        ensure()
        val cert = store().getCertificate(ALIAS)
        return Base64.getEncoder().encodeToString(cert.publicKey.encoded)
    }

    fun sign(data: String): String {
        ensure()
        val key = store().getKey(ALIAS, null) as PrivateKey
        val s = Signature.getInstance("SHA256withECDSA")
        s.initSign(key)
        s.update(data.toByteArray(Charsets.UTF_8))
        return Base64.getEncoder().encodeToString(s.sign())
    }

    /** Forget the key (unpairing): the host's copy of the public key is then useless. */
    fun delete() {
        val ks = store()
        if (ks.containsAlias(ALIAS)) ks.deleteEntry(ALIAS)
    }
}
