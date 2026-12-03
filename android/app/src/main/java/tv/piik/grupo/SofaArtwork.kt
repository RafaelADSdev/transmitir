package tv.piik.grupo

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorFilter
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.Shader
import android.graphics.drawable.Drawable
import android.view.View
import android.view.animation.PathInterpolator
import android.widget.FrameLayout
import androidx.core.animation.doOnEnd
import androidx.core.graphics.PathParser
import androidx.core.graphics.withSave
import androidx.core.view.drawToBitmap
import kotlin.math.hypot

internal enum class SofaIcon(private val pathData: String) {
    BACK("M19 12H5 M12 5l-7 7 7 7"),
    MOON("M21 13A9 9 0 0 1 11 3 9 9 0 1 0 21 13Z"),
    SUN("M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z M12 2v2 M12 20v2 M2 12h2 M20 12h2 M5 5l1.4 1.4 M17.6 17.6 19 19 M5 19l1.4-1.4 M17.6 6.4 19 5"),
    LINK("M10 13a4 4 0 0 0 5.7.3l3.3-3.3a4 4 0 0 0-5.7-5.7L11.5 6 M14 11a4 4 0 0 0-5.7-.3L5 14a4 4 0 1 0 5.7 5.7l1.8-1.7"),
    COPY("M11 8h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2Z M5 16a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2"),
    SCREEN("M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z M8 22h8 M12 18v4"),
    SCREEN_STOP("M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z M8 22h8 M12 18v4 M9 8l6 6 M15 8l-6 6"),
    MIC("M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3Z M5 10v2a7 7 0 1 0 14 0v-2 M12 19v3"),
    MIC_OFF("M15 9V6a3 3 0 0 0-5-2.2 M9 10v2a3 3 0 0 0 4.4 2.7 M5 10v2a7 7 0 0 0 11.3 5.5 M19 10v2c0 .7-.1 1.4-.3 2 M12 19v3 M3 3l18 18"),
    CHAT("M6 4h12a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3h-7l-6 3v-3a3 3 0 0 1-2-3V7a3 3 0 0 1 3-3Z M8 9h8 M8 13h5"),
    LEAVE("M11 19H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h6 M8 12h13 M16 7l5 5-5 5"),
    SEND("M21 3 12 21l-3-7-7-3Z M9 14 21 3"),
    SOUND("M11 5 6 9H3v6h3l5 4Z M15 9a4 4 0 0 1 0 6 M18 5a9 9 0 0 1 0 14"),
    SOUND_OFF("M11 5 6 9H3v6h3l5 4Z M16 9l6 6 M22 9l-6 6");

    fun drawable(context: Context, color: Int, size: Int = 20): Drawable {
        val path = PathParser.createPathFromPathData(pathData)
        val pixels = (size * context.resources.displayMetrics.density).toInt()
        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            this.color = color
            style = Paint.Style.STROKE
            strokeWidth = 1.8f
            strokeCap = Paint.Cap.ROUND
            strokeJoin = Paint.Join.ROUND
        }
        return object : Drawable() {
            override fun getIntrinsicWidth() = pixels
            override fun getIntrinsicHeight() = pixels
            override fun draw(canvas: Canvas) {
                canvas.withSave {
                    translate(bounds.left.toFloat(), bounds.top.toFloat())
                    scale(bounds.width() / 24f, bounds.height() / 24f)
                    drawPath(path, paint)
                }
            }
            override fun setAlpha(alpha: Int) { paint.alpha = alpha }
            override fun setColorFilter(colorFilter: ColorFilter?) { paint.colorFilter = colorFilter }
            @Deprecated("Required by Drawable")
            override fun getOpacity() = PixelFormat.TRANSLUCENT
        }
    }
}

internal enum class ProfileTone(val key: String, val label: String, val light: Int, val dark: Int, val figure: Int) {
    DEFAULT("", "Padrão", 0, 0, 0),
    BLUE("azul", "Azul", 0xff1949af.toInt(), 0xffaac1ff.toInt(), 0xff3b77f4.toInt()),
    PURPLE("roxo", "Roxo", 0xff6336ac.toInt(), 0xffd2b9ff.toInt(), 0xff9b6af2.toInt()),
    PINK("rosa", "Rosa", 0xffa6235c.toInt(), 0xffffadc8.toInt(), 0xffe5578d.toInt()),
    GREEN("verde", "Verde", 0xff086149.toInt(), 0xff83e5bf.toInt(), 0xff2ba987.toInt()),
    ORANGE("laranja", "Laranja", 0xff90440d.toInt(), 0xffffd09c.toInt(), 0xffe79540.toInt());

    companion object {
        fun from(key: String?) = entries.firstOrNull { it.key == key } ?: DEFAULT
    }
}

internal class SofaFigure(context: Context, color: Int, private val speakingColor: Int) : View(context) {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
    private val shoulders = PathParser.createPathFromPathData("M5 44v-7a15 15 0 0 1 30 0v7Z")
    private var face: BitmapShader? = null
    var bodyColor = color
        set(value) { if (field != value) { field = value; invalidate() } }
    var speaking = false
        set(value) { if (field != value) { field = value; invalidate() } }

    init { importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO }

    fun setPhoto(bitmap: Bitmap) {
        face = BitmapShader(bitmap, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP).apply {
            val scale = 22f / minOf(bitmap.width, bitmap.height)
            setLocalMatrix(Matrix().apply {
                setScale(scale, scale)
                postTranslate(20f - bitmap.width * scale / 2f, 13f - bitmap.height * scale / 2f)
            })
        }
        invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        val scale = minOf(width / 40f, height / 44f)
        canvas.withSave {
            translate((width - 40 * scale) / 2, (height - 44 * scale) / 2)
            scale(scale, scale)
            if (speaking) {
                paint.style = Paint.Style.STROKE
                paint.strokeWidth = 1.4f
                paint.color = speakingColor
                drawCircle(20f, 13f, 12.3f, paint)
                paint.style = Paint.Style.FILL
            }
            paint.color = bodyColor
            drawPath(shoulders, paint)
            drawCircle(20f, 13f, 11f, paint)
            if (face == null) {
                paint.color = 0xff181525.toInt()
                drawCircle(16.4f, 12.5f, 1.45f, paint)
                drawCircle(23.6f, 12.5f, 1.45f, paint)
            } else {
                paint.color = Color.WHITE
                paint.shader = face
                drawCircle(20f, 13f, 11f, paint)
                paint.shader = null
            }
        }
    }
}

internal class LobbySofa(context: Context, private val accent: Int, private val upholstery: Int, private val pillow: Int,
    private val backing: Int) : View(context) {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val play = PathParser.createPathFromPathData("M76 24v13l11-6.5Z")

    init { importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO }

    override fun onDraw(canvas: Canvas) {
        val scale = minOf(width / 116f, height / 106f)
        canvas.withSave {
            translate((width - 116 * scale) / 2, (height - 106 * scale) / 2)
            scale(scale, scale)
            paint.color = backing
            drawCircle(61f, 52f, 47f, paint)
            paint.color = pillow
            drawRoundRect(59f, 13f, 106f, 46f, 8f, 8f, paint)
            paint.color = backing
            drawRoundRect(64f, 18f, 101f, 41f, 5f, 5f, paint)
            paint.color = accent
            drawPath(play, paint)
            drawRoundRect(26f, 83f, 33f, 94f, 2f, 2f, paint)
            drawRoundRect(84f, 83f, 91f, 94f, 2f, 2f, paint)
            paint.color = upholstery
            drawRoundRect(21f, 43f, 96f, 86f, 13f, 13f, paint)
            paint.color = pillow
            drawRoundRect(27f, 50f, 55f, 73f, 7f, 7f, paint)
            drawRoundRect(62f, 50f, 90f, 73f, 7f, 7f, paint)
            paint.color = accent
            drawRoundRect(14f, 63f, 30f, 87f, 8f, 8f, paint)
            drawRoundRect(88f, 63f, 104f, 87f, 8f, 8f, paint)
            drawRoundRect(20f, 75f, 98f, 87f, 4f, 4f, paint)
            paint.color = accent
            paint.strokeWidth = 1.6f
            paint.strokeCap = Paint.Cap.ROUND
            drawLine(31f, 22f, 31f, 34f, paint)
            drawLine(25f, 28f, 37f, 28f, paint)
            drawCircle(45f, 15f, 2f, paint)
        }
    }
}

internal class StreamFrame(context: Context) : FrameLayout(context) {
    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val width = MeasureSpec.getSize(widthMeasureSpec)
        super.onMeasure(widthMeasureSpec, MeasureSpec.makeMeasureSpec(width * 9 / 16, MeasureSpec.EXACTLY))
    }
}

internal fun revealTheme(previous: FrameLayout, button: View, update: () -> FrameLayout) {
    if (!previous.isLaidOut || !ValueAnimator.areAnimatorsEnabled() ||
        previous.width.toLong() * previous.height > 4_500_000) {
        update()
        return
    }
    val origin = IntArray(2).also(previous::getLocationInWindow)
    val anchor = IntArray(2).also(button::getLocationInWindow)
    val x = (anchor[0] - origin[0]) + button.width / 2f
    val y = (anchor[1] - origin[1]) + button.height / 2f
    val snapshot = previous.drawToBitmap()
    val distance = hypot(maxOf(x, previous.width - x), maxOf(y, previous.height - y))
    val next = update()
    val circle = Path()
    val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    var radius = 0f
    val cover = object : View(next.context) {
        override fun onDraw(canvas: Canvas) {
            circle.rewind()
            if (radius > 0f) circle.addCircle(x, y, radius, Path.Direction.CW)
            canvas.withSave {
                if (radius > 0f) clipOutPath(circle)
                drawBitmap(snapshot, 0f, 0f, paint)
            }
        }
    }.apply { importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO }
    next.addView(cover, FrameLayout.LayoutParams(-1, -1))
    ValueAnimator.ofFloat(0f, distance).apply {
        duration = 800
        interpolator = PathInterpolator(.2f, .75f, .22f, 1f)
        addUpdateListener {
            radius = it.animatedValue as Float
            cover.invalidate()
        }
        doOnEnd { next.removeView(cover) }
        start()
    }
}
