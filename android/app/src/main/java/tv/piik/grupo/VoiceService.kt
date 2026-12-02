package tv.piik.grupo

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder

class VoiceService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val notice = callNotification(
            "piik-voice", "Chamada de voz", "Seu microfone está ligado.", android.R.drawable.ic_btn_speak_now,
        )
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            startForeground(3101, notice, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
        } else {
            startForeground(3101, notice)
        }
        return START_NOT_STICKY
    }
}

internal fun Context.callNotification(channel: String, title: String, message: String, icon: Int): Notification {
    getSystemService(NotificationManager::class.java).createNotificationChannel(
        NotificationChannel(channel, title, NotificationManager.IMPORTANCE_LOW),
    )
    val open = PendingIntent.getActivity(
        this, 0, Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
        PendingIntent.FLAG_IMMUTABLE,
    )
    return Notification.Builder(this, channel)
        .setContentTitle("${getString(R.string.app_name)} · $title")
        .setContentText(message)
        .setContentIntent(open)
        .setSmallIcon(icon)
        .setOngoing(true)
        .build()
}
