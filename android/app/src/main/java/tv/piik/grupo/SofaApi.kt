package tv.piik.grupo

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URI

internal class SofaApi {
    class RequestError(message: String) : IllegalStateException(message)

    val origin: String = BuildConfig.PIIK_SERVER
    @Volatile private var cookie: String? = null
    private val cookiePattern = Regex("(?:__Host-)?sofa_session=[A-Za-z0-9_-]{43}")
    private val iconPattern = Regex("[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}")

    private fun connection(path: String) = (URI(origin + path).toURL().openConnection() as HttpURLConnection).apply {
        instanceFollowRedirects = false
        connectTimeout = 8_000
        readTimeout = 8_000
    }

    fun account(): JSONObject = request("/api/account")

    fun setColor(color: String, forFigure: Boolean): JSONObject {
        val path = if (forFigure) "/api/account/figure-color" else "/api/account/color"
        return request(path, "PUT", JSONObject().put("color", color)).getJSONObject("profile")
    }

    fun connect(code: String): JSONObject = request("/api/account/link/claim", "POST", JSONObject().put("code", code))

    fun signOut() {
        request("/api/account/session", "DELETE")
        cookie = null
    }

    fun myRoom(): JSONObject? = request("/api/account/room").optJSONObject("room")

    fun saveRoom(name: String, password: String?): JSONObject =
        request("/api/account/room", "PUT", JSONObject().put("name", name).put("password", password)).getJSONObject("room")

    fun deleteRoom() { request("/api/account/room", "DELETE") }

    fun admit(name: String, code: String?, guest: Boolean, password: String?): JSONObject {
        val path = if (code == null) "/api/rooms" else "/api/rooms/join"
        val body = JSONObject().put("name", name).put("code", code).put("guest", guest).put("password", password)
        return request(path, "POST", body)
    }

    private fun request(path: String, method: String = "GET", body: JSONObject? = null): JSONObject {
        val http = connection(path)
        try {
            http.requestMethod = method
            if (path.startsWith("/api/account") && method != "GET") http.setRequestProperty("Origin", origin)
            cookie?.let { http.setRequestProperty("Cookie", it) }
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
            if (path == "/api/account/link/claim") {
                cookie = http.headerFields.filterKeys { it?.equals("Set-Cookie", ignoreCase = true) == true }
                    .values.flatten().map { it.substringBefore(';') }.firstOrNull(cookiePattern::matches)
                    ?: error("A sessão do perfil não foi criada.")
            }
            return result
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
