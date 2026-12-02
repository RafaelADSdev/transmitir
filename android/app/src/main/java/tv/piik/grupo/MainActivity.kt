package tv.piik.grupo

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.media.projection.MediaProjectionManager
import android.os.Bundle
import android.text.InputFilter
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import io.livekit.android.LiveKit
import io.livekit.android.RoomOptions
import io.livekit.android.audio.ScreenAudioCapturer
import io.livekit.android.events.RoomEvent
import io.livekit.android.events.collect
import io.livekit.android.renderer.TextureViewRenderer
import io.livekit.android.room.Room
import io.livekit.android.room.participant.Participant
import io.livekit.android.room.track.LocalAudioTrack
import io.livekit.android.room.track.RemoteAudioTrack
import io.livekit.android.room.track.Track
import io.livekit.android.room.track.TrackPublication
import io.livekit.android.room.track.VideoTrack
import io.livekit.android.room.track.screencapture.ScreenCaptureParams
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URI

private const val CHAT_TOPIC = "piik-grupo.chat"
private const val WALL = 0xff101114.toInt()
private const val PANEL = 0xff20232c.toInt()
private const val TEXT = 0xfff0f1f5.toInt()
private const val MUTED = 0xffb5bac8.toInt()
private const val ALARM = 0xffffa6b1.toInt()
private const val ACCENT = 0xff8e88fa.toInt()

class MainActivity : ComponentActivity() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var room: Room? = null
    private var events: Job? = null
    private var connecting = false
    private var changingMic = false
    private var changingShare = false
    private var projectionRoom: Room? = null
    private var microphoneRoom: Room? = null
    private var focused: String? = null
    private var screenSound: String? = null
    private var mixer: ScreenAudioCapturer? = null
    private var mixedTrack: LocalAudioTrack? = null
    private val players = mutableListOf<Pair<VideoTrack, TextureViewRenderer>>()
    private val audioButtons = mutableMapOf<String, Button>()
    private val messages = mutableListOf<String>()
    private var displayed = emptyList<Screen>()

    private lateinit var page: LinearLayout
    private lateinit var status: TextView
    private lateinit var micButton: Button
    private lateinit var shareButton: Button
    private lateinit var mixButton: Button
    private lateinit var backButton: Button
    private lateinit var people: TextView
    private lateinit var stage: LinearLayout
    private lateinit var chatLog: TextView

    private val microphonePermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        val requested = microphoneRoom
        microphoneRoom = null
        if (requested == null || room !== requested) return@registerForActivityResult
        if (granted) setMicrophone(true) else status.text = "Permita o microfone para falar na chamada."
    }
    private val screenPermission = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val active = projectionRoom ?: return@registerForActivityResult
        projectionRoom = null
        if (room !== active) return@registerForActivityResult
        val consent = result.data
        if (result.resultCode != Activity.RESULT_OK || consent == null) {
            changingShare = false
            refresh()
            return@registerForActivityResult
        }
        scope.launch {
            try {
                val started = active.localParticipant.setScreenShareEnabled(
                    true,
                    ScreenCaptureParams(
                        consent,
                        notificationId = 3102,
                        notification = callNotification(
                            "piik-screen", "Compartilhamento de tela", "Sua tela está sendo compartilhada.",
                            android.R.drawable.ic_menu_slideshow,
                        ),
                        onStop = { scope.launch { if (room === active) { stopMix(); refresh() } } },
                    ),
                )
                if (!started && room === active) status.text = "Não foi possível iniciar a transmissão."
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (_: Exception) {
                if (room === active) status.text = "Não foi possível iniciar a transmissão."
            } finally {
                if (room === active) { changingShare = false; refresh() }
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (room != null) leave() else if (!connecting) finish()
            }
        })
        showLobby()
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        if (room != null && ::stage.isInitialized) renderScreens(displayed, force = true)
    }

    override fun onDestroy() {
        scope.cancel()
        releaseRoom()
        super.onDestroy()
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

    private fun column() = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }

    private fun surface(color: Int, radius: Int = 10) = GradientDrawable().apply {
        setColor(color)
        cornerRadius = dp(radius).toFloat()
    }

    private fun text(value: String, size: Float, color: Int = TEXT, bold: Boolean = false) =
        TextView(this).apply {
            text = value
            textSize = size
            setTextColor(color)
            if (bold) setTypeface(typeface, Typeface.BOLD)
        }

    private fun button(title: String, primary: Boolean = false, action: () -> Unit) =
        Button(this).apply {
            text = title
            isAllCaps = false
            minHeight = dp(48)
            setTextColor(if (primary) WALL else TEXT)
            background = surface(if (primary) ACCENT else PANEL)
            setPadding(dp(12), dp(5), dp(12), dp(5))
            setOnClickListener { action() }
        }

    private fun LinearLayout.block(view: View, top: Int = 8) {
        addView(view, LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(top) })
    }

    private fun basePage() {
        val scroll = ScrollView(this).apply {
            isFillViewport = true
            setBackgroundColor(WALL)
            ViewCompat.setOnApplyWindowInsetsListener(this) { view, insets ->
                val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
                insets
            }
        }
        page = column().apply { setPadding(dp(16), dp(14), dp(16), dp(16)) }
        scroll.addView(page)
        setContentView(scroll)
        page.block(text("Piik  ·  Chamada em grupo", 20f, bold = true), 0)
    }

    private fun input(hint: String, type: Int, length: Int) = EditText(this).apply {
        this.hint = hint
        inputType = type
        setSingleLine(true)
        filters = arrayOf(InputFilter.LengthFilter(length))
        setTextColor(TEXT)
        setHintTextColor(MUTED)
    }

    private fun showLobby() {
        basePage()
        page.block(text("Salas", 30f, bold = true), 24)
        page.block(text("Crie uma sala ou digite o código de quem convidou você.", 14f, MUTED))
        val name = input("Seu nome", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_WORDS, 32)
        name.setText(getPreferences(Context.MODE_PRIVATE).getString("name", ""))
        val code = input("Código da sala", InputType.TYPE_CLASS_NUMBER, 4)
        val create = button("Criar sala", true) { enter(name.text.toString(), null) }
        val join = button("Entrar na sala") { enter(name.text.toString(), code.text.toString()) }
        page.block(name, 18)
        page.block(create)
        page.block(code, 18)
        page.block(join)
        status = text("", 14f, ALARM)
        page.block(status)
    }

    private fun enter(name: String, code: String?) {
        if (connecting || room != null) return
        if (name.isBlank() || (code != null && !code.matches(Regex("[1-9]\\d{3}")))) {
            status.text = "Digite seu nome e, para entrar, o código de quatro dígitos."
            return
        }
        connecting = true
        status.text = "Conectando…"
        scope.launch {
            val active = LiveKit.create(applicationContext, RoomOptions(adaptiveStream = true, dynacast = true))
            try {
                val admission = withContext(Dispatchers.IO) { requestAdmission(name.trim(), code) }
                active.connect(admission.getString("url"), admission.getString("token"))
                room = active
                getPreferences(Context.MODE_PRIVATE).edit().putString("name", name.trim()).apply()
                showCall(admission.getString("code"))
                events = launch {
                    active.events.collect { event ->
                        when (event) {
                            is RoomEvent.Disconnected -> if (room === active) {
                                leave("A chamada foi encerrada.")
                            }
                            is RoomEvent.DataReceived -> if (event.topic == CHAT_TOPIC &&
                                event.participant != null && event.data.size <= 1600
                            ) appendMessage(label(event.participant!!), event.data.decodeToString())
                            is RoomEvent.Reconnecting -> status.text = "Reconectando…"
                            is RoomEvent.Reconnected -> { status.text = ""; refresh() }
                            is RoomEvent.ParticipantConnected, is RoomEvent.ParticipantDisconnected,
                            is RoomEvent.TrackPublished, is RoomEvent.TrackUnpublished, is RoomEvent.TrackSubscribed,
                            is RoomEvent.TrackUnsubscribed, is RoomEvent.TrackMuted, is RoomEvent.TrackUnmuted -> refresh()
                            else -> Unit
                        }
                    }
                }
                refresh()
            } catch (cancelled: CancellationException) {
                active.release()
                throw cancelled
            } catch (failure: Exception) {
                if (room === active) releaseRoom() else active.release()
                showLobby()
                status.text = failure.message?.takeIf { it.startsWith("Sala não encontrada") }
                    ?: "Não foi possível conectar à sala. Tente novamente."
            } finally {
                connecting = false
            }
        }
    }

    private fun requestAdmission(name: String, code: String?): JSONObject {
        val path = if (code == null) "/api/rooms" else "/api/rooms/join"
        val connection = URI(BuildConfig.PIIK_SERVER + path).toURL().openConnection() as HttpURLConnection
        try {
            connection.instanceFollowRedirects = false
            connection.connectTimeout = 8_000
            connection.readTimeout = 8_000
            connection.requestMethod = "POST"
            connection.doOutput = true
            connection.setRequestProperty("Content-Type", "application/json")
            val payload = JSONObject().put("name", name).put("code", code)
            connection.outputStream.use { it.write(payload.toString().encodeToByteArray()) }
            if (connection.responseCode == 404) throw IllegalStateException("Sala não encontrada. Confira o código.")
            check(connection.responseCode in 200..299)
            return connection.inputStream.bufferedReader().use { JSONObject(it.readText()) }
        } finally {
            connection.disconnect()
        }
    }

    private fun showCall(code: String) {
        basePage()
        page.block(text("Sala $code", 14f, ACCENT, true), 22)
        page.block(text("Transmissões", 30f, bold = true), 2)
        page.block(button("Copiar código") {
            val clipboard = getSystemService(android.content.ClipboardManager::class.java)
            clipboard.setPrimaryClip(android.content.ClipData.newPlainText("Código da sala", code))
            status.text = "Código copiado."
        })
        status = text("", 14f, MUTED)
        micButton = button("Ligar microfone") { toggleMicrophone() }
        shareButton = button("Compartilhar tela", true) { toggleShare() }
        val controls = LinearLayout(this)
        controls.addView(micButton, LinearLayout.LayoutParams(0, dp(48), 1f).apply { marginEnd = dp(4) })
        controls.addView(shareButton, LinearLayout.LayoutParams(0, dp(48), 1f).apply { marginStart = dp(4) })
        page.block(controls)
        mixButton = button("Incluir som do aparelho") { toggleMix() }
        page.block(mixButton)
        backButton = button("Voltar à grade") { focused = null; refresh() }
        stage = column()
        page.block(backButton)
        page.block(stage)
        people = text("", 13f, MUTED)
        page.block(people)
        page.block(status)
        val chat = column().apply { visibility = View.GONE }
        chatLog = text("", 14f)
        chat.block(chatLog)
        val message = input("Mensagem", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES, 400)
        chat.block(message)
        chat.block(button("Enviar") { send(message) })
        page.block(button("Bate-papo") { chat.visibility = if (chat.visibility == View.VISIBLE) View.GONE else View.VISIBLE })
        page.block(chat)
        page.block(button("Sair da chamada") { leave() })
    }

    private fun label(p: Participant) = p.name?.takeIf { it.isNotBlank() } ?: "Participante"

    private data class Screen(val participant: Participant, val publication: TrackPublication, val track: VideoTrack?) {
        val id: String get() = publication.sid
    }

    private fun refresh() {
        val active = room ?: return
        val local = active.localParticipant
        val participants = listOf(local) + active.remoteParticipants.values
        val available = participants.mapNotNull { person ->
            person.getTrackPublication(Track.Source.SCREEN_SHARE)?.let { Screen(person, it, it.track as? VideoTrack) }
        }
        if (available.none { it.id == focused }) focused = null
        if (available.none { it.id == screenSound }) screenSound = null
        val mic = local.isMicrophoneEnabled
        val sharing = local.isScreenShareEnabled
        if ((!mic || !sharing) && mixer != null) stopMix()
        micButton.text = if (mic) "Mutar microfone" else "Ligar microfone"
        micButton.isEnabled = !changingMic
        shareButton.text = if (sharing) "Parar transmissão" else "Compartilhar tela"
        shareButton.isEnabled = !changingShare
        mixButton.visibility = if (mic && sharing) View.VISIBLE else View.GONE
        mixButton.text = if (mixer == null) "Incluir som do aparelho na voz" else "Desligar som do aparelho"
        backButton.visibility = if (focused == null) View.GONE else View.VISIBLE
        people.text = "Na chamada: " + participants.joinToString(", ") { label(it) }
        active.remoteParticipants.values.forEach { participant ->
            val screenId = available.find { it.participant === participant }?.id
            val sound = participant.getTrackPublication(Track.Source.SCREEN_SHARE_AUDIO)?.track as? RemoteAudioTrack
            sound?.setVolume(if (screenId != null && screenId == screenSound &&
                (focused == null || focused == screenId)) 1.0 else 0.0)
        }
        renderScreens(if (focused == null) available else available.filter { it.id == focused })
        audioButtons.forEach { (id, button) ->
            button.text = if (screenSound == id) "Silenciar tela" else "Ouvir tela"
        }
    }

    private fun renderScreens(screens: List<Screen>, force: Boolean = false) {
        if (!force && screens == displayed && stage.childCount > 0) return
        releaseRenderers()
        audioButtons.clear()
        stage.removeAllViews()
        displayed = screens
        val active = room ?: return
        if (screens.isEmpty()) {
            stage.block(text("Nenhuma tela ao vivo. Você já está na chamada.", 15f, MUTED), 16)
            return
        }
        val columns = if (screens.size == 1) 1 else 2
        val height = (resources.displayMetrics.widthPixels - dp(32)) / columns * 9 / 16
        for (pair in screens.chunked(columns)) {
            val row = LinearLayout(this)
            for (screen in pair) {
                val tile = column().apply { background = surface(PANEL) }
                val picture = FrameLayout(this).apply {
                    setBackgroundColor(Color.BLACK)
                    contentDescription = "Tela de ${label(screen.participant)}"
                    setOnClickListener {
                        focused = if (focused == screen.id) null else screen.id
                        refresh()
                    }
                }
                val track = screen.track
                if (track == null) {
                    picture.addView(text("Conectando à tela…", 13f, MUTED), FrameLayout.LayoutParams(-2, -2, Gravity.CENTER))
                } else {
                    val renderer = TextureViewRenderer(this)
                    active.initVideoRenderer(renderer)
                    picture.addView(renderer, FrameLayout.LayoutParams(-1, -1))
                    track.addRenderer(renderer)
                    players.add(track to renderer)
                }
                tile.addView(picture, LinearLayout.LayoutParams(-1, height))
                tile.block(button(if (focused == screen.id) label(screen.participant) else "Ampliar: ${label(screen.participant)}") {
                    focused = if (focused == screen.id) null else screen.id
                    refresh()
                }, 0)
                if (screen.participant !== active.localParticipant) {
                    val sound = button(if (screenSound == screen.id) "Silenciar tela" else "Ouvir tela") {
                        screenSound = if (screenSound == screen.id) null else screen.id
                        refresh()
                    }
                    audioButtons[screen.id] = sound
                    tile.block(sound, 0)
                }
                row.addView(tile, LinearLayout.LayoutParams(0, -2, 1f).apply { marginEnd = dp(4) })
            }
            if (pair.size < columns) row.addView(View(this), LinearLayout.LayoutParams(0, 0, 1f))
            stage.block(row)
        }
    }

    private fun toggleShare() {
        val active = room ?: return
        if (changingShare) return
        status.text = ""
        changingShare = true
        refresh()
        if (active.localParticipant.isScreenShareEnabled) {
            scope.launch {
                stopMix()
                try {
                    active.localParticipant.setScreenShareEnabled(false)
                } catch (cancelled: CancellationException) {
                    throw cancelled
                } catch (_: Exception) {
                    if (room === active) status.text = "Não foi possível parar a transmissão."
                } finally {
                    if (room === active) { changingShare = false; refresh() }
                }
            }
        } else {
            val manager = getSystemService(MediaProjectionManager::class.java)
            projectionRoom = active
            screenPermission.launch(manager.createScreenCaptureIntent())
        }
    }

    private fun toggleMicrophone() {
        val active = room ?: return
        if (changingMic) return
        if (active.localParticipant.isMicrophoneEnabled) setMicrophone(false)
        else if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) setMicrophone(true)
        else {
            microphoneRoom = active
            microphonePermission.launch(Manifest.permission.RECORD_AUDIO)
        }
    }

    private fun setMicrophone(enabled: Boolean) {
        val active = room ?: return
        changingMic = true
        status.text = ""
        scope.launch {
            val service = Intent(this@MainActivity, VoiceService::class.java)
            try {
                if (enabled) startForegroundService(service) else stopMix()
                if (!active.localParticipant.setMicrophoneEnabled(enabled)) {
                    status.text = "Não foi possível alterar o microfone."
                }
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (_: Exception) {
                if (room === active) status.text = "Não foi possível alterar o microfone."
            } finally {
                if (room === active) {
                    if (!active.localParticipant.isMicrophoneEnabled) stopService(service)
                    changingMic = false
                    refresh()
                }
            }
        }
        refresh()
    }

    private fun toggleMix() {
        val local = room?.localParticipant ?: return
        if (mixer != null) {
            stopMix()
        } else if (local.isMicrophoneEnabled && local.isScreenShareEnabled) {
            if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                status.text = "Permita o acesso ao microfone para incluir o som do aparelho."
                return
            }
            val microphone = local.getTrackPublication(Track.Source.MICROPHONE)?.track as? LocalAudioTrack ?: return
            val screen = local.getTrackPublication(Track.Source.SCREEN_SHARE)?.track
            val capture = try {
                ScreenAudioCapturer.createFromScreenShareTrack(screen)
            } catch (_: SecurityException) {
                null
            }
            if (capture == null) {
                status.text = "O som do aparelho não está disponível para esta captura."
                return
            }
            capture.gain = 0.25f
            microphone.setAudioBufferCallback(capture)
            mixedTrack = microphone
            mixer = capture
            status.text = "Som do aparelho ligado. Alguns aplicativos não permitem compartilhar o som."
        }
        refresh()
    }

    private fun stopMix() {
        mixedTrack?.setAudioBufferCallback(null)
        mixedTrack = null
        mixer?.releaseAudioResources()
        mixer = null
    }

    private fun appendMessage(author: String, text: String) {
        if (text.isBlank() || text.length > 400) return
        messages.add("$author: $text")
        if (messages.size > 40) messages.removeAt(0)
        chatLog.text = messages.joinToString("\n\n")
    }

    private fun send(field: EditText) {
        val active = room ?: return
        val text = field.text.toString().trim()
        if (text.isEmpty() || !field.isEnabled) return
        field.isEnabled = false
        scope.launch {
            val sent = active.localParticipant.publishData(text.encodeToByteArray(), topic = CHAT_TOPIC).isSuccess
            if (room === active) {
                if (sent) { appendMessage(label(active.localParticipant), text); field.text.clear() }
                else status.text = "Não foi possível enviar a mensagem."
                field.isEnabled = true
            }
        }
    }

    private fun releaseRenderers() {
        for ((track, renderer) in players) { track.removeRenderer(renderer); renderer.release() }
        players.clear()
    }

    private fun releaseRoom() {
        events?.cancel()
        events = null
        stopMix()
        releaseRenderers()
        stopService(Intent(this, VoiceService::class.java))
        val active = room
        room = null
        active?.release()
        focused = null
        screenSound = null
        projectionRoom = null
        microphoneRoom = null
        displayed = emptyList()
        messages.clear()
        changingMic = false
        changingShare = false
    }

    private fun leave(message: String = "") {
        releaseRoom()
        showLobby()
        status.text = message
    }
}
