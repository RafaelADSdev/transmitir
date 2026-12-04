package tv.piik.grupo

import android.Manifest
import android.animation.ValueAnimator
import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.ColorStateList
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.Drawable
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.graphics.drawable.StateListDrawable
import android.media.AudioAttributes
import android.media.projection.MediaProjectionManager
import android.net.Uri
import android.os.Bundle
import android.text.InputFilter
import android.text.InputType
import android.text.TextUtils
import android.text.method.PasswordTransformationMethod
import android.util.LruCache
import android.view.Gravity
import android.view.View
import android.view.animation.PathInterpolator
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageButton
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
import androidx.core.widget.doAfterTextChanged
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialProviderConfigurationException
import androidx.credentials.exceptions.NoCredentialException
import com.google.android.gms.common.SignInButton
import io.livekit.android.LiveKit
import io.livekit.android.RoomOptions
import io.livekit.android.audio.ScreenAudioCapturer
import io.livekit.android.events.RoomEvent
import io.livekit.android.events.collect
import io.livekit.android.renderer.TextureViewRenderer
import io.livekit.android.room.Room
import io.livekit.android.room.participant.Participant
import io.livekit.android.room.track.LocalAudioTrack
import io.livekit.android.room.track.LocalVideoTrack
import io.livekit.android.room.track.RemoteAudioTrack
import io.livekit.android.room.track.Track
import io.livekit.android.room.track.TrackPublication
import io.livekit.android.room.track.VideoTrack
import io.livekit.android.room.track.screencapture.ScreenCaptureParams
import livekit.org.webrtc.ScreenCapturerAndroid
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
private val roomCodePattern = Regex("[1-9](?:\\d{3}|\\d{5})")
private const val ROOM_PASSWORD_MIN = 8
private const val ROOM_PASSWORD_LIMIT = 96

private data class Palette(
    val wall: Int,
    val surface: Int,
    val raised: Int,
    val line: Int,
    val outline: Int,
    val text: Int,
    val muted: Int,
    val accent: Int,
    val onAccent: Int,
    val accentText: Int,
    val accentSoft: Int,
    val error: Int,
    val errorSoft: Int,
    val sofa: Int,
    val cushion: Int,
    val arm: Int,
    val speaking: Int,
)

private val lightPalette = Palette(
    wall = 0xfff8faff.toInt(), surface = Color.WHITE, raised = 0xffeef3fb.toInt(),
    line = 0xffdce5f3.toInt(), outline = 0xff7f90ad.toInt(),
    text = 0xff111c33.toInt(), muted = 0xff4f5e77.toInt(), accent = 0xff155eef.toInt(), onAccent = Color.WHITE,
    accentText = 0xff164ab6.toInt(), accentSoft = 0xffe8f0ff.toInt(), error = 0xffa72544.toInt(), errorSoft = 0xffffeff3.toInt(),
    sofa = 0xffdce8ff.toInt(), cushion = 0xffc8daff.toInt(), arm = 0xffa7c3fd.toInt(), speaking = 0xff087c58.toInt(),
)

private val darkPalette = Palette(
    wall = 0xff0a090d.toInt(), surface = 0xff14111b.toInt(), raised = 0xff201a2b.toInt(),
    line = 0xff362c44.toInt(), outline = 0xff85749a.toInt(),
    text = 0xfff5f0fd.toInt(), muted = 0xffb9aecb.toInt(), accent = 0xffa78bfa.toInt(), onAccent = 0xff170f26.toInt(),
    accentText = 0xffd2c0ff.toInt(), accentSoft = 0xff281f3a.toInt(), error = 0xffffacbb.toInt(), errorSoft = 0xff361b29.toInt(),
    sofa = 0xff32234a.toInt(), cushion = 0xff40305b.toInt(), arm = 0xff543c76.toInt(), speaking = 0xff73ddb6.toInt(),
)

private enum class ButtonTone { FILLED, TONAL, OUTLINE, QUIET, DANGER }

class MainActivity : ComponentActivity() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val revealCurve = PathInterpolator(0.2f, 0.75f, 0.25f, 1f)
    private val api by lazy { SofaApi(applicationContext) }
    private val googleSignIn by lazy { SofaGoogleSignIn(applicationContext, api) }
    private val profileIcons = LruCache<String, Bitmap>(24)
    private var useProfile = true
    private var profileReady = false
    private var backFromProfile: (() -> Unit)? = null
    private var refreshRoomOnResume: (() -> Unit)? = null
    private var dark = false
    private val palette get() = if (dark) darkPalette else lightPalette
    private var room: Room? = null
    private var events: Job? = null
    private var connecting = false
    private var changingAccount = false
    private var changingMic = false
    private var changingShare = false
    private var projectionRoom: Room? = null
    private var microphoneRoom: Room? = null
    private var focused: String? = null
    private var screenSound: String? = null
    private var mixer: ScreenAudioCapturer? = null
    private var mixedTrack: LocalAudioTrack? = null
    private val players = mutableListOf<Pair<VideoTrack, TextureViewRenderer>>()
    private val audioButtons = mutableMapOf<String, ImageButton>()
    private var displayed = emptyList<Screen>()
    private var displayedSeats = emptyList<Seat>()
    private val seatViews = mutableMapOf<Participant, Pair<SofaFigure, TextView>>()

    private lateinit var root: FrameLayout
    private lateinit var chrome: LinearLayout
    private lateinit var toolbar: LinearLayout
    private lateinit var scroll: ScrollView
    private lateinit var page: LinearLayout
    private var dock: LinearLayout? = null
    private var lobbySubmit: Button? = null
    private lateinit var status: TextView
    private lateinit var micButton: Button
    private lateinit var shareButton: Button
    private lateinit var mixButton: Button
    private lateinit var backButton: Button
    private lateinit var sofas: LinearLayout
    private lateinit var sofaHeading: TextView
    private lateinit var liveCount: TextView
    private lateinit var stage: LinearLayout
    private lateinit var chatLog: LinearLayout
    private lateinit var chatEmpty: TextView
    private lateinit var chatScroll: ScrollView

    private val regular by lazy { resources.getFont(R.font.geist) }
    private val medium by lazy { Typeface.create(regular, 550, false) }
    private val strong by lazy { Typeface.create(regular, 720, false) }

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
        WindowCompat.setDecorFitsSystemWindows(window, false)
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (room != null) leave() else if (!connecting) backFromProfile?.invoke() ?: finish()
            }
        })
        showLobby()
    }

    override fun onResume() {
        super.onResume()
        refreshRoomOnResume?.invoke()
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        if (::toolbar.isInitialized) adjustWidth()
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
            typeface = if (bold) strong else regular
            includeFontPadding = false
            setLineSpacing(dp(2).toFloat(), 1f)
        }

    private fun heading(value: String, size: Float) = text(value, size, bold = true).apply {
        letterSpacing = if (size >= 28f) -.035f else -.02f
        ViewCompat.setAccessibilityHeading(this, true)
    }

    private fun feedback(value: String = "", color: Int = palette.muted) = text(value, 13f, color).apply {
        visibility = if (value.isBlank()) View.GONE else View.VISIBLE
        accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
        doAfterTextChanged { visibility = if (it.isNullOrBlank()) View.GONE else View.VISIBLE }
    }

    private fun buttonInk(tone: ButtonTone) = when (tone) {
        ButtonTone.FILLED -> palette.onAccent
        ButtonTone.DANGER -> palette.error
        ButtonTone.TONAL, ButtonTone.QUIET -> palette.accentText
        ButtonTone.OUTLINE -> palette.text
    }

    private fun buttonBackground(tone: ButtonTone, radius: Int = 13): Drawable {
        val color = when (tone) {
            ButtonTone.FILLED -> palette.accent
            ButtonTone.TONAL -> palette.accentSoft
            ButtonTone.DANGER -> palette.errorSoft
            ButtonTone.OUTLINE -> palette.surface
            ButtonTone.QUIET -> Color.TRANSPARENT
        }
        val border = palette.line.takeIf { tone == ButtonTone.OUTLINE }
        val states = StateListDrawable().apply {
            addState(intArrayOf(-android.R.attr.state_enabled), surface(palette.raised, radius))
            addState(intArrayOf(android.R.attr.state_focused), surface(color, radius, palette.accent))
            addState(intArrayOf(), surface(color, radius, border))
        }
        return RippleDrawable(ColorStateList.valueOf((buttonInk(tone) and 0x00ffffff) or 0x24000000), states,
            surface(Color.WHITE, radius))
    }

    private fun button(title: String, primary: Boolean = false, tone: ButtonTone = if (primary) ButtonTone.FILLED else ButtonTone.TONAL,
        icon: SofaIcon? = null, action: () -> Unit) =
        Button(this).apply {
            text = title
            isAllCaps = false
            typeface = medium
            textSize = 14f
            includeFontPadding = false
            letterSpacing = 0f
            minimumHeight = dp(48)
            minimumWidth = dp(48)
            minHeight = dp(48)
            minWidth = dp(48)
            stateListAnimator = null
            val ink = buttonInk(tone)
            setTextColor(ColorStateList(arrayOf(intArrayOf(-android.R.attr.state_enabled), intArrayOf()), intArrayOf(palette.muted, ink)))
            background = buttonBackground(tone)
            gravity = Gravity.CENTER
            compoundDrawablePadding = dp(7)
            if (icon != null) setCompoundDrawablesRelativeWithIntrinsicBounds(icon.drawable(context, ink, 18), null, null, null)
            setPadding(dp(12), dp(10), dp(12), dp(10))
            setOnClickListener { action() }
        }

    private fun iconButton(label: String, icon: SofaIcon, tone: ButtonTone = ButtonTone.TONAL,
        action: (View) -> Unit) = ImageButton(this).apply {
        setImageDrawable(icon.drawable(context, buttonInk(tone)))
        contentDescription = label
        tooltipText = label
        minimumWidth = dp(48)
        minimumHeight = dp(48)
        background = buttonBackground(tone)
        setPadding(dp(12), dp(12), dp(12), dp(12))
        setOnClickListener(action)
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

    private fun card(color: Int = palette.surface) = column().apply {
        background = surface(color, 20, palette.line)
        setPadding(dp(16), dp(16), dp(16), dp(16))
    }

    private fun adjustWidth() {
        val edge = dp(16 + maxOf(0, (resources.configuration.screenWidthDp - 640) / 2))
        toolbar.setPadding(edge, dp(5), edge, dp(7))
        page.setPadding(edge, dp(10), edge, dp(20))
        dock?.setPadding(edge, dp(5), edge, dp(7))
    }

    private fun basePage(title: String = getString(R.string.app_name), subtitle: String? = null, goBack: (() -> Unit)? = null,
        actions: (LinearLayout.() -> Unit)? = null) {
        refreshRoomOnResume = null
        dock = null
        lobbySubmit = null
        root = FrameLayout(this).apply {
            setBackgroundColor(palette.wall)
            ViewCompat.setOnApplyWindowInsetsListener(this) { _, insets ->
                val bars = insets.getInsets(
                    WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime(),
                )
                chrome.setPadding(bars.left, bars.top, bars.right, bars.bottom)
                insets
            }
        }
        chrome = column()
        root.addView(chrome, FrameLayout.LayoutParams(-1, -1))
        toolbar = row()
        if (goBack != null) {
            toolbar.addView(iconButton("Voltar para a entrada", SofaIcon.BACK, ButtonTone.QUIET) { goBack() })
        } else {
            val mark = ImageView(this).apply {
                setImageResource(R.drawable.sofa_mark)
                setColorFilter(palette.onAccent)
                background = surface(palette.accent, 12)
                importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
            }
            toolbar.addView(mark, LinearLayout.LayoutParams(dp(38), dp(38)))
        }
        val identity = column()
        identity.block(heading(title, if (subtitle == null) 22f else 19f), 0)
        if (subtitle != null) identity.block(text(subtitle, 12f, palette.accentText, true).apply {
            typeface = Typeface.MONOSPACE
            letterSpacing = .045f
        }, 3)
        toolbar.addView(identity, LinearLayout.LayoutParams(0, -2, 1f).apply {
            marginStart = dp(10)
            marginEnd = dp(10)
        })
        actions?.invoke(toolbar)
        chrome.block(toolbar, 0)
        page = column().apply { isFocusableInTouchMode = true }
        scroll = ScrollView(this).apply {
            isFillViewport = true
            clipToPadding = false
            isVerticalScrollBarEnabled = false
            addView(page)
        }
        chrome.addView(scroll, LinearLayout.LayoutParams(-1, 0, 1f))
        adjustWidth()
        setContentView(root)
        page.requestFocus()
        WindowCompat.getInsetsController(window, root).apply {
            isAppearanceLightStatusBars = !dark
            isAppearanceLightNavigationBars = !dark
        }
        ViewCompat.requestApplyInsets(root)
    }

    private fun input(hint: String, type: Int, length: Int) = EditText(this).apply {
        this.hint = hint
        inputType = type
        setSingleLine(true)
        typeface = regular
        textSize = 15f
        filters = arrayOf(InputFilter.LengthFilter(length))
        setTextColor(palette.text)
        setHintTextColor(palette.muted)
        background = StateListDrawable().apply {
            addState(intArrayOf(android.R.attr.state_focused), surface(palette.surface, 12, palette.accent))
            addState(intArrayOf(), surface(palette.surface, 12, palette.outline))
        }
        textCursorDrawable?.setTint(palette.accent)
        minimumHeight = dp(50)
        setPadding(dp(13), dp(10), dp(13), dp(10))
    }

    private fun passwordInput(hint: String) =
        input(hint, InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD, ROOM_PASSWORD_LIMIT).apply {
            id = View.generateViewId()
            transformationMethod = PasswordTransformationMethod.getInstance()
            isSaveEnabled = false
        }

    private fun showLobby(draftName: String? = null, draftCode: String? = null, joining: Boolean = draftCode != null,
        draftPassword: String = "", animateIntro: Boolean = true, accountNotice: String = "") {
        backFromProfile = null
        profileReady = false
        val prefs = getPreferences(Context.MODE_PRIVATE)
        dark = prefs.getBoolean(THEME_KEY, isSystemDark())
        val name = input("Como quer aparecer?", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_WORDS, 32).apply {
            id = View.generateViewId()
            setText(draftName ?: prefs.getString("name", ""))
        }
        val code = input("4 ou 6 dígitos", InputType.TYPE_CLASS_NUMBER, 6).apply {
            id = View.generateViewId()
            setText(draftCode)
        }
        val password = passwordInput("Senha da sala").apply { setText(draftPassword) }
        val stacked = resources.configuration.fontScale > 1.35f
        val mode = RadioGroup(this).apply {
            orientation = if (stacked) LinearLayout.VERTICAL else LinearLayout.HORIZONTAL
            background = surface(palette.raised, 15)
            setPadding(dp(4), dp(4), dp(4), dp(4))
            isBaselineAligned = false
        }
        val createChoice = RadioButton(this)
        val joinChoice = RadioButton(this)
        for ((choice, label) in listOf(createChoice to "Criar sala", joinChoice to "Entrar com código")) {
            choice.id = View.generateViewId()
            choice.text = label
            choice.textSize = 14f
            choice.typeface = medium
            choice.gravity = Gravity.CENTER
            choice.includeFontPadding = false
            choice.setButtonDrawable(null as Drawable?)
            choice.setTextColor(ColorStateList(arrayOf(intArrayOf(android.R.attr.state_checked), intArrayOf()),
                intArrayOf(palette.accentText, palette.muted)))
            val selection = StateListDrawable().apply {
                addState(intArrayOf(android.R.attr.state_focused), surface(palette.accentSoft, 11, palette.accent))
                addState(intArrayOf(android.R.attr.state_checked), surface(palette.surface, 11, palette.line))
                addState(intArrayOf(), surface(Color.TRANSPARENT, 11))
            }
            choice.background = RippleDrawable(ColorStateList.valueOf(palette.line), selection, surface(Color.WHITE, 11))
            choice.minimumHeight = dp(48)
            choice.setPadding(dp(8), dp(8), dp(8), dp(8))
            mode.addView(choice, if (stacked) RadioGroup.LayoutParams(-1, -2) else RadioGroup.LayoutParams(0, -1, 1f))
        }
        basePage {
            val label = if (dark) "Ativar modo claro" else "Ativar modo escuro"
            addView(iconButton(label, if (dark) SofaIcon.SUN else SofaIcon.MOON) { anchor ->
                if (!connecting && !changingAccount) {
                    prefs.edit().putBoolean(THEME_KEY, !dark).apply()
                    revealTheme(root, anchor) {
                        showLobby(name.text.toString(), code.text.toString(), mode.checkedRadioButtonId == joinChoice.id,
                            password.text.toString(), animateIntro = false)
                        root
                    }
                }
            })
        }
        val hero = row().apply {
            background = surface(palette.accentSoft, 24)
            setPadding(dp(16), dp(17), dp(9), dp(17))
        }
        val introduction = column().apply {
            block(heading("Puxa o sofá.", 32f), 0)
            block(text("Chame a galera e assista junto.", 14f, palette.muted), 7)
        }
        hero.addView(introduction, LinearLayout.LayoutParams(0, -2, 1f))
        if (!stacked) {
            val artwork = LobbySofa(this, palette.accent, palette.arm, palette.cushion, palette.surface)
            hero.addView(artwork, LinearLayout.LayoutParams(dp(111), dp(103)).apply { marginStart = dp(4) })
            if (animateIntro) artwork.reveal(offset = 8, duration = 360)
        }
        page.block(hero, 0)

        val form = card()
        form.block(heading("Sua próxima chamada", 20f), 0)
        form.block(mode, 13)
        form.block(text("Seu nome", 13f, bold = true).apply { labelFor = name.id }, 14)
        form.block(name, 4)
        val codeLabel = text("Código da sala", 13f, bold = true).apply { labelFor = code.id }
        form.block(codeLabel, 12)
        form.block(code, 4)
        val passwordLabel = text("Senha da sala", 13f, bold = true).apply { labelFor = password.id }
        form.block(passwordLabel, 12)
        form.block(password, 4)
        fun refreshPassword() {
            val show = mode.checkedRadioButtonId == joinChoice.id && code.length() == 6
            passwordLabel.visibility = if (show) View.VISIBLE else View.GONE
            password.visibility = passwordLabel.visibility
        }
        code.doAfterTextChanged {
            password.text.clear()
            refreshPassword()
        }
        status = feedback(color = palette.error)
        form.block(status)
        val submit = button("Criar sala", true) {
            val joinCode = code.text.toString().takeIf { mode.checkedRadioButtonId == joinChoice.id }
            enter(name.text.toString(), joinCode, password.text.toString().takeIf { joinCode?.length == 6 && it.isNotEmpty() })
        }
        form.block(submit, 12)
        lobbySubmit = submit
        mode.setOnCheckedChangeListener { _, checked ->
            val hasCode = checked == joinChoice.id
            val visibility = if (hasCode) View.VISIBLE else View.GONE
            codeLabel.visibility = visibility
            code.visibility = visibility
            refreshPassword()
            if (hasCode) code.reveal(offset = 4, duration = 170)
            submit.text = if (hasCode) "Entrar na sala" else "Criar sala"
            if (!connecting) status.text = ""
        }
        mode.check(if (joining) joinChoice.id else createChoice.id)
        page.block(form, 14)
        val account = card().apply { visibility = View.GONE }
        page.block(account, 14)
        val lobbyPage = page
        fun reopenLobby(notice: String) {
            showLobby(name.text.toString(), code.text.toString(), mode.checkedRadioButtonId == joinChoice.id,
                password.text.toString(), animateIntro = false, accountNotice = notice)
        }
        val openProfile: (JSONObject) -> Unit = { profile ->
            showMyProfile(name.text.toString(), profile) { reopenLobby("") }
        }
        if (api.hasSession) {
            renderAccount(account, name, null, false, openProfile, ::reopenLobby, "Carregando seu perfil…")
        }
        scope.launch {
            val response = withContext(Dispatchers.IO) { runCatching { api.account() }.getOrNull() }
            if (page !== lobbyPage || room != null || changingAccount) return@launch
            if (response == null || response.optBoolean("googleEnabled") || api.hasSession) {
                val nativeSignIn = api.supportsGoogle && (response?.optBoolean("androidGoogleEnabled") ?: true)
                val notice = if (response == null && api.hasSession) {
                    "Não foi possível carregar seu perfil. Você pode entrar como visitante."
                } else accountNotice
                renderAccount(account, name, response?.optJSONObject("profile"), nativeSignIn, openProfile, ::reopenLobby, notice)
            }
        }
    }

    private fun renderAccount(panel: LinearLayout, name: EditText, profile: JSONObject?, nativeSignIn: Boolean,
        openProfile: (JSONObject) -> Unit, onSignOut: (String) -> Unit, notice: String) {
        panel.removeAllViews()
        panel.visibility = View.VISIBLE
        profileReady = profile != null
        val feedback = feedback(notice)
        if (profile != null) {
            val display = profile.optString("displayName")
            if (name.text.isBlank() && display.isNotBlank()) name.setText(display)
            val identity = row()
            val figure = figure(profile.optString("figureColor"), profile.optString("iconId"))
            identity.addView(figure, LinearLayout.LayoutParams(dp(36), dp(40)).apply { marginEnd = dp(10) })
            val details = column()
            details.block(text(display.ifBlank { "Perfil conectado" }, 16f, profileColor(profile.optString("color")), true), 0)
            if (display.isNotBlank()) details.block(text("Conta conectada", 12f, palette.muted), 3)
            identity.addView(details, LinearLayout.LayoutParams(0, -2, 1f))
            panel.block(identity, 0)
            panel.block(CheckBox(this).apply {
                text = "Usar meu perfil na sala"
                typeface = regular
                textSize = 13f
                setTextColor(palette.text)
                buttonTintList = ColorStateList.valueOf(palette.accent)
                isChecked = useProfile
                minimumHeight = dp(48)
                setOnCheckedChangeListener { _, checked -> useProfile = checked }
            }, 3)
            panel.block(button("Meu perfil") { if (!connecting && !changingAccount) openProfile(profile) })
        } else {
            panel.block(heading("Seu perfil", 17f), 0)
        }
        if (api.hasSession) {
            lateinit var exit: Button
            exit = button("Desconectar perfil", tone = ButtonTone.QUIET) {
                changeAccount(exit, feedback, "Desconectando…") {
                    googleSignIn.signOut()
                    onSignOut("Perfil desconectado.")
                }
            }
            panel.block(exit, 2)
            panel.block(feedback, 4)
            return
        }
        panel.block(text("Acesse sua sala permanente e personalize o bonequinho.", 13f, palette.muted), 4)
        if (nativeSignIn) {
            val login = SignInButton(this).apply {
                setStyle(SignInButton.SIZE_WIDE, if (dark) SignInButton.COLOR_DARK else SignInButton.COLOR_LIGHT)
                minimumHeight = dp(48)
            }
            login.setOnClickListener {
                changeAccount(login, feedback, "Abrindo o login do Google…") {
                    val connected = googleSignIn.signIn(this@MainActivity)
                    useProfile = true
                    renderAccount(panel, name, connected, nativeSignIn, openProfile, onSignOut, "Perfil conectado.")
                }
            }
            panel.block(login, 12)
        } else {
            panel.block(text("O login do Google está indisponível. Você pode entrar como visitante.", 13f, palette.muted), 10)
        }
        panel.block(feedback, 4)
    }

    private fun changeAccount(control: View, feedback: TextView, progress: String, action: suspend () -> Unit) {
        if (changingAccount || connecting || room != null) return
        changingAccount = true
        control.isEnabled = false
        lobbySubmit?.isEnabled = false
        feedback.setTextColor(palette.muted)
        feedback.text = progress
        scope.launch {
            try {
                action()
            } catch (_: GetCredentialCancellationException) {
                feedback.text = ""
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (failure: Exception) {
                feedback.setTextColor(palette.error)
                feedback.text = when (failure) {
                    is NoCredentialException -> "Nenhuma conta Google disponível. Adicione uma conta no Android e tente novamente."
                    is GetCredentialProviderConfigurationException -> "O login não está disponível neste aparelho. Confira os Serviços do Google Play."
                    is SofaApi.RequestError -> failure.message
                    else -> "Não foi possível atualizar seu perfil. Tente novamente."
                }
            } finally {
                changingAccount = false
                control.isEnabled = true
                lobbySubmit?.isEnabled = true
            }
        }
    }

    private fun showMyProfile(name: String, profile: JSONObject, goBack: () -> Unit) {
        backFromProfile = goBack
        basePage("Meu perfil", goBack = goBack)
        val displayName = name.trim().ifBlank { profile.optString("displayName").ifBlank { "Sofá On" } }
        showPermanentRoom(displayName)
        showAppearance(displayName, profile)
    }

    private fun showPermanentRoom(displayName: String) {
        val card = card()
        card.block(heading("Minha sala permanente", 20f), 0)
        card.block(text("Convidados usam o código fixo e a senha, mesmo sem conta.", 13f, palette.muted), 5)
        val feedback = feedback("Carregando sua sala…")
        card.block(feedback, 6)
        val settings = column()
        card.block(settings, 10)
        page.block(card, 0)
        val profilePage = page
        val profileScroll = scroll
        var hasRoom = false
        var roomWorking = false
        var roomLoad: Job? = null
        lateinit var retry: Button

        fun revealCode() {
            profilePage.requestFocus()
            WindowCompat.getInsetsController(window, profilePage).hide(WindowInsetsCompat.Type.ime())
            profileScroll.post { if (page === profilePage) profileScroll.smoothScrollTo(0, 0) }
        }

        fun renderSettings(saved: JSONObject?) {
            hasRoom = saved != null
            retry.visibility = View.GONE
            settings.removeAllViews()
            val controls = mutableListOf<View>()
            fun setWorking(working: Boolean) {
                roomWorking = working
                controls.forEach { it.isEnabled = !working }
            }
            if (saved != null) {
                val code = saved.getString("code")
                val invite = column().apply {
                    background = surface(palette.accentSoft, 13)
                    setPadding(dp(12), dp(10), dp(12), dp(10))
                    block(text("Código da sala", 13f, palette.accentText, true), 0)
                    block(text(code, 26f, palette.accentText, true).apply {
                        typeface = Typeface.MONOSPACE
                        letterSpacing = .13f
                        contentDescription = code.toList().joinToString(" ")
                    }, 4)
                }
                settings.block(invite, 0)
                settings.block(button("Copiar convite", icon = SofaIcon.LINK) {
                    val clipboard = getSystemService(android.content.ClipboardManager::class.java)
                    clipboard.setPrimaryClip(android.content.ClipData.newPlainText("Convite da sala", saved.getString("inviteUrl")))
                    feedback.text = "Convite copiado. Envie a senha separadamente."
                })
                settings.block(button("Entrar na minha sala", tone = ButtonTone.OUTLINE) {
                    showLobby(displayName, code)
                    enter(displayName, code, null, profileReady = true)
                }.also(controls::add))
            } else {
                settings.block(text("Crie a sala para gerar seu código de 6 dígitos.", 13f, palette.muted), 0)
            }
            val title = input("Nome da sala", InputType.TYPE_CLASS_TEXT, 48).apply {
                id = View.generateViewId()
                setText(saved?.optString("name") ?: "Sala de $displayName".take(48))
            }
            settings.block(text("Nome da sala", 14f, bold = true).apply { labelFor = title.id })
            controls.add(title)
            settings.block(title, 4)
            val passwordTitle = if (saved == null) "Senha da sala" else "Nova senha (opcional)"
            val password = passwordInput("No mínimo $ROOM_PASSWORD_MIN caracteres")
            controls.add(password)
            settings.block(text(passwordTitle, 14f, bold = true).apply { labelFor = password.id })
            settings.block(password, 4)
            val saveFeedback = feedback()
            settings.block(saveFeedback, 4)
            val save = button(if (saved == null) "Criar sala permanente" else "Salvar sala", true) {
                val roomName = title.text.toString().trim()
                val secret = password.text.toString().takeIf(String::isNotEmpty)
                if (roomName.isBlank()) {
                    title.error = "Digite um nome para a sala."
                    title.requestFocus()
                    return@button
                }
                if ((saved == null || secret != null) && (secret.isNullOrBlank() || secret.length < ROOM_PASSWORD_MIN)) {
                    password.error = "Use uma senha de pelo menos $ROOM_PASSWORD_MIN caracteres."
                    password.requestFocus()
                    return@button
                }
                roomLoad?.cancel()
                retry.visibility = View.GONE
                feedback.text = ""
                saveFeedback.setTextColor(palette.muted)
                saveFeedback.text = if (saved == null) "Criando sua sala…" else "Salvando sua sala…"
                setWorking(true)
                scope.launch {
                    val result = withContext(Dispatchers.IO) { runCatching { api.saveRoom(roomName, secret) } }
                    if (page !== profilePage) return@launch
                    setWorking(false)
                    result.onSuccess {
                        feedback.text = if (saved == null) "Sala permanente criada." else "Sala atualizada."
                        renderSettings(it)
                        revealCode()
                    }.onFailure {
                        saveFeedback.setTextColor(palette.error)
                        saveFeedback.text = (it as? SofaApi.RequestError)?.message ?: "Não foi possível salvar a sala."
                    }
                }
            }
            controls.add(save)
            settings.block(save)
            if (saved != null) settings.block(button("Excluir sala", tone = ButtonTone.DANGER) {
                val dialogTheme = if (dark) android.R.style.Theme_Material_Dialog_Alert else android.R.style.Theme_Material_Light_Dialog_Alert
                AlertDialog.Builder(this, dialogTheme).setTitle("Excluir sala permanente?")
                    .setMessage("O código e o link desta sala deixarão de funcionar.")
                    .setNegativeButton("Cancelar", null)
                    .setPositiveButton("Excluir") { _, _ ->
                        setWorking(true)
                        scope.launch {
                            val result = withContext(Dispatchers.IO) { runCatching { api.deleteRoom() } }
                            if (page !== profilePage) return@launch
                            setWorking(false)
                            if (result.isSuccess) {
                                feedback.text = "Sala removida."
                                renderSettings(null)
                            } else feedback.text = "Não foi possível excluir a sala."
                        }
                    }.show()
            }.also(controls::add))
        }

        fun loadRoom() {
            if (roomWorking || roomLoad?.isActive == true) return
            retry.visibility = View.GONE
            if (settings.childCount == 0) feedback.text = "Carregando sua sala…"
            roomLoad = scope.launch {
                val result = withContext(Dispatchers.IO) { runCatching { api.myRoom() } }
                if (page !== profilePage) return@launch
                result.onSuccess { saved ->
                    val hadForm = settings.childCount > 0
                    feedback.text = ""
                    if (saved != null || !hadForm) renderSettings(saved)
                    if (saved != null && hadForm) revealCode()
                }.onFailure {
                    feedback.text = (it as? SofaApi.RequestError)?.message ?: "Não foi possível carregar sua sala."
                    retry.visibility = View.VISIBLE
                }
            }
        }
        retry = button("Tentar novamente", tone = ButtonTone.OUTLINE, action = ::loadRoom).apply { visibility = View.GONE }
        card.block(retry)
        refreshRoomOnResume = { if (!hasRoom) loadRoom() }
        loadRoom()
    }

    private fun showAppearance(displayName: String, initialProfile: JSONObject) {
        val appearance = card()
        val preview = row().apply {
            background = surface(palette.accentSoft, 15)
            setPadding(dp(14), dp(12), dp(14), dp(12))
        }
        val body = figure(initialProfile.optString("figureColor"), initialProfile.optString("iconId"))
        preview.addView(body, LinearLayout.LayoutParams(dp(57), dp(63)).apply { marginEnd = dp(14) })
        val display = text(displayName, 19f, bold = true)
        val caption = column().apply {
            block(text("Prévia no sofá", 12f, palette.muted), 0)
            block(display, 4)
        }
        preview.addView(caption, LinearLayout.LayoutParams(0, -2, 1f))
        appearance.block(heading("Como você aparece", 20f), 0)
        appearance.block(preview, 12)
        val feedback = feedback()
        val profilePage = page
        var profile = initialProfile
        var working = false
        val choices = mutableListOf<Triple<Button, ProfileTone, Boolean>>()
        fun refreshChoices() {
            display.setTextColor(profileColor(profile.optString("color")))
            body.bodyColor = figureColor(profile.optString("figureColor"))
            for ((button, color, forFigure) in choices) {
                val field = if (forFigure) "figureColor" else "color"
                val selected = profile.optString(field) == color.key
                button.isSelected = selected
                ViewCompat.setStateDescription(button, if (selected) "Selecionada" else null)
                button.background = buttonBackground(if (selected) ButtonTone.TONAL else ButtonTone.OUTLINE)
                button.isEnabled = !working
            }
        }
        fun choose(color: ProfileTone, forFigure: Boolean) {
            if (working) return
            working = true
            feedback.text = ""
            refreshChoices()
            scope.launch {
                val result = withContext(Dispatchers.IO) { runCatching { api.setColor(color.key, forFigure) } }
                if (page !== profilePage) return@launch
                working = false
                result.onSuccess {
                    profile = it
                    feedback.setTextColor(palette.muted)
                    feedback.text = if (forFigure) "Cor do bonequinho salva." else "Cor do nome salva."
                }.onFailure {
                    feedback.setTextColor(palette.error)
                    feedback.text = (it as? SofaApi.RequestError)?.message ?: "Não foi possível salvar a cor."
                }
                refreshChoices()
            }
        }
        val columns = if (resources.configuration.fontScale > 1.25f) 2 else 3
        for (forFigure in listOf(false, true)) {
            val group = if (forFigure) "Cor do bonequinho" else "Cor do nome"
            appearance.block(heading(group, 14f), 16)
            for (line in ProfileTone.entries.chunked(columns)) {
                val row = row().apply { isBaselineAligned = false }
                line.forEachIndexed { index, color ->
                    val choice = button(color.label, tone = ButtonTone.OUTLINE) { choose(color, forFigure) }
                    choice.contentDescription = "$group: ${color.label}"
                    val swatch = surface(if (forFigure) figureColor(color.key) else profileColor(color.key), 8).apply {
                        setBounds(0, 0, dp(10), dp(10))
                    }
                    choice.setCompoundDrawablesRelative(swatch, null, null, null)
                    choice.setPadding(dp(8), dp(8), dp(8), dp(8))
                    row.addView(choice, LinearLayout.LayoutParams(0, -1, 1f).apply { if (index > 0) marginStart = dp(6) })
                    choices.add(Triple(choice, color, forFigure))
                }
                appearance.block(row, 6)
            }
        }
        refreshChoices()
        appearance.block(feedback, 6)
        appearance.block(button("Trocar foto no navegador", tone = ButtonTone.QUIET) {
            val website = BuildConfig.PIIK_WEBSITE
            runCatching { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(website))) }
                .onFailure { feedback.text = "Abra $website no navegador." }
        }, 9)
        page.block(appearance, 14)
    }

    private fun enter(name: String, code: String?, password: String?, profileReady: Boolean = this.profileReady) {
        if (connecting || changingAccount || room != null) return
        if (name.isBlank() || (code != null && !code.matches(roomCodePattern))) {
            status.setTextColor(palette.error)
            status.text = "Digite seu nome e, para entrar, o código de quatro ou seis dígitos."
            return
        }
        connecting = true
        status.setTextColor(palette.muted)
        status.text = "Conectando…"
        lobbySubmit?.isEnabled = false
        val guest = !profileReady || !useProfile
        scope.launch {
            val active = LiveKit.create(applicationContext, RoomOptions(adaptiveStream = true, dynacast = true))
            try {
                val admission = withContext(Dispatchers.IO) { api.admit(name.trim(), code, guest, password, profileReady) }
                active.connect(admission.getString("url"), admission.getString("token"))
                room = active
                getPreferences(Context.MODE_PRIVATE).edit().putString("name", name.trim()).apply()
                showCall(admission.getString("code"), admission.optString("roomName"))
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
                showLobby(name, code, draftPassword = password.orEmpty())
                status.setTextColor(palette.error)
                status.text = (failure as? SofaApi.RequestError)?.message
                    ?: "Não foi possível conectar à sala. Tente novamente."
            } finally {
                connecting = false
                lobbySubmit?.isEnabled = true
            }
        }
    }

    private fun showCall(code: String, roomName: String) {
        basePage(roomName.ifBlank { "Chamada em grupo" }, subtitle = "Sala $code") {
            addView(iconButton("Copiar código da sala", SofaIcon.COPY) {
                val clipboard = getSystemService(android.content.ClipboardManager::class.java)
                clipboard.setPrimaryClip(android.content.ClipData.newPlainText("Código da sala", code))
                status.text = "Código copiado."
            })
        }
        status = feedback()
        val stageHeader = row()
        stageHeader.addView(heading("Transmissões", 23f), LinearLayout.LayoutParams(0, -2, 1f))
        liveCount = text("", 12f, palette.accentText, true).apply {
            background = surface(palette.accentSoft, 12)
            setPadding(dp(9), dp(5), dp(9), dp(5))
        }
        stageHeader.addView(liveCount)
        page.block(stageHeader, 4)
        backButton = button("Voltar à grade", tone = ButtonTone.OUTLINE, icon = SofaIcon.BACK) { focused = null; refresh() }
        stage = column()
        page.block(backButton)
        page.block(stage, 10)
        mixButton = button("Incluir som do aparelho", icon = SofaIcon.SOUND) { toggleMix() }
        page.block(mixButton)
        page.block(status)

        sofaHeading = heading("No sofá", 20f)
        sofas = column()
        page.block(sofaHeading, 23)
        page.block(sofas, 0)

        val chat = card().apply { visibility = View.GONE }
        chat.block(heading("Bate-papo", 18f), 0)
        chatLog = column()
        chatEmpty = text("Sinta-se em casa. Diga olá.", 14f, palette.muted).apply {
            gravity = Gravity.CENTER
            setPadding(dp(12), dp(16), dp(12), dp(16))
        }
        chatLog.block(chatEmpty, 0)
        chatScroll = ScrollView(this).apply {
            isFillViewport = false
            isNestedScrollingEnabled = true
            addView(chatLog)
        }
        chat.addView(chatScroll, LinearLayout.LayoutParams(-1, dp(146)).apply { topMargin = dp(8) })
        val message = input("Mensagem", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES, 400).apply {
            imeOptions = EditorInfo.IME_ACTION_SEND
            setOnEditorActionListener { _, action, _ ->
                if (action != EditorInfo.IME_ACTION_SEND) false else { send(this); true }
            }
        }
        val compose = row()
        compose.addView(message, LinearLayout.LayoutParams(0, -2, 1f).apply { marginEnd = dp(8) })
        compose.addView(iconButton("Enviar", SofaIcon.SEND, ButtonTone.FILLED) { send(message) })
        chat.block(compose, 10)
        page.block(chat, 16)

        shareButton = button("") { toggleShare() }
        micButton = button("") { toggleMicrophone() }
        lateinit var chatButton: Button
        chatButton = button("") {
            val opening = chat.visibility != View.VISIBLE
            chat.visibility = if (opening) View.VISIBLE else View.GONE
            dockAction(chatButton, "Chat", if (opening) "Fechar bate-papo" else "Abrir bate-papo",
                SofaIcon.CHAT, if (opening) ButtonTone.TONAL else ButtonTone.QUIET)
            if (opening) scroll.post { scroll.smoothScrollTo(0, chat.top) }
            else getSystemService(InputMethodManager::class.java).hideSoftInputFromWindow(message.windowToken, 0)
        }
        val leave = button("") { leave() }
        dockAction(chatButton, "Chat", "Abrir bate-papo", SofaIcon.CHAT, ButtonTone.QUIET)
        dockAction(leave, "Sair", "Sair da chamada", SofaIcon.LEAVE, ButtonTone.DANGER)
        val controls = row().apply { isBaselineAligned = false }
        listOf(shareButton, micButton, chatButton, leave).forEachIndexed { index, control ->
            controls.addView(control, LinearLayout.LayoutParams(0, -1, if (index == 0) 1.55f else 1f).apply {
                if (index > 0) marginStart = dp(6)
            })
        }
        chrome.addView(View(this).apply { setBackgroundColor(palette.line) }, LinearLayout.LayoutParams(-1, dp(1)))
        chrome.block(controls, 0)
        dock = controls
        adjustWidth()
    }

    private fun dockAction(button: Button, label: String, description: String, icon: SofaIcon, tone: ButtonTone) {
        if (button.contentDescription == description) return
        val ink = buttonInk(tone)
        button.text = label
        button.contentDescription = description
        button.tooltipText = description
        button.background = buttonBackground(tone)
        button.setTextColor(ink)
        button.setPadding(dp(4), dp(7), dp(4), dp(7))
        button.compoundDrawablePadding = dp(3)
        button.minimumHeight = dp(57)
        button.textSize = 12f
        button.setCompoundDrawablesRelativeWithIntrinsicBounds(null, icon.drawable(this, ink, 19), null, null)
    }

    private fun label(p: Participant) = p.name?.takeIf { it.isNotBlank() } ?: "Participante"

    private data class Screen(val participant: Participant, val publication: TrackPublication, val track: VideoTrack?) {
        val id: String get() = publication.sid
    }

    private data class Seat(
        val participant: Participant, val name: String, val color: String?, val figureColor: String?, val icon: String?,
    )

    private fun profileColor(color: String?): Int {
        val tone = ProfileTone.from(color)
        return if (tone == ProfileTone.DEFAULT) palette.text else if (dark) tone.dark else tone.light
    }

    private fun figureColor(color: String?) = ProfileTone.from(color).figure.takeIf { it != 0 } ?: palette.accent

    private fun figure(color: String?, icon: String?): SofaFigure {
        val avatar = SofaFigure(this, figureColor(color), palette.speaking)
        if (!icon.isNullOrBlank() && icon != "null") {
            scope.launch {
                val image = profileIcons.get(icon) ?: withContext(Dispatchers.IO) { runCatching { api.icon(icon) }.getOrNull() }
                    ?.also { profileIcons.put(icon, it) }
                if (image != null) avatar.setPhoto(image)
            }
        }
        return avatar
    }

    private fun renderSofas(participants: List<Participant>, local: Participant) {
        val seats = participants.map {
            Seat(it, label(it), it.attributes["sofa.color"], it.attributes["sofa.figure"], it.attributes["sofa.icon"])
        }
        if (seats != displayedSeats) {
            val previous = displayedSeats
            displayedSeats = seats
            sofaHeading.text = "No sofá · ${seats.size}"
            sofas.removeAllViews()
            seatViews.clear()
            for (pair in seats.chunked(2)) {
                val couch = FrameLayout(this).apply { background = surface(palette.sofa, 22, palette.arm) }
                val base = View(this).apply { background = surface(palette.cushion, 15) }
                couch.addView(base, FrameLayout.LayoutParams(-1, dp(31), Gravity.BOTTOM).apply {
                    setMargins(dp(7), 0, dp(7), dp(5))
                })
                val cushions = row().apply {
                    gravity = Gravity.CENTER
                    setPadding(dp(22), dp(12), dp(22), dp(13))
                }
                for (seat in pair) {
                    val chair = column().apply { gravity = Gravity.CENTER_HORIZONTAL }
                    val avatar = figure(seat.figureColor, seat.icon)
                    chair.addView(avatar, LinearLayout.LayoutParams(dp(49), dp(53)))
                    chair.addView(text(seat.name, 13f, profileColor(seat.color), true).apply {
                        gravity = Gravity.CENTER
                        background = surface(palette.surface, 9)
                        setPadding(dp(7), dp(3), dp(7), dp(3))
                        setMaxLines(2)
                        ellipsize = TextUtils.TruncateAt.END
                    }, LinearLayout.LayoutParams(-2, -2).apply { topMargin = dp(5) })
                    val activity = text("", 11f, palette.muted).apply {
                        gravity = Gravity.CENTER
                        minLines = 1
                    }
                    chair.block(activity, 4)
                    cushions.addView(chair, LinearLayout.LayoutParams(0, -2, 1f).apply {
                        marginStart = dp(4); marginEnd = dp(4)
                    })
                    seatViews[seat.participant] = avatar to activity
                    if (previous.none { it.participant === seat.participant }) chair.reveal(offset = -5, duration = 240)
                }
                couch.addView(cushions, FrameLayout.LayoutParams(-1, -2))
                for (edge in listOf(Gravity.START, Gravity.END)) {
                    val arm = View(this).apply { background = surface(palette.arm, 9) }
                    couch.addView(arm, FrameLayout.LayoutParams(dp(15), dp(41), edge or Gravity.BOTTOM).apply {
                        setMargins(dp(5), 0, dp(5), dp(6))
                    })
                }
                sofas.block(couch, 9)
            }
        }
        for ((person, views) in seatViews) {
            val (avatar, caption) = views
            avatar.speaking = person.isSpeaking
            val label = listOfNotNull("Você".takeIf { person === local }, "Ao vivo".takeIf { person.isScreenShareEnabled },
                "Falando".takeIf { person.isSpeaking }).joinToString(" · ")
            if (caption.text.toString() != label) caption.text = label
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
        dockAction(micButton, "Mic", if (mic) "Desligar microfone" else "Ligar microfone",
            if (mic) SofaIcon.MIC else SofaIcon.MIC_OFF, if (mic) ButtonTone.TONAL else ButtonTone.QUIET)
        micButton.isEnabled = !changingMic
        dockAction(shareButton, if (sharing) "Parar" else "Transmitir", if (sharing) "Parar transmissão" else "Compartilhar tela",
            if (sharing) SofaIcon.SCREEN_STOP else SofaIcon.SCREEN, if (sharing) ButtonTone.DANGER else ButtonTone.FILLED)
        shareButton.isEnabled = !changingShare
        mixButton.visibility = if (mic && sharing) View.VISIBLE else View.GONE
        mixButton.text = if (mixer == null) "Incluir som do aparelho na voz" else "Desligar som do aparelho"
        backButton.visibility = if (focused == null) View.GONE else View.VISIBLE
        val countLabel = when (available.size) {
            0 -> "Sem telas"
            1 -> "1 ao vivo"
            else -> "${available.size} ao vivo"
        }
        if (liveCount.text.toString() != countLabel) liveCount.text = countLabel
        renderSofas(participants, local)
        active.remoteParticipants.values.forEach { participant ->
            val screenId = available.find { it.participant === participant }?.id
            val sound = participant.getTrackPublication(Track.Source.SCREEN_SHARE_AUDIO)?.track as? RemoteAudioTrack
            sound?.setVolume(if (screenId != null && screenId == screenSound &&
                (focused == null || focused == screenId)) 1.0 else 0.0)
        }
        renderScreens(if (focused == null) available else available.filter { it.id == focused })
        audioButtons.forEach { (id, button) ->
            val enabled = screenSound == id
            val description = if (enabled) "Silenciar tela" else "Ouvir tela"
            if (button.contentDescription != description) {
                button.contentDescription = description
                button.tooltipText = description
                val icon = if (enabled) SofaIcon.SOUND else SofaIcon.SOUND_OFF
                button.setImageDrawable(icon.drawable(this, palette.accentText))
            }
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
            val empty = card(palette.raised).apply {
                gravity = Gravity.CENTER_HORIZONTAL
                setPadding(dp(16), dp(17), dp(16), dp(18))
            }
            val icon = ImageView(this).apply {
                setImageDrawable(SofaIcon.SCREEN.drawable(this@MainActivity, palette.accentText, 24))
                background = surface(palette.accentSoft, 16)
                scaleType = ImageView.ScaleType.CENTER
                importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
            }
            empty.addView(icon, LinearLayout.LayoutParams(dp(48), dp(48)))
            empty.block(text("Nenhuma tela ao vivo", 16f, bold = true).apply { gravity = Gravity.CENTER }, 9)
            empty.block(text("As telas compartilhadas aparecem aqui.", 13f, palette.muted).apply { gravity = Gravity.CENTER }, 5)
            stage.block(empty, 0)
            return
        }
        val columns = if (screens.size == 1 || resources.configuration.screenWidthDp < 360) 1 else 2
        for (pair in screens.chunked(columns)) {
            val row = row().apply { gravity = Gravity.TOP }
            for ((index, screen) in pair.withIndex()) {
                val tile = column().apply {
                    background = surface(palette.surface, 15, palette.line)
                    clipToOutline = true
                }
                val author = label(screen.participant)
                val picture = StreamFrame(this).apply {
                    setBackgroundColor(Color.BLACK)
                    contentDescription = if (focused == screen.id) "Voltar à grade" else "Ampliar tela de $author"
                    importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_YES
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
                tile.addView(picture, LinearLayout.LayoutParams(-1, -2))
                val details = row().apply { setPadding(dp(10), dp(3), dp(4), dp(3)); minimumHeight = dp(52) }
                details.addView(text("Tela de $author", 12f, bold = true).apply {
                    setMaxLines(2)
                    ellipsize = TextUtils.TruncateAt.END
                }, LinearLayout.LayoutParams(0, -2, 1f))
                if (screen.participant !== active.localParticipant) {
                    val enabled = screenSound == screen.id
                    val sound = iconButton(if (enabled) "Silenciar tela" else "Ouvir tela",
                        if (enabled) SofaIcon.SOUND else SofaIcon.SOUND_OFF, ButtonTone.QUIET) {
                        screenSound = if (screenSound == screen.id) null else screen.id
                        refresh()
                    }
                    audioButtons[screen.id] = sound
                    details.addView(sound)
                }
                tile.block(details, 0)
                row.addView(tile, LinearLayout.LayoutParams(0, -2, 1f).apply { if (index > 0) marginStart = dp(8) })
                if (layoutChanged) tile.reveal(offset = 5, duration = 180)
            }
            if (pair.size < columns) row.addView(View(this), LinearLayout.LayoutParams(0, 0, 1f).apply { marginStart = dp(8) })
            stage.block(row, if (stage.childCount == 0) 0 else 8)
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
            val screen = local.getTrackPublication(Track.Source.SCREEN_SHARE)?.track as? LocalVideoTrack
            val projection = (screen?.capturer as? ScreenCapturerAndroid)?.mediaProjection
            val capture = try {
                projection?.let { activeProjection ->
                    val discordUid = try {
                        packageManager.getPackageUid("com.discord", 0)
                    } catch (_: PackageManager.NameNotFoundException) {
                        null
                    }
                    ScreenAudioCapturer(activeProjection) { config ->
                        config.addMatchingUsage(AudioAttributes.USAGE_UNKNOWN)
                        config.addMatchingUsage(AudioAttributes.USAGE_MEDIA)
                        config.addMatchingUsage(AudioAttributes.USAGE_GAME)
                        if (discordUid != null) config.excludeUid(discordUid)
                    }
                }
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
        val own = participant === room?.localParticipant
        val message = column().apply {
            background = surface(if (own) palette.accentSoft else palette.raised, 12)
            setPadding(dp(11), dp(8), dp(11), dp(8))
            block(text(if (own) "$author (você)" else author, 12f, profileColor(participant.attributes["sofa.color"]), true), 0)
            block(text(content, 13f), 3)
        }
        chatLog.addView(message, LinearLayout.LayoutParams(-1, -2).apply {
            topMargin = dp(6)
            if (own) marginStart = dp(24) else marginEnd = dp(24)
        })
        if (chatLog.isShown) {
            chatScroll.post { chatScroll.fullScroll(View.FOCUS_DOWN) }
            message.reveal(offset = 4, duration = 150)
        }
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
        seatViews.clear()
        changingMic = false
        changingShare = false
    }

    private fun leave(message: String = "") {
        releaseRoom()
        showLobby()
        status.text = message
    }
}
