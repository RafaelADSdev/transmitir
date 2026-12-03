package tv.piik.grupo

import android.app.Activity
import android.content.Context
import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.ClearCredentialException
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject

internal class SofaGoogleSignIn(context: Context, private val api: SofaApi) {
    private val credentials = CredentialManager.create(context)

    suspend fun signIn(activity: Activity): JSONObject {
        val challenge = withContext(Dispatchers.IO) { api.googleChallenge() }
        // https://developer.android.com/identity/sign-in/credential-manager-siwg-implementation#create_the_sign-in_flow
        val option = GetSignInWithGoogleOption.Builder(challenge.clientId).setNonce(challenge.nonce).build()
        val request = GetCredentialRequest.Builder().addCredentialOption(option).build()
        val credential = credentials.getCredential(context = activity, request = request).credential
        if (credential !is CustomCredential || credential.type != GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL) {
            throw SofaApi.RequestError("O Google não retornou uma conta. Tente novamente.")
        }
        val idToken = GoogleIdTokenCredential.createFrom(credential.data).idToken
        val session = withContext(Dispatchers.IO) { api.exchangeGoogleToken(challenge.attempt, idToken) }
        if (activity.isFinishing || activity.isDestroyed) throw CancellationException("Sign-in dismissed")
        api.saveSession(session)
        return session.profile
    }

    suspend fun signOut() {
        withContext(Dispatchers.IO) { api.signOut() }
        try {
            credentials.clearCredentialState(ClearCredentialStateRequest())
        } catch (_: ClearCredentialException) {
            // The Sofá On session has already been cleared on this device.
        }
    }
}
