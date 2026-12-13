package expo.modules.phonelock

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.MediaPlayer
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import androidx.core.app.NotificationCompat

/**
 * Rings the alarm. It runs as a foreground service on the alarm audio stream, so it keeps sounding
 * with the screen off or locked and with the ringer silenced, until the app tells it to stop.
 */
class AlarmService : Service() {
  private var player: MediaPlayer? = null
  private val handler = Handler(Looper.getMainLooper())

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    // a battery saver may kill the app mid-ring; the system then restarts this with no intent, and the
    // alarm picks itself up from what was written down
    val kept = getSharedPreferences("ringing", Context.MODE_PRIVATE)
    val id = intent?.getStringExtra(Alarms.EXTRA_ID) ?: kept.getString("id", "") ?: ""
    val sound = intent?.getStringExtra(Alarms.EXTRA_SOUND) ?: kept.getString("sound", "") ?: ""
    val label = intent?.getStringExtra(Alarms.EXTRA_LABEL) ?: kept.getString("label", "") ?: ""
    if (intent == null && id.isEmpty()) {
      stopSelf()
      return START_NOT_STICKY
    }
    kept.edit().putString("id", id).putString("sound", sound).putString("label", label).commit()
    ringingId = id
    live = this

    val notification = buildNotification(id, label)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }
    play(sound)
    vibrate()
    return START_STICKY
  }

  private fun soundUri(sound: String): Uri =
    if (sound.startsWith("content://") || sound.startsWith("file://") || sound.startsWith("android.resource://")) {
      Uri.parse(sound)
    } else {
      Uri.parse("android.resource://$packageName/raw/$sound")
    }

  // full alarm volume: an alarm nobody hears is no alarm. Put back every two seconds, so the volume
  // keys are not a way out of the puzzles.
  private val loud = object : Runnable {
    override fun run() {
      try {
        val audio = getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val max = audio.getStreamMaxVolume(AudioManager.STREAM_ALARM)
        if (audio.getStreamVolume(AudioManager.STREAM_ALARM) < max) audio.setStreamVolume(AudioManager.STREAM_ALARM, max, 0)
      } catch (e: Exception) {
      }
      handler.postDelayed(this, 2000)
    }
  }

  private val full = Runnable { level(1f) }
  private fun level(v: Float) {
    try { player?.setVolume(v, v) } catch (e: Exception) {}
  }

  private fun duckFor(on: Boolean) {
    handler.removeCallbacks(full)
    level(if (on) 0.18f else 1f)
    // falling asleep over the puzzle brings the full siren back
    if (on) handler.postDelayed(full, 15_000)
  }

  private fun play(sound: String) {
    stopPlayer()
    handler.removeCallbacks(loud)
    handler.post(loud)
    val candidates = listOf(
      if (sound.isEmpty()) null else soundUri(sound),
      RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM),
      RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
    )
    for (uri in candidates) {
      if (uri == null) continue
      try {
        val next = MediaPlayer()
        next.setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
        next.setDataSource(this, uri)
        next.isLooping = true
        next.prepare()
        next.start()
        player = next
        return
      } catch (e: Exception) {
        // a tone that was removed or cannot be read: fall through to the next choice
      }
    }
  }

  private fun vibrate() {
    try {
      @Suppress("DEPRECATION")
      val vibrator = getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
      val pattern = longArrayOf(0, 700, 400)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        vibrator.vibrate(VibrationEffect.createWaveform(pattern, 0))
      } else {
        @Suppress("DEPRECATION")
        vibrator.vibrate(pattern, 0)
      }
    } catch (e: Exception) {
    }
  }

  private fun stopPlayer() {
    try {
      player?.stop()
      player?.release()
    } catch (e: Exception) {
    }
    player = null
  }

  override fun onDestroy() {
    handler.removeCallbacksAndMessages(null)
    live = null
    getSharedPreferences("ringing", Context.MODE_PRIVATE).edit().clear().commit()
    stopPlayer()
    try {
      @Suppress("DEPRECATION")
      (getSystemService(Context.VIBRATOR_SERVICE) as Vibrator).cancel()
    } catch (e: Exception) {
    }
    ringingId = ""
    super.onDestroy()
  }

  private fun buildNotification(id: String, label: String): Notification {
    val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val channel = NotificationChannel(CHANNEL, "Alarm", NotificationManager.IMPORTANCE_HIGH)
      // the service plays the sound itself, on the alarm stream
      channel.setSound(null, null)
      manager.createNotificationChannel(channel)
    }
    val open = Alarms.openAppIntent(this, id, 32_000)
    return NotificationCompat.Builder(this, CHANNEL)
      .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
      .setContentTitle("⏰ " + (if (label.isEmpty()) "المنبّه" else label))
      .setContentText("افتح التطبيق وحُلّ الألغاز ليسكت")
      .setPriority(NotificationCompat.PRIORITY_MAX)
      .setCategory(NotificationCompat.CATEGORY_ALARM)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setOngoing(true)
      .setContentIntent(open)
      // puts the app's ringing screen on top, including over the lock screen
      .setFullScreenIntent(open, true)
      .build()
  }

  companion object {
    private const val CHANNEL = "alarm-ring"
    private const val NOTIFICATION_ID = 7343

    @Volatile
    var ringingId: String = ""

    @Volatile
    private var live: AlarmService? = null

    fun duck(on: Boolean) {
      live?.let { it.handler.post { it.duckFor(on) } }
    }
  }
}
