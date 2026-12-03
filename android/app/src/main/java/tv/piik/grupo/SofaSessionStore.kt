package tv.piik.grupo

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

private const val KEYSTORE = "AndroidKeyStore"
private const val SESSION_KEY = "sofa-on.session.v1"
private const val IV_BYTES = 12

/** Only the Sofá On session is persisted; the Google ID token is never saved. */
internal class SofaSessionStore(context: Context, origin: String) {
    private val preferences = context.getSharedPreferences("sofa-on-account", Context.MODE_PRIVATE)
    private val server = origin.encodeToByteArray()

    private fun keyStore() = KeyStore.getInstance(KEYSTORE).apply { load(null) }

    fun read(): String? {
        val saved = preferences.getString("session", null) ?: return null
        return runCatching {
            val sealed = Base64.decode(saved, Base64.NO_WRAP)
            require(sealed.size > IV_BYTES)
            val key = keyStore().getKey(SESSION_KEY, null) as SecretKey
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, sealed, 0, IV_BYTES))
            cipher.updateAAD(server)
            cipher.doFinal(sealed, IV_BYTES, sealed.size - IV_BYTES).decodeToString()
        }.getOrElse {
            runCatching { clear() }
            null
        }
    }

    fun save(cookie: String) {
        // https://developer.android.com/privacy-and-security/keystore
        val key = (keyStore().getKey(SESSION_KEY, null) as? SecretKey)
            ?: KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE).run {
                init(KeyGenParameterSpec.Builder(SESSION_KEY, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .setKeySize(256)
                    .build())
                generateKey()
            }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key)
        require(cipher.iv.size == IV_BYTES)
        cipher.updateAAD(server)
        val sealed = Base64.encodeToString(cipher.iv + cipher.doFinal(cookie.encodeToByteArray()), Base64.NO_WRAP)
        if (!preferences.edit().putString("session", sealed).commit()) {
            clear()
            error("Unable to save the Sofá On session")
        }
    }

    fun clear() {
        if (!preferences.edit().remove("session").commit()) {
            // A failed disk write must not leave a readable session on restart.
            keyStore().deleteEntry(SESSION_KEY)
        }
    }
}
