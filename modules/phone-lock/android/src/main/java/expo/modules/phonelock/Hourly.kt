package expo.modules.phonelock

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Shader
import android.graphics.Typeface
import android.net.Uri
import android.os.Build
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import org.json.JSONArray
import org.json.JSONObject
import java.util.Calendar

/**
 * When the hour's question is due. The next one is booked as an alarm-clock alarm, the only kind that
 * battery savers (XOS on Infinix above all) neither delay nor drop, and HourService counts down to the
 * same moment; whichever gets there first asks, and the other finds the hour already asked.
 */
object Hourly {
  const val PREFS = "hourly"
  const val NOTIFICATION_ID = 7342
  private const val ALARM_CODE = 9101
  private const val SIZE = 1080
  private const val MARGIN = 84f

  fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
  fun payload(context: Context): JSONObject =
    try { JSONObject(prefs(context).getString("payload", "{}") ?: "{}") } catch (e: Exception) { JSONObject() }

  private fun alarmIntent(context: Context): PendingIntent =
    PendingIntent.getBroadcast(context, ALARM_CODE, Intent(context, HourlyReceiver::class.java), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)

  fun openApp(context: Context, url: String, code: Int): PendingIntent {
    val open = Intent(Intent.ACTION_VIEW, Uri.parse(url))
      .setPackage(context.packageName)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    return PendingIntent.getActivity(context, code, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  }

  fun isEnabled(context: Context): Boolean = prefs(context).getBoolean("enabled", false)

  /** The next top-of-the-hour inside the user's window that falls on their chosen interval. */
  fun nextAt(context: Context, after: Long = System.currentTimeMillis()): Long {
    val p = prefs(context)
    val from = p.getInt("from", 7)
    val to = p.getInt("to", 23)
    val every = payload(context).optInt("every", 1).coerceIn(1, 6)
    val at = Calendar.getInstance().apply {
      timeInMillis = after
      set(Calendar.MINUTE, 0)
      set(Calendar.SECOND, 0)
      set(Calendar.MILLISECOND, 0)
    }
    for (i in 0 until 49) {
      at.add(Calendar.HOUR_OF_DAY, 1)
      val hour = at.get(Calendar.HOUR_OF_DAY)
      if (hour in from..to && (hour - from) % every == 0) return at.timeInMillis
    }
    return after + 60 * 60_000L
  }

  fun scheduleNext(context: Context) {
    val at = nextAt(context)
    val alarms = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    val exact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarms.canScheduleExactAlarms()
    if (exact) {
      alarms.setAlarmClock(AlarmManager.AlarmClockInfo(at, openApp(context, "hayati://checkin", ALARM_CODE + 2)), alarmIntent(context))
    } else {
      alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, alarmIntent(context))
    }
    prefs(context).edit().putLong("nextAt", at).apply()
  }

  fun cancel(context: Context) {
    (context.getSystemService(Context.ALARM_SERVICE) as AlarmManager).cancel(alarmIntent(context))
    prefs(context).edit().remove("nextAt").apply()
  }

  /** Asks this hour's question once. Outside the chosen hours it stays quiet unless [force] is set. */
  @Synchronized
  fun fire(context: Context, force: Boolean) {
    val p = prefs(context)
    val now = Calendar.getInstance()
    val hour = now.get(Calendar.HOUR_OF_DAY)
    if (!force) {
      val every = payload(context).optInt("every", 1).coerceIn(1, 6)
      val from = p.getInt("from", 7)
      if (hour !in from..p.getInt("to", 23) || (hour - from) % every != 0) return
      val stamp = now.get(Calendar.YEAR) * 100_000 + now.get(Calendar.DAY_OF_YEAR) * 100 + hour
      if (p.getInt("firedHour", 0) == stamp) return
      p.edit().putInt("firedHour", stamp).apply()
    }
    p.edit().putLong("lastFired", System.currentTimeMillis()).apply()
    Muse.start(context)
  }

  // Android fixes a channel's sound when it is made, so every tone the user can pick has its own channel
  private const val CHANNEL = "hour-"
  fun channelId(context: Context) = CHANNEL + payload(context).optString("tone", "harp")

  fun channel(context: Context): NotificationChannel {
    val id = channelId(context)
    val tone = id.removePrefix(CHANNEL)
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    // the tones not in use, and the loud one of older versions, leave the phone's settings page
    manager.notificationChannels.filter { (it.id.startsWith(CHANNEL) && it.id != id && it.id != "hour-timer") || it.id.startsWith("hourly-card") }
      .forEach { manager.deleteNotificationChannel(it.id) }
    val channel = NotificationChannel(id, "Hourly question", NotificationManager.IMPORTANCE_HIGH)
    if (tone == "none") channel.setSound(null, null)
    else channel.setSound(
      Uri.parse("android.resource://" + context.packageName + "/raw/chime_" + tone),
      AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()
    )
    channel.enableVibration(true)
    channel.vibrationPattern = longArrayOf(0, 180, 120, 180)
    channel.lockscreenVisibility = android.app.Notification.VISIBILITY_PUBLIC
    return channel
  }

  /** The reminders' tone the user picked: the old three notes, or one of the hour's chimes. */
  fun tone(context: Context) = prefs(context).getString("reminderTone", "classic") ?: "classic"
  fun toneId(context: Context, base: String) = base + "-" + tone(context)

  /** Like [loudChannel], with the picked tone; the other tones' channels are cleared away. */
  fun toneChannel(context: Context, base: String, name: String): NotificationChannel {
    val id = toneId(context, base)
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    manager.notificationChannels.filter { it.id.startsWith(base) && it.id != id }.forEach { manager.deleteNotificationChannel(it.id) }
    val channel = loudChannel(context, id, name)
    val t = tone(context)
    if (t != "classic") channel.setSound(
      Uri.parse("android.resource://" + context.packageName + "/raw/chime_" + t),
      AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()
    )
    return channel
  }

  /** A high-importance channel with the app's own loud chime and a strong vibration. */
  fun loudChannel(context: Context, id: String, name: String): NotificationChannel {
    val channel = NotificationChannel(id, name, NotificationManager.IMPORTANCE_HIGH)
    channel.setSound(
      Uri.parse("android.resource://" + context.packageName + "/raw/notify_chime"),
      AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()
    )
    channel.enableVibration(true)
    channel.vibrationPattern = longArrayOf(0, 350, 150, 350, 150, 500)
    channel.lockscreenVisibility = android.app.Notification.VISIBILITY_PUBLIC
    return channel
  }

  fun face(context: Context, file: String, fallback: Typeface): Typeface =
    try { Typeface.createFromAsset(context.assets, "fonts/$file") } catch (e: Exception) { fallback }

  fun drawCard(context: Context, time: String, title: String, lines: JSONArray?, question: String, goal: String, quote: String, tap: String): Bitmap {
    val bitmap = Bitmap.createBitmap(SIZE, SIZE, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(bitmap)
    val background = Paint(Paint.ANTI_ALIAS_FLAG)
    background.shader = LinearGradient(0f, 0f, SIZE.toFloat(), SIZE.toFloat(), intArrayOf(0xFF4772FA.toInt(), 0xFF6A4DF5.toInt(), 0xFF1B1F3B.toInt()), null, Shader.TileMode.CLAMP)
    canvas.drawRect(0f, 0f, SIZE.toFloat(), SIZE.toFloat(), background)

    val bold = face(context, "Cairo_700Bold.ttf", Typeface.DEFAULT_BOLD)
    val regular = face(context, "Cairo_400Regular.ttf", Typeface.DEFAULT)
    val width = (SIZE - MARGIN * 2).toInt()

    fun layout(text: String, size: Float, color: Int, typeface: Typeface): StaticLayout {
      val paint = TextPaint(Paint.ANTI_ALIAS_FLAG)
      paint.textSize = size
      paint.color = color
      paint.typeface = typeface
      return StaticLayout.Builder.obtain(text, 0, text.length, paint, width)
        .setAlignment(Layout.Alignment.ALIGN_CENTER)
        .setLineSpacing(0f, 1.1f)
        .setMaxLines(4)
        .build()
    }

    fun draw(block: StaticLayout, top: Float): Float {
      canvas.save()
      canvas.translate(MARGIN, top)
      block.draw(canvas)
      canvas.restore()
      return top + block.height
    }

    var y = 56f
    y = draw(layout(time, 132f, 0xFFFFFFFF.toInt(), bold), y)
    y = draw(layout(title, 66f, 0xFFFFFFFF.toInt(), bold), y) + 18f
    if (lines != null) {
      for (i in 0 until lines.length()) {
        y = draw(layout(lines.optString(i), 54f, 0xFFE3E9FF.toInt(), regular), y) + 4f
      }
    }
    y += 26f
    if (question.isNotEmpty()) y = draw(layout(question, 50f, 0xFFFFE08A.toInt(), bold), y) + 18f
    if (goal.isNotEmpty()) y = draw(layout("🎯 $goal", 40f, 0xFFFFFFFF.toInt(), regular), y)

    // the quote and the call to act sit at the bottom edge, whatever the text above needed
    val footer = layout(listOf(quote, tap).filter { it.isNotEmpty() }.joinToString("\n"), 36f, 0xFFD5DBFF.toInt(), regular)
    draw(footer, maxOf(y + 20f, SIZE - footer.height - 50f))
    return bitmap
  }
}
