package tv.piik.grupo

import android.Manifest
import android.animation.ValueAnimator
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.ColorStateList
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.media.projection.MediaProjectionManager
import android.net.Uri
import android.os.Bundle
import android.text.InputFilter
import android.text.InputType
import android.text.SpannableString
import android.text.Spanned
import android.text.style.ForegroundColorSpan
import android.util.LruCache
import android.view.Gravity
import android.view.View
import android.view.animation.PathInterpolator
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.RadioButton
import android.widget.RadioGroup
import android.widget.ScrollView
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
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

private const val CHAT_TOPIC = "piik-grupo.chat"
private const val THEME_KEY = "sofa-on.dark"

private data class Palette(
    val wall: Int,
    val surface: Int,
    val raised: Int,
    val outline: Int,
    val text: Int,
    val muted: Int,
    val accent: Int,
    val onAccent: Int,
    val accentText: Int,
    val error: Int,
    val sofa: Int,
    val arm: Int,
    val speaking: Int,
)

private val lightPalette = Palette(
    wall = 0xfff3f6fc.toInt(), surface = Color.WHITE, raised = 0xffedf2fc.toInt(), outline = 0xff8b9bb9.toInt(),
    text = 0xff14213c.toInt(), muted = 0xff51617c.toInt(), accent = 0xff155eef.toInt(), onAccent = Color.WHITE,
    accentText = 0xff164ab6.toInt(), error = 0xffa72544.toInt(),
    sofa = 0xffd5e3fd.toInt(), arm = 0xffa7c3fd.toInt(), speaking = 0xff087c58.toInt(),
)

private val darkPalette = Palette(
    wall = 0xff0a090d.toInt(), surface = 0xff13111a.toInt(), raised = 0xff1d1929.toInt(), outline = 0xff756689.toInt(),
    text = 0xfff5f0fd.toInt(), muted = 0xffb9aecb.toInt(), accent = 0xffa78bfa.toInt(), onAccent = 0xff170f26.toInt(),
    accentText = 0xffd2c0ff.toInt(), error = 0xffffacbb.toInt(),
    sofa = 0xff32234a.toInt(), arm = 0xff543c76.toInt(), speaking = 0xff73ddb6.toInt(),
)

class MainActivity : ComponentActivity() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val revealCurve = PathInterpolator(0.2f, 0.75f, 0.25f, 1f)
    private val api = SofaApi()
    private val profileIcons = LruCache<String, Bitmap>(24)
    private var useProfile = true
    private var dark = false
    private val palette get() = if (dark) darkPalette else lightPalette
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
    private var displayed = emptyList<Screen>()
    private var displayedSeats = emptyList<Seat>()

    private lateinit var page: LinearLayout
    private lateinit var status: TextView
    private lateinit var micButton: Button
    private lateinit var shareButton: Button
    private lateinit var mixButton: Button
    private lateinit var backButton: Button
    private lateinit var sofas: LinearLayout
    private lateinit var sofaHeading: TextView
    private lateinit var stage: LinearLayout
    private lateinit var chatLog: LinearLayout
    private lateinit var chatEmpty: TextView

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

    private fun isSystemDark() =
        (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES

    override fun onDestroy() {
        scope.cancel()
        releaseRoom()
        super.onDestroy()
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

    private fun column() = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }

    private fun row() = LinearLayout(this).apply { gravity = Gravity.CENTER_VERTICAL }

    private fun surface(color: Int, radius: Int = 12, outline: Int? = null) = GradientDrawable().apply {
        setColor(color)
        cornerRadius = dp(radius).toFloat()
        if (outline != null) setStroke(dp(1), outline)
    }

    private fun text(value: String, size: Float, color: Int = palette.text, bold: Boolean = false) =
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
            minimumHeight = dp(48)
            minimumWidth = dp(48)
            val ink = if (primary) palette.onAccent else palette.text
            setTextColor(ink)
            background = RippleDrawable(
                ColorStateList.valueOf((ink and 0x00ffffff) or 0x22000000),
                surface(if (primary) palette.accent else palette.raised),
                null,
            )
            setPadding(dp(12), dp(5), dp(12), dp(5))
            setOnClickListener { action() }
        }

    private fun LinearLayout.block(view: View, top: Int = 8) {
        addView(view, LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(top) })
    }

    private fun View.reveal(offset: Int = 8, duration: Long = 240, delay: Long = 0) {
        animate().cancel()
        if (!ValueAnimator.areAnimatorsEnabled()) {
            alpha = 1f
            translationY = 0f
            return
        }
        alpha = 0.35f
        translationY = dp(offset).toFloat()
        animate().alpha(1f).translationY(0f)
            .setDuration(duration).setStartDelay(delay).setInterpolator(revealCurve).start()
    }

    private fun basePage(toggleTheme: (() -> Unit)? = null) {
        val scroll = ScrollView(this).apply {
            isFillViewport = true
            setBackgroundColor(palette.wall)
            ViewCompat.setOnApplyWindowInsetsListener(this) { view, insets ->
                val bars = insets.getInsets(
                    WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime(),
                )
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
                insets
            }
        }
        page = column().apply { setPadding(dp(16), dp(14), dp(16), dp(24)) }
        scroll.addView(page)
        setContentView(scroll)
        WindowCompat.getInsetsController(window, scroll).apply {
            isAppearanceLightStatusBars = !dark
            isAppearanceLightNavigationBars = !dark
        }
        val header = row()
        val mark = ImageView(this).apply {
            setImageResource(R.drawable.sofa_mark)
            setColorFilter(palette.onAccent)
            background = surface(palette.accent, 12)
        }
        header.addView(mark, LinearLayout.LayoutParams(dp(40), dp(40)))
        header.addView(text(getString(R.string.app_name), 22f, bold = true),
            LinearLayout.LayoutParams(0, -2, 1f).apply { marginStart = dp(10) })
        if (toggleTheme != null) {
            val theme = button(if (dark) "Claro" else "Escuro", action = toggleTheme)
            theme.contentDescription = if (dark) "Ativar modo claro" else "Ativar modo escuro"
            header.addView(theme)
        }
        page.block(header, 0)
        mark.reveal(offset = 4, duration = 220)
    }

    private fun input(hint: String, type: Int, length: Int) = EditText(this).apply {
        this.hint = hint
        inputType = type
        setSingleLine(true)
        filters = arrayOf(InputFilter.LengthFilter(length))
        setTextColor(palette.text)
        setHintTextColor(palette.muted)
        background = surface(palette.surface, outline = palette.outline)
        minimumHeight = dp(48)
        setPadding(dp(12), dp(8), dp(12), dp(8))
    }

    private fun showLobby(draftName: String? = null, draftCode: String? = null, joining: Boolean = draftCode != null) {
        val prefs = getPreferences(Context.MODE_PRIVATE)
        dark = prefs.getBoolean(THEME_KEY, isSystemDark())
        val name = input("Como quer aparecer?", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_WORDS, 32).apply {
            id = View.generateViewId()
            setText(draftName ?: prefs.getString("name", ""))
        }
        val code = input("1234", InputType.TYPE_CLASS_NUMBER, 4).apply {
            id = View.generateViewId()
            setText(draftCode)
        }
        val mode = RadioGroup(this).apply { orientation = LinearLayout.HORIZONTAL }
        val createChoice = RadioButton(this)
        val joinChoice = RadioButton(this)
        for ((choice, label) in listOf(createChoice to "Criar sala", joinChoice to "Entrar com código")) {
            choice.id = View.generateViewId()
            choice.text = label
            choice.setTextColor(palette.text)
            choice.buttonTintList = ColorStateList.valueOf(palette.accent)
            choice.minimumHeight = dp(48)
            mode.addView(choice, RadioGroup.LayoutParams(0, -2, 1f))
        }
        basePage {
            if (!connecting) {
                prefs.edit().putBoolean(THEME_KEY, !dark).apply()
                showLobby(name.text.toString(), code.text.toString(), mode.checkedRadioButtonId == joinChoice.id)
            }
        }
        val heading = text("Puxa o sofá.", 37f, bold = true)
        val intro = text("Reúna a galera, converse e veja várias telas na mesma sala.", 16f, palette.muted)
        page.block(heading, 26)
        page.block(intro, 5)
        heading.reveal(duration = 330)
        intro.reveal(duration = 300, delay = 55)

        val form = column().apply {
            background = surface(palette.surface, 22)
            setPadding(dp(16), dp(18), dp(16), dp(18))
        }
        form.block(text("Sua próxima chamada", 22f, bold = true), 0)
        form.block(text("Entre como visitante, só com seu nome.", 14f, palette.muted), 4)
        form.block(mode, 12)
        form.block(text("Seu nome", 14f, bold = true).apply { labelFor = name.id }, 10)
        form.block(name, 4)
        val codeLabel = text("Código da sala", 14f, bold = true).apply { labelFor = code.id }
        form.block(codeLabel, 12)
        form.block(code, 4)
        status = text("", 14f, palette.error)
        form.block(status)
        val submit = button("Criar sala", true) {
            enter(name.text.toString(), code.text.toString().takeIf { mode.checkedRadioButtonId == joinChoice.id })
        }
        form.block(submit, 12)
        mode.setOnCheckedChangeListener { _, checked ->
            val hasCode = checked == joinChoice.id
            val visibility = if (hasCode) View.VISIBLE else View.GONE
            codeLabel.visibility = visibility
            code.visibility = visibility
            if (hasCode) code.reveal(offset = 4, duration = 170)
            submit.text = if (hasCode) "Entrar na sala" else "Criar sala"
            if (!connecting) status.text = ""
        }
        mode.check(if (joining) joinChoice.id else createChoice.id)
        page.block(form, 24)
        form.reveal(duration = 320, delay = 95)
        val account = column().apply { visibility = View.GONE }
        form.block(account, 16)
        val lobbyPage = page
        scope.launch {
            val response = withContext(Dispatchers.IO) { runCatching { api.account() }.getOrNull() }
            if (response?.optBoolean("googleEnabled") == true && page === lobbyPage && room == null) {
                renderAccount(account, name, response.optJSONObject("profile"))
            }
        }
    }

    private fun renderAccount(panel: LinearLayout, name: EditText, profile: JSONObject?, notice: String = "") {
        panel.removeAllViews()
        panel.visibility = View.VISIBLE
        if (profile != null) {
            val display = profile.optString("displayName")
            if (name.text.isBlank() && display.isNotBlank()) name.setText(display)
            panel.block(text(if (display.isBlank()) "Perfil conectado" else "Perfil de $display", 15f, bold = true), 0)
            panel.block(CheckBox(this).apply {
                text = "Usar meu perfil na sala"
                setTextColor(palette.text)
                buttonTintList = ColorStateList.valueOf(palette.accent)
                isChecked = useProfile
                minimumHeight = dp(48)
                setOnCheckedChangeListener { _, checked -> useProfile = checked }
            })
            val feedback = text(notice, 13f, palette.muted)
            lateinit var exit: Button
            exit = button("Desconectar perfil") {
                exit.isEnabled = false
                scope.launch {
                    val disconnected = withContext(Dispatchers.IO) { runCatching { api.signOut() }.isSuccess }
                    if (disconnected) renderAccount(panel, name, null, "Perfil desconectado.")
                    else feedback.text = "Não foi possível desconectar agora."
                    exit.isEnabled = true
                }
            }
            panel.block(exit)
            panel.block(feedback, 4)
            return
        }
        val controls = column().apply { visibility = View.GONE }
        panel.block(button("Conectar perfil Google") {
            controls.visibility = if (controls.visibility == View.VISIBLE) View.GONE else View.VISIBLE
            if (controls.visibility == View.VISIBLE) controls.reveal(offset = 4)
        }, 0)
        panel.block(controls)
        controls.block(text("No navegador, entre com Google e gere um código em Conta e dispositivos.", 13f, palette.muted), 2)
        val feedback = text(notice, 13f, palette.muted)
        controls.block(button("Abrir Sofá On no navegador") {
            runCatching { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(api.origin))) }
                .onFailure { feedback.text = "Abra ${api.origin} no navegador." }
        })
        val code = input("Código de conexão", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS, 24)
        controls.block(code)
        lateinit var connect: Button
        connect = button("Conectar") {
            val value = code.text.toString().trim()
            if (value.length != 24) {
                feedback.text = "Cole o código gerado no navegador."
            } else {
                connect.isEnabled = false
                scope.launch {
                    val result = withContext(Dispatchers.IO) { runCatching { api.connect(value) } }
                    val connected = result.getOrNull()?.optJSONObject("profile")
                    if (connected != null) {
                        useProfile = true
                        renderAccount(panel, name, connected, "Perfil conectado.")
                    } else {
                        feedback.text = "Código inválido, usado ou expirado. Gere outro no navegador."
                    }
                    connect.isEnabled = true
                }
            }
        }
        controls.block(connect)
        controls.block(feedback, 4)
    }

    private fun enter(name: String, code: String?) {
        if (connecting || room != null) return
        if (name.isBlank() || (code != null && !code.matches(Regex("[1-9]\\d{3}")))) {
            status.setTextColor(palette.error)
            status.text = "Digite seu nome e, para entrar, o código de quatro dígitos."
            return
        }
        connecting = true
        status.setTextColor(palette.muted)
        status.text = "Conectando…"
        val guest = !useProfile
        scope.launch {
            val active = LiveKit.create(applicationContext, RoomOptions(adaptiveStream = true, dynacast = true))
            try {
                val admission = withContext(Dispatchers.IO) { api.admit(name.trim(), code, guest) }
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
                            ) appendMessage(event.participant!!, event.data.decodeToString())
                            is RoomEvent.Reconnecting -> status.text = "Reconectando…"
                            is RoomEvent.Reconnected -> { status.text = ""; refresh() }
                            is RoomEvent.ParticipantConnected, is RoomEvent.ParticipantDisconnected,
                            is RoomEvent.TrackPublished, is RoomEvent.TrackUnpublished, is RoomEvent.TrackSubscribed,
                            is RoomEvent.TrackUnsubscribed, is RoomEvent.TrackMuted, is RoomEvent.TrackUnmuted,
                            is RoomEvent.ActiveSpeakersChanged, is RoomEvent.ParticipantAttributesChanged -> refresh()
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
                showLobby(name, code)
                status.text = failure.message?.takeIf { it.startsWith("Sala não encontrada") }
                    ?: "Não foi possível conectar à sala. Tente novamente."
            } finally {
                connecting = false
            }
        }
    }

    private fun showCall(code: String) {
        basePage()
        status = text("", 14f, palette.muted)
        val roomBar = row()
        roomBar.addView(text("Sala $code", 16f, palette.accentText, true),
            LinearLayout.LayoutParams(0, -2, 1f))
        roomBar.addView(button("Copiar código") {
            val clipboard = getSystemService(android.content.ClipboardManager::class.java)
            clipboard.setPrimaryClip(android.content.ClipData.newPlainText("Código da sala", code))
            status.text = "Código copiado."
            status.reveal(offset = 4, duration = 180)
        })
        page.block(roomBar, 20)
        roomBar.reveal(offset = 5, duration = 190)
        page.block(text("Transmissões", 30f, bold = true), 14)
        backButton = button("Voltar à grade") { focused = null; refresh() }
        stage = column()
        page.block(backButton)
        page.block(stage, 4)

        micButton = button("Ligar microfone") { toggleMicrophone() }
        shareButton = button("Compartilhar tela", true) { toggleShare() }
        val controls = row()
        controls.addView(shareButton, LinearLayout.LayoutParams(0, -2, 1f).apply { marginEnd = dp(4) })
        controls.addView(micButton, LinearLayout.LayoutParams(0, -2, 1f).apply { marginStart = dp(4) })
        page.block(controls, 14)
        mixButton = button("Incluir som do aparelho") { toggleMix() }
        page.block(mixButton)
        page.block(status)

        val people = column().apply {
            background = surface(palette.surface, 20)
            setPadding(dp(14), dp(14), dp(14), dp(16))
        }
        sofaHeading = text("No sofá", 18f, bold = true)
        sofas = column()
        people.block(sofaHeading, 0)
        people.block(sofas, 5)
        page.block(people, 12)

        val chat = column().apply {
            visibility = View.GONE
            background = surface(palette.surface, 20)
            setPadding(dp(14), dp(12), dp(14), dp(14))
        }
        chatLog = column()
        chatEmpty = text("Sinta-se em casa. Diga olá.", 14f, palette.muted)
        chatLog.block(chatEmpty, 0)
        chat.block(chatLog)
        val message = input("Mensagem", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES, 400)
        chat.block(message)
        chat.block(button("Enviar") { send(message) })
        page.block(button("Bate-papo") {
            val opening = chat.visibility != View.VISIBLE
            chat.visibility = if (opening) View.VISIBLE else View.GONE
            if (opening) chat.reveal(offset = 5, duration = 190)
        })
        page.block(chat)
        page.block(button("Sair da chamada") { leave() })
    }

    private fun label(p: Participant) = p.name?.takeIf { it.isNotBlank() } ?: "Participante"

    private data class Screen(val participant: Participant, val publication: TrackPublication, val track: VideoTrack?) {
        val id: String get() = publication.sid
    }

    private data class Seat(
        val participant: Participant, val name: String, val local: Boolean, val presenting: Boolean, val speaking: Boolean,
        val color: String?, val icon: String?,
    )

    private fun profileColor(color: String?): Int = when (color) {
        "azul" -> if (dark) 0xffaac1ff.toInt() else 0xff1949af.toInt()
        "roxo" -> if (dark) 0xffd2b9ff.toInt() else 0xff6336ac.toInt()
        "rosa" -> if (dark) 0xffffadc8.toInt() else 0xffa6235c.toInt()
        "verde" -> if (dark) 0xff83e5bf.toInt() else 0xff086149.toInt()
        "laranja" -> if (dark) 0xffffd09c.toInt() else 0xff90440d.toInt()
        else -> palette.text
    }

    private fun renderSofas(participants: List<Participant>, local: Participant) {
        val seats = participants.map {
            Seat(it, label(it), it === local, it.isScreenShareEnabled, it.isSpeaking,
                it.attributes["sofa.color"], it.attributes["sofa.icon"])
        }
        val previous = displayedSeats
        if (seats == previous) return
        displayedSeats = seats
        val count = seats.size
        sofaHeading.text = "No sofá · $count"
        sofas.removeAllViews()
        for (pair in seats.chunked(2)) {
            val couch = FrameLayout(this)
            val cushions = row().apply {
                background = surface(palette.sofa, 20)
                setPadding(dp(16), dp(12), dp(16), dp(10))
            }
            for (seat in pair) {
                val name = if (seat.local) "${seat.name} (você)" else seat.name
                val activity = listOfNotNull(
                    "Transmitindo".takeIf { seat.presenting },
                    "Falando".takeIf { seat.speaking },
                ).joinToString(" · ")
                val chair = column().apply { gravity = Gravity.CENTER_HORIZONTAL }
                val avatar = FrameLayout(this).apply {
                    background = surface(palette.accent, 22, outline = palette.speaking.takeIf { seat.speaking })
                    importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
                    clipToOutline = true
                }
                avatar.addView(text(seat.name.firstOrNull()?.uppercase() ?: "?", 18f, palette.onAccent, true).apply {
                    gravity = Gravity.CENTER
                }, FrameLayout.LayoutParams(-1, -1))
                seat.icon?.let { id ->
                    scope.launch {
                        val image = profileIcons.get(id) ?: withContext(Dispatchers.IO) { runCatching { api.icon(id) }.getOrNull() }
                            ?.also { profileIcons.put(id, it) }
                        if (image != null) {
                            avatar.addView(ImageView(this@MainActivity).apply {
                                scaleType = ImageView.ScaleType.CENTER_CROP
                                setImageBitmap(image)
                            }, FrameLayout.LayoutParams(-1, -1).apply { setMargins(dp(2), dp(2), dp(2), dp(2)) })
                        }
                    }
                }
                chair.addView(avatar, LinearLayout.LayoutParams(dp(42), dp(42)))
                chair.block(text(name, 13f, profileColor(seat.color), true).apply { gravity = Gravity.CENTER }, 5)
                if (activity.isNotEmpty()) {
                    chair.block(text(activity, 11f, palette.accentText).apply { gravity = Gravity.CENTER }, 2)
                }
                cushions.addView(chair, LinearLayout.LayoutParams(0, -2, 1f))
                val earlier = previous.firstOrNull { it.participant === seat.participant }
                if (earlier == null) chair.reveal(offset = -7, duration = 280)
                else if (seat.speaking && !earlier.speaking) avatar.reveal(offset = 3, duration = 170)
            }
            if (pair.size == 1) cushions.addView(View(this), LinearLayout.LayoutParams(0, 0, 1f))
            couch.addView(cushions, FrameLayout.LayoutParams(-1, -2))
            for (edge in listOf(Gravity.START, Gravity.END)) {
                val arm = View(this).apply { background = surface(palette.arm, 9) }
                couch.addView(arm, FrameLayout.LayoutParams(dp(14), dp(36), edge or Gravity.BOTTOM))
            }
            sofas.block(couch, 10)
        }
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
        renderSofas(participants, local)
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
        val layoutChanged = !force && screens.map(Screen::id) != displayed.map(Screen::id)
        releaseRenderers()
        audioButtons.clear()
        stage.removeAllViews()
        displayed = screens
        val active = room ?: return
        if (screens.isEmpty()) {
            val empty = text("Nenhuma tela ao vivo.\nAs transmissões da sala aparecem aqui.", 16f, palette.muted).apply {
                gravity = Gravity.CENTER
                background = surface(palette.surface, 20)
                setPadding(dp(16), dp(38), dp(16), dp(38))
            }
            stage.block(empty, 12)
            if (!force) empty.reveal()
            return
        }
        val columns = if (screens.size == 1) 1 else 2
        val height = (resources.displayMetrics.widthPixels - dp(32)) / columns * 9 / 16
        for (pair in screens.chunked(columns)) {
            val row = row()
            for (screen in pair) {
                val tile = column().apply { background = surface(palette.surface); clipToOutline = true }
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
                    picture.addView(text("Conectando à tela…", 13f, Color.WHITE), FrameLayout.LayoutParams(-2, -2, Gravity.CENTER))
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
                if (layoutChanged) tile.reveal(offset = 5, duration = 180)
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

    private fun appendMessage(participant: Participant, content: String) {
        if (content.isBlank() || content.length > 400) return
        chatLog.removeView(chatEmpty)
        if (chatLog.childCount >= 40) chatLog.removeViewAt(0)
        val author = label(participant)
        val message = text("", 14f).apply {
            text = SpannableString("$author: $content").apply {
                setSpan(ForegroundColorSpan(profileColor(participant.attributes["sofa.color"])),
                    0, author.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
            }
        }
        chatLog.block(message)
        if (chatLog.isShown) message.reveal(offset = 4, duration = 150)
    }

    private fun send(field: EditText) {
        val active = room ?: return
        val text = field.text.toString().trim()
        if (text.isEmpty() || !field.isEnabled) return
        field.isEnabled = false
        scope.launch {
            val sent = active.localParticipant.publishData(text.encodeToByteArray(), topic = CHAT_TOPIC).isSuccess
            if (room === active) {
                if (sent) { appendMessage(active.localParticipant, text); field.text.clear() }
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
        displayedSeats = emptyList()
        changingMic = false
        changingShare = false
    }

    private fun leave(message: String = "") {
        releaseRoom()
        showLobby()
        status.text = message
    }
}
