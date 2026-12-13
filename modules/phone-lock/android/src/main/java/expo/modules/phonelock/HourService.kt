package expo.modules.phonelock

import android.animation.ValueAnimator
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.provider.Settings
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.view.animation.DecelerateInterpolator
import android.view.animation.LinearInterpolator
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import kotlin.math.abs

/**
 * The hour's clock. It keeps a quiet notification counting down to the next question (or to the end of a
 * focus timer), and being a foreground service is what keeps the app alive on phones that kill anything
 * idle, Infinix among them. When the question comes it draws it as a card over whatever is open. The
 * card asks for nothing: a button, a swipe up or a minute of silence sends it away.
 */
class HourService : Service() {
  private val handler = Handler(Looper.getMainLooper())
  private var root: LinearLayout? = null
  private var params: WindowManager.LayoutParams? = null
  private var closing: ValueAnimator? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    running = true
    foreground()
    when (intent?.action) {
      ACTION_SHOW -> Muse.current(this)?.let { draw(it.optString("time"), it.optString("q"), it.optString("kind")) }
      ACTION_HIDE -> slideAway()
    }
    plan()
    if (!needed(this) && root == null && intent?.action != ACTION_SHOW) stopSelf()
    return START_STICKY
  }

  override fun onDestroy() {
    running = false
    handler.removeCallbacksAndMessages(null)
    removeCard()
    super.onDestroy()
  }

  /** Swiping the app away from the recent list must not end the clock. */
  override fun onTaskRemoved(rootIntent: Intent?) {
    if (Hourly.isEnabled(this)) Hourly.scheduleNext(this)
    super.onTaskRemoved(rootIntent)
  }

  /* the countdown */

  private val tick = Runnable {
    val now = System.currentTimeMillis()
    val focus = FocusTimer.endsAt(this)
    if (focus in 1..now) FocusTimer.finish(this)
    if (Hourly.isEnabled(this) && Hourly.prefs(this).getLong("nextAt", Long.MAX_VALUE) <= now) {
      Hourly.fire(this, false)
      Hourly.scheduleNext(this)
    }
    foreground()
    plan()
  }

  private fun target(): Long {
    val now = System.currentTimeMillis()
    val focus = FocusTimer.endsAt(this)
    if (focus > now) return focus
    return if (Hourly.isEnabled(this)) Hourly.prefs(this).getLong("nextAt", 0) else 0
  }

  private fun plan() {
    handler.removeCallbacks(tick)
    val at = target()
    if (at > 0) handler.postDelayed(tick, (at - System.currentTimeMillis()).coerceAtLeast(0) + 400)
  }

  private fun foreground() {
    val p = Hourly.payload(this)
    val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val channel = NotificationChannel(CHANNEL, "Hour timer", NotificationManager.IMPORTANCE_LOW)
      channel.setShowBadge(false)
      manager.createNotificationChannel(channel)
    }
    val at = target()
    val focusing = FocusTimer.endsAt(this) > System.currentTimeMillis()
    val builder = NotificationCompat.Builder(this, CHANNEL)
      .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
      .setContentTitle(if (focusing) p.optString("timerOn", "⏱") else p.optString("timerTitle", "⏳"))
      .setContentText(if (focusing) "" else p.optString("timerBody", ""))
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setColor(0xFF4772FA.toInt())
      .setPriority(NotificationCompat.PRIORITY_LOW)
      .setCategory(NotificationCompat.CATEGORY_STOPWATCH)
      .setContentIntent(Hourly.openApp(this, "hayati://checkin", 9350))
    if (at > 0) builder.setUsesChronometer(true).setChronometerCountDown(true).setWhen(at).setShowWhen(true)
    val notification: Notification = builder.build()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }
  }

  /* the card */

  private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()
  private fun window() = getSystemService(Context.WINDOW_SERVICE) as WindowManager

  private fun removeCard() {
    closing?.cancel()
    closing = null
    val view = root ?: return
    root = null
    try { window().removeView(view) } catch (e: Exception) {}
  }

  private fun slideAway() {
    closing?.cancel()
    val view = root ?: return finishIfIdle()
    view.animate().translationY(-view.height.toFloat()).alpha(0f).setDuration(220).withEndAction { removeCard(); finishIfIdle() }.start()
  }

  private fun finishIfIdle() {
    if (!needed(this)) stopSelf()
  }

  private fun draw(time: String, question: String, kind: String) {
    if (!allowed(this) || !wanted(this)) return finishIfIdle()
    removeCard()
    val p = Hourly.payload(this)
    val bold = Hourly.face(this, "Cairo_700Bold.ttf", Typeface.DEFAULT_BOLD)
    val regular = Hourly.face(this, "Cairo_400Regular.ttf", Typeface.DEFAULT)
    val white = Color.WHITE
    // the colour says what sort of question it is before it is read
    val (base, accent) = when (kind) {
      "aware" -> 0xFF12343B.toInt() to 0xFF8FE3D5.toInt()
      "alert" -> 0xFF6B2410.toInt() to 0xFFFFC58F.toInt()
      else -> 0xFF1E3FAE.toInt() to 0xFFFFE08A.toInt()
    }

    val card = LinearLayout(this)
    card.orientation = LinearLayout.VERTICAL
    card.layoutDirection = View.LAYOUT_DIRECTION_LOCALE
    card.setPadding(dp(22), dp(44), dp(22), dp(12))
    val shape = GradientDrawable()
    shape.setColor(base)
    val r = dp(28).toFloat()
    shape.cornerRadii = floatArrayOf(0f, 0f, 0f, 0f, r, r, r, r)
    card.background = shape

    fun label(text: String, size: Float, color: Int, face: Typeface, top: Int): TextView = TextView(this).apply {
      this.text = text
      textSize = size
      setTextColor(color)
      typeface = face
      gravity = Gravity.CENTER
      layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).also { it.topMargin = dp(top) }
    }
    fun button(text: String, solid: Boolean, size: Float = 16f, onTap: () -> Unit): TextView = label(text, size, if (solid) base else white, bold, 0).apply {
      setPadding(dp(6), dp(11), dp(6), dp(11))
      maxLines = 1
      val bg = GradientDrawable()
      bg.cornerRadius = dp(14).toFloat()
      bg.setColor(if (solid) white else 0x26FFFFFF)
      background = bg
      layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).also { it.marginStart = dp(4); it.marginEnd = dp(4) }
      setOnClickListener { onTap() }
    }
    fun row(top: Int, vararg views: View) = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      layoutDirection = View.LAYOUT_DIRECTION_LOCALE
      layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).also { it.topMargin = dp(top) }
      views.forEach { addView(it) }
    }

    card.addView(label("$time · ${p.optString("title")}", 16f, accent, bold, 0))
    card.addView(label(question, 25f, white, bold, 6))
    val goal = p.optString("goal")
    if (goal.isNotEmpty()) card.addView(label("🎯 $goal", 14f, 0xCCFFFFFF.toInt(), regular, 6))

    // writing stays hidden until asked for, so the card is never a form to fill
    val field = EditText(this).apply {
      hint = p.optString("hint", "…")
      setHintTextColor(0x99FFFFFF.toInt())
      setTextColor(white)
      textSize = 17f
      typeface = regular
      minLines = 2
      maxLines = 4
      gravity = Gravity.TOP or Gravity.START
      setPadding(dp(14), dp(10), dp(14), dp(10))
      background = GradientDrawable().also { it.cornerRadius = dp(14).toFloat(); it.setColor(0x26FFFFFF) }
      visibility = View.GONE
      layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).also { it.topMargin = dp(14) }
    }
    card.addView(field)

    lateinit var write: TextView
    write = button(p.optString("writeLabel", "✍️"), true) {
      if (field.visibility == View.VISIBLE) {
        Muse.save(this, field.text.toString())
      } else {
        holdOpen()
        field.visibility = View.VISIBLE
        write.text = p.optString("saveLabel", "✓")
        // only now may the card take the keyboard; until then typing belongs to the app underneath
        params?.let { it.flags = it.flags and WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE.inv(); try { window().updateViewLayout(card, it) } catch (e: Exception) {} }
        field.requestFocus()
        field.postDelayed({ (getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager).showSoftInput(field, InputMethodManager.SHOW_IMPLICIT) }, 150)
      }
    }
    val voice = button(p.optString("voiceLabel", "🎙"), false) {
      try {
        startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("hayati://journal?voice=1")).setPackage(packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP))
      } catch (e: Exception) {}
      Muse.close(this)
    }
    card.addView(row(16, write, voice, button(p.optString("okLabel", "OK"), false) { Muse.close(this) }))

    // the timer: one tap gives the coming stretch a length
    val unit = p.optString("minutes", "min")
    card.addView(label(p.optString("timerAsk", "⏱"), 13f, 0xB3FFFFFF.toInt(), regular, 12))
    card.addView(row(4, *listOf(15, 25, 45, 60).map { m -> button("$m $unit", false, 14f) { FocusTimer.start(this, m); Muse.close(this) } }.toTypedArray()))

    val bar = View(this)
    bar.background = GradientDrawable().also { it.cornerRadius = dp(2).toFloat(); it.setColor(accent) }
    bar.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(3)).also { it.topMargin = dp(14) }
    card.addView(bar)

    // a swipe up sends it away
    var downY = 0f
    card.setOnTouchListener { view, event ->
      when (event.action) {
        MotionEvent.ACTION_DOWN -> downY = event.rawY
        MotionEvent.ACTION_MOVE -> view.translationY = (event.rawY - downY).coerceAtMost(0f)
        MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL ->
          if (downY - event.rawY > dp(70)) Muse.close(this)
          else if (abs(view.translationY) > 0) view.animate().translationY(0f).setDuration(180).start()
      }
      true
    }

    val lp = WindowManager.LayoutParams(
      WindowManager.LayoutParams.MATCH_PARENT,
      WindowManager.LayoutParams.WRAP_CONTENT,
      WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
      WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
      PixelFormat.TRANSLUCENT,
    )
    lp.gravity = Gravity.TOP
    try {
      window().addView(card, lp)
    } catch (e: Exception) {
      return finishIfIdle()
    }
    root = card
    params = lp
    card.alpha = 0f
    card.post {
      card.translationY = -card.height.toFloat()
      card.alpha = 1f
      card.animate().translationY(0f).setDuration(420).setInterpolator(DecelerateInterpolator(2.2f)).start()
    }
    closing = ValueAnimator.ofFloat(1f, 0f).apply {
      duration = STAY_MS
      interpolator = LinearInterpolator()
      addUpdateListener { bar.scaleX = it.animatedValue as Float }
      start()
    }
    handler.postDelayed(autoClose, STAY_MS)
  }

  // left alone, the card goes but its notification stays until it is read
  private val autoClose = Runnable { slideAway() }

  private fun holdOpen() {
    closing?.cancel()
    handler.removeCallbacks(autoClose)
  }

  companion object {
    private const val CHANNEL = "hour-timer"
    private const val NOTIFICATION_ID = 7345
    private const val STAY_MS = 60_000L
    private const val ACTION_SHOW = "expo.modules.phonelock.HOUR_SHOW"
    private const val ACTION_HIDE = "expo.modules.phonelock.HOUR_HIDE"

    @Volatile
    var running = false

    fun allowed(context: Context): Boolean = Settings.canDrawOverlays(context)
    fun wanted(context: Context): Boolean = Hourly.prefs(context).getBoolean("overlay", true)
    fun setWanted(context: Context, on: Boolean) = Hourly.prefs(context).edit().putBoolean("overlay", on).apply()

    /** The clock runs while the hourly question or a focus timer is on. */
    fun needed(context: Context): Boolean = Hourly.isEnabled(context) || FocusTimer.endsAt(context) > System.currentTimeMillis()

    private fun send(context: Context, action: String?) {
      try {
        ContextCompat.startForegroundService(context, Intent(context, HourService::class.java).setAction(action))
      } catch (e: Exception) {
        // refused from the background; the alarm and its notification still ask
        Hourly.prefs(context).edit().putString("serviceError", e.javaClass.simpleName).apply()
      }
    }

    fun show(context: Context) {
      if (needed(context) || (allowed(context) && wanted(context))) send(context, ACTION_SHOW)
    }

    fun hideCard(context: Context) {
      if (running) send(context, ACTION_HIDE)
    }

    /** Starts, refreshes or ends the clock to match the settings. */
    fun sync(context: Context) {
      if (needed(context)) send(context, null) else if (running) context.stopService(Intent(context, HourService::class.java))
    }
  }
}
