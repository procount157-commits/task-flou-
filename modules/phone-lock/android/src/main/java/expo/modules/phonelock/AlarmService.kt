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
import org.json.JSONObject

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
    startedAt = System.currentTimeMillis()
    quiet = false
    walk = false
    speaking = false

    options = try { JSONObject(getSharedPreferences("alarmOptions", Context.MODE_PRIVATE).getString("all", "{}") ?: "{}").optJSONObject(id) ?: JSONObject() } catch (e: Exception) { JSONObject() }
    val notification = buildNotification(id, label)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }
    // "vibrate only": no sound at all, the motor alone (never silent and still)
    if (options.optBoolean("silent", false)) {
      stopPlayer()
      handler.removeCallbacks(loud)
    } else play(sound)
    shake()
    handler.removeCallbacks(speak)
    if (options.optBoolean("say", false)) handler.postDelayed(speak, 6000)
    return START_STICKY
  }

  private fun soundUri(sound: String): Uri =
    if (sound.startsWith("content://") || sound.startsWith("file://") || sound.startsWith("android.resource://")) {
      Uri.parse(sound)
    } else {
      Uri.parse("android.resource://$packageName/raw/$sound")
    }

  // the alarm stream held at the level chosen for this alarm (full by default). Put back every two seconds,
  // so the volume keys are not a way out of the puzzles.
  private val loud = object : Runnable {
    override fun run() {
      try {
        val audio = getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val max = audio.getStreamMaxVolume(AudioManager.STREAM_ALARM)
        val pct = options.optInt("volume", 100).coerceIn(5, 100)
        val target = Math.max(1, Math.round(max * pct / 100f))
        if (audio.getStreamVolume(AudioManager.STREAM_ALARM) != target) audio.setStreamVolume(AudioManager.STREAM_ALARM, target, 0)
      } catch (e: Exception) {
      }
      level()
      handler.postDelayed(this, 2000)
    }
  }

  private var options = JSONObject()
  private var startedAt = 0L
  private var quiet = false
  private var walk = false
  private var speaking = false

  // "starts softly" climbs to full in half a minute; being busy with the challenge holds it low
  private fun level() {
    val climbed = if (options.optBoolean("rise", false)) (0.12f + 0.88f * (System.currentTimeMillis() - startedAt) / 30_000f).coerceAtMost(1f) else 1f
    val v = if (quiet || speaking) minOf(0.18f, climbed) else climbed
    try { player?.setVolume(v, v) } catch (e: Exception) {}
  }

  private val full = Runnable { quiet = false; level(); shake() }

  private fun duckFor(on: Boolean) {
    handler.removeCallbacks(full)
    val was = quiet
    quiet = on
    level()
    if (was != on) shake()
    // falling asleep over the puzzle brings everything back
    if (on) handler.postDelayed(full, 15_000)
  }

  private var line = 0
  private val speak = object : Runnable {
    override fun run() {
      val lines = options.optJSONArray("lines")
      if (lines != null && lines.length() > 0 && !quiet) {
        speaking = true
        level()
        Speaker.say(this@AlarmService, lines.optString(line++ % lines.length()), AudioAttributes.USAGE_ALARM) { speaking = false; level() }
      }
      handler.postDelayed(this, 22_000)
    }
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
        player = next
        level()
        next.start()
        return
      } catch (e: Exception) {
        // a tone that was removed or cannot be read: fall through to the next choice
      }
    }
  }

  /**
   * The motor at its full strength, almost without a pause, in a pattern that keeps changing: a steady
   * buzz is slept through, an uneven one is not. Quieter while the challenge is being worked on.
   */
  private fun shake() {
    val how = options.optString("vibe", "max").let { if (it == "off" && options.optBoolean("silent", false)) "max" else it }
    @Suppress("DEPRECATION")
    val motor = getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
    try {
      motor.cancel()
      val (times, force) = when {
        how == "off" -> return
        quiet -> longArrayOf(0, 90, 4000) to 90
        // the gaps are long enough to take three steps in, which is what hushes it
        walk -> longArrayOf(0, 1400, 3200) to 255
        how == "soft" -> longArrayOf(0, 400, 900) to 130
        else -> longArrayOf(0, 1200, 70, 1200, 70, 180, 70, 180, 70, 180, 70, 180, 70, 700, 70, 700, 70) to 255
      }
      val attrs = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        val effect = if (motor.hasAmplitudeControl()) VibrationEffect.createWaveform(times, IntArray(times.size) { if (it % 2 == 1) force else 0 }, 0)
        else VibrationEffect.createWaveform(times, 0)
        // marked as an alarm, so silent mode and Do Not Disturb do not swallow it
        @Suppress("DEPRECATION")
        motor.vibrate(effect, attrs)
      } else {
        @Suppress("DEPRECATION")
        motor.vibrate(times, 0, attrs)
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
    if (speaking) Speaker.hush()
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
      .setContentText(options.optJSONArray("lines")?.optString(0)?.ifEmpty { null } ?: "قُم — يومك ينتظرك")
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

    fun walking(on: Boolean) {
      live?.let { it.handler.post { it.walk = on; it.shake() } }
    }
  }
}
