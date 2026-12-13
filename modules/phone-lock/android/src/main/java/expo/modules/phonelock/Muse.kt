package expo.modules.phonelock

import android.app.AlarmManager
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.RemoteInput
import org.json.JSONArray
import org.json.JSONObject
import java.util.Calendar

/**
 * The hour's question: one that wakes the user up, warns or encourages. Nothing has to be answered. It
 * can be waved away, left to close by itself, or turned into a thought that is written on the spot and
 * waits in a queue until the app files it in that day's journal.
 */
object Muse {
  const val ACTION_WRITE = "expo.modules.phonelock.MUSE_WRITE"
  const val ACTION_OK = "expo.modules.phonelock.MUSE_OK"
  const val KEY_TEXT = "thought"
  private const val CODE = 9300

  private fun read(context: Context): JSONObject =
    try { JSONObject(Hourly.prefs(context).getString("muse", "{}") ?: "{}") } catch (e: Exception) { JSONObject() }

  private fun write(context: Context, s: JSONObject) = Hourly.prefs(context).edit().putString("muse", s.toString()).apply()

  /** The question on show, or null when there is none. */
  fun current(context: Context): JSONObject? = read(context).let { if (it.optBoolean("open", false)) it else null }

  fun start(context: Context) {
    val p = Hourly.payload(context)
    val bank = p.optJSONArray("muse") ?: JSONArray()
    val now = Calendar.getInstance()
    val prefs = Hourly.prefs(context)
    // walks the bank in order, so no question returns before all the others have been asked
    val turn = prefs.getInt("museTurn", now.get(Calendar.DAY_OF_YEAR) * 5)
    prefs.edit().putInt("museTurn", turn + 1).apply()
    val item = if (bank.length() == 0) null else bank.optJSONObject(turn % bank.length())
    val s = JSONObject()
      .put("open", true)
      .put("date", String.format("%04d-%02d-%02d", now.get(Calendar.YEAR), now.get(Calendar.MONTH) + 1, now.get(Calendar.DAY_OF_MONTH)))
      .put("time", String.format("%02d:%02d", now.get(Calendar.HOUR_OF_DAY), now.get(Calendar.MINUTE)))
      .put("q", item?.optString("q") ?: p.optString("title"))
      .put("kind", item?.optString("kind") ?: "")
    write(context, s)
    notify(context, s, p)
    HourService.show(context)
    if (Speaker.enabled(context)) Speaker.say(context, p.optString("title") + " " + s.optString("q"))
  }

  private fun broadcast(context: Context, code: Int, action: String, mutable: Boolean): PendingIntent =
    PendingIntent.getBroadcast(
      context, code, Intent(context, MuseReceiver::class.java).setAction(action),
      PendingIntent.FLAG_UPDATE_CURRENT or (if (mutable) PendingIntent.FLAG_MUTABLE else PendingIntent.FLAG_IMMUTABLE),
    )

  private fun notify(context: Context, s: JSONObject, p: JSONObject) {
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) manager.createNotificationChannel(Hourly.loudChannel(context, Hourly.CHANNEL, "Hourly question"))
    val question = s.optString("q")
    val card = Hourly.drawCard(context, s.optString("time").take(2) + ":00", p.optString("title"), null, question, p.optString("goal"), "", "")
    val input = RemoteInput.Builder(KEY_TEXT).setLabel(p.optString("hint", "…")).build()
    val builder = NotificationCompat.Builder(context, Hourly.CHANNEL)
      .setSmallIcon(android.R.drawable.ic_popup_reminder)
      .setContentTitle(p.optString("title"))
      .setContentText(question)
      .setLargeIcon(card)
      .setStyle(NotificationCompat.BigPictureStyle().bigPicture(card).bigLargeIcon(null as Bitmap?).setSummaryText(question))
      .setPriority(NotificationCompat.PRIORITY_MAX)
      .setCategory(NotificationCompat.CATEGORY_REMINDER)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setColor(0xFF4772FA.toInt())
      .setAutoCancel(true)
      .setContentIntent(Hourly.openApp(context, "hayati://journal?write=1", CODE + 1))
      .addAction(
        NotificationCompat.Action.Builder(android.R.drawable.ic_menu_edit, p.optString("writeLabel", "✍️"), broadcast(context, CODE + 2, ACTION_WRITE, true))
          .addRemoteInput(input).build(),
      )
      .addAction(0, p.optString("voiceLabel", "🎙"), Hourly.openApp(context, "hayati://journal?voice=1", CODE + 3))
      .addAction(0, p.optString("okLabel", "OK"), broadcast(context, CODE + 4, ACTION_OK, false))
    try {
      manager.notify(Hourly.NOTIFICATION_ID, builder.build())
    } catch (e: SecurityException) {
      // notifications are off; the app's reliability screen says so
    }
  }

  /** Keeps a written thought for the journal and takes the question down. */
  fun save(context: Context, text: String) {
    val s = read(context)
    val clean = text.trim()
    if (clean.isNotEmpty()) {
      enqueue(
        context,
        JSONObject().put("thought", true).put("date", s.optString("date")).put("time", s.optString("time"))
          .put("id", s.optString("date") + " " + s.optString("time") + " " + System.currentTimeMillis())
          .put("answers", JSONArray().put(JSONObject().put("q", s.optString("q")).put("a", clean))),
      )
    }
    close(context)
  }

  fun close(context: Context) {
    write(context, read(context).put("open", false))
    (context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).cancel(Hourly.NOTIFICATION_ID)
    HourService.hideCard(context)
  }

  /* thoughts (and, from older versions, answered sessions) the app has not filed yet */

  private fun queue(context: Context) = try { JSONArray(Hourly.prefs(context).getString("queue", "[]") ?: "[]") } catch (e: Exception) { JSONArray() }

  @Synchronized
  private fun enqueue(context: Context, s: JSONObject) {
    val q = queue(context).put(s)
    while (q.length() > 400) q.remove(0)
    // written straight to disk: a battery saver may kill the app the next second
    Hourly.prefs(context).edit().putString("queue", q.toString()).commit()
  }

  @Synchronized
  fun take(context: Context): String {
    val out = queue(context).toString()
    Hourly.prefs(context).edit().putString("queue", "[]").apply()
    return out
  }
}

class MuseReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    when (intent.action) {
      Muse.ACTION_OK -> Muse.close(context)
      Muse.ACTION_WRITE -> Muse.save(context, RemoteInput.getResultsFromIntent(intent)?.getCharSequence(Muse.KEY_TEXT)?.toString() ?: "")
    }
  }
}

/** A countdown the user starts from the hour's card or the app; it ends on time with the app closed. */
object FocusTimer {
  const val ACTION_END = "expo.modules.phonelock.FOCUS_END"
  private const val CODE = 9400
  private const val NOTIFICATION_ID = 7346

  private fun pending(context: Context) = PendingIntent.getBroadcast(
    context, CODE, Intent(context, HourlyReceiver::class.java).setAction(ACTION_END), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
  )

  fun endsAt(context: Context): Long = Hourly.prefs(context).getLong("focusEnd", 0)

  fun start(context: Context, minutes: Int) {
    val at = System.currentTimeMillis() + minutes.coerceIn(1, 600) * 60_000L
    Hourly.prefs(context).edit().putLong("focusEnd", at).putInt("focusMinutes", minutes).apply()
    val alarms = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarms.canScheduleExactAlarms()) {
      alarms.setAlarmClock(AlarmManager.AlarmClockInfo(at, Hourly.openApp(context, "hayati://checkin", CODE + 1)), pending(context))
    } else alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending(context))
    HourService.sync(context)
  }

  fun stop(context: Context) {
    (context.getSystemService(Context.ALARM_SERVICE) as AlarmManager).cancel(pending(context))
    Hourly.prefs(context).edit().remove("focusEnd").apply()
    HourService.sync(context)
  }

  @Synchronized
  fun finish(context: Context) {
    // the service's own clock and the alarm both land here; only the first one speaks
    if (endsAt(context) == 0L) return
    stop(context)
    val p = Hourly.payload(context)
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) manager.createNotificationChannel(Hourly.loudChannel(context, Hourly.CHANNEL, "Hourly question"))
    val builder = NotificationCompat.Builder(context, Hourly.CHANNEL)
      .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
      .setContentTitle(p.optString("timerDone", "⏱"))
      .setContentText(p.optString("timerDoneBody", ""))
      .setPriority(NotificationCompat.PRIORITY_MAX)
      .setCategory(NotificationCompat.CATEGORY_ALARM)
      .setColor(0xFF4772FA.toInt())
      .setAutoCancel(true)
      .setContentIntent(Hourly.openApp(context, "hayati://checkin", CODE + 2))
    try { manager.notify(NOTIFICATION_ID, builder.build()) } catch (e: SecurityException) {}
    if (Speaker.enabled(context)) Speaker.say(context, p.optString("timerDone"))
  }
}
