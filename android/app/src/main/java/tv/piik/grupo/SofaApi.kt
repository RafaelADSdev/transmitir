package tv.piik.grupo

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URI

internal class SofaApi(context: Context) {
    class RequestError(message: String) : IllegalStateException(message)
    data class GoogleChallenge(val clientId: String, val attempt: String, val nonce: String)
    data class GoogleSession(val profile: JSONObject, val cookie: String)

    private val origin: String = BuildConfig.PIIK_SERVER
    val supportsGoogle = origin.startsWith("https://")
    private val sessions = SofaSessionStore(context, origin)
    private val cookiePattern = Regex("(?:__Host-)?sofa_session=[A-Za-z0-9_-]{43}")
    @Volatile private var cookie: String? = sessions.read()?.takeIf(cookiePattern::matches)
    val hasSession get() = cookie != null
    private val iconPattern = Regex("[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}")

    private fun connection(path: String) = (URI(origin + path).toURL().openConnection() as HttpURLConnection).apply {
        instanceFollowRedirects = false
        connectTimeout = 8_000
        readTimeout = 8_000
    }

    fun account(): JSONObject {
        val current = cookie
        val result = request("/api/account", sessionCookie = current)
        if (current != null && result.optBoolean("googleEnabled") && result.isNull("profile")) {
            clearSession(current)
        }
        return result
    }

    fun googleChallenge(): GoogleChallenge {
        check(supportsGoogle)
        val result = request("/api/account/android/challenge", "POST")
        return GoogleChallenge(result.getString("clientId"), result.getString("attempt"), result.getString("nonce"))
    }

    fun exchangeGoogleToken(attempt: String, idToken: String): GoogleSession {
        check(supportsGoogle)
        val body = JSONObject().put("attempt", attempt).put("idToken", idToken)
        return request("/api/account/android/google", "POST", body, sessionCookie = cookie) { result, http ->
            val session = http.headerFields.filterKeys { it?.equals("Set-Cookie", ignoreCase = true) == true }
                .values.flatten().map { it.substringBefore(';') }.firstOrNull(cookiePattern::matches)
                ?: throw RequestError("A sessão do perfil não foi criada. Tente novamente.")
            GoogleSession(result.getJSONObject("profile"), session)
        }
    }

    @Synchronized
    fun saveSession(session: GoogleSession) {
        sessions.save(session.cookie)
        cookie = session.cookie
    }

    fun setColor(color: String, forFigure: Boolean): JSONObject {
        val path = if (forFigure) "/api/account/figure-color" else "/api/account/color"
        return request(path, "PUT", JSONObject().put("color", color)).getJSONObject("profile")
    }

    fun signOut() {
        val current = cookie ?: return
        clearSession(current)
        runCatching { request("/api/account/session", "DELETE", sessionCookie = current) }
    }

    fun myRoom(): JSONObject? = request("/api/account/room").optJSONObject("room")

    fun saveRoom(name: String, password: String?): JSONObject =
        request("/api/account/room", "PUT", JSONObject().put("name", name).put("password", password)).getJSONObject("room")

    fun deleteRoom() { request("/api/account/room", "DELETE") }

    fun admit(name: String, code: String?, guest: Boolean, password: String?, profileReady: Boolean): JSONObject {
        val path = if (code == null) "/api/rooms" else "/api/rooms/join"
        val body = JSONObject().put("name", name).put("code", code).put("guest", guest).put("password", password)
        return request(path, "POST", body, sessionCookie = cookie.takeIf { profileReady })
    }

    @Synchronized
    private fun clearSession(expected: String) {
        if (cookie != expected) return
        sessions.clear()
        cookie = null
    }

    private fun request(path: String, method: String = "GET", body: JSONObject? = null, sessionCookie: String? = cookie): JSONObject =
        request(path, method, body, sessionCookie) { result, _ -> result }

    private fun <T> request(path: String, method: String, body: JSONObject?, sessionCookie: String?,
        read: (JSONObject, HttpURLConnection) -> T): T {
        val http = connection(path)
        try {
            http.requestMethod = method
            if (path.startsWith("/api/account") && method != "GET") http.setRequestProperty("Origin", origin)
            sessionCookie?.let { http.setRequestProperty("Cookie", it) }
            if (body != null) {
                http.doOutput = true
                http.setRequestProperty("Content-Type", "application/json")
                http.outputStream.use { it.write(body.toString().encodeToByteArray()) }
            }
            val status = http.responseCode
            if (status !in 200..299) {
                val problem = http.errorStream?.bufferedReader()?.use { it.readText() }
                val message = runCatching { JSONObject(problem.orEmpty()).optString("error") }.getOrNull()
                throw RequestError(message?.takeIf(String::isNotBlank) ?: "Falha na conexão.")
            }
            val result = if (status == 204) JSONObject() else {
                http.inputStream.bufferedReader().use { JSONObject(it.readText()) }
            }
            return read(result, http)
        } finally {
            http.disconnect()
        }
    }

    fun icon(id: String): Bitmap? {
        if (!iconPattern.matches(id)) return null
        val http = connection("/api/icons/$id")
        return try {
            if (http.responseCode != 200 || http.contentLength !in 1..40_000 || http.contentType != "image/png") null
            else http.inputStream.use { BitmapFactory.decodeStream(it) }
        } finally {
            http.disconnect()
        }
    }
}
