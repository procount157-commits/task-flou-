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
  private var root: View? = null
  private var sheet: View? = null
  // the pause: until it reaches zero the card cannot be sent away
  private var left = 0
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
      .setColor(0xFF0A84FF.toInt())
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
    sheet = null
    handler.removeCallbacks(autoClose)
    try { window().removeView(view) } catch (e: Exception) {}
  }

  private fun slideAway() {
    closing?.cancel()
    val view = root ?: return finishIfIdle()
    val card = sheet ?: view
    view.animate().alpha(0f).setDuration(220).start()
    card.animate().translationY(card.height.toFloat()).setDuration(220).withEndAction { removeCard(); finishIfIdle() }.start()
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
    val soft = 0xB3FFFFFF.toInt()
    // one calm dark surface; only a thin accent says what sort of question it is
    val accent = when (kind) {
      "aware" -> 0xFF30D158.toInt()
      "alert" -> 0xFFFF9F0A.toInt()
      else -> 0xFF0A84FF.toInt()
    }
    val surface = 0xFF1C1C1E.toInt()
    val raised = 0xFF2C2C2E.toInt()

    // while the count runs, the whole screen waits behind a veil
    val shade = android.widget.FrameLayout(this)
    shade.setBackgroundColor(0xB3000000.toInt())
    val card = LinearLayout(this)
    card.orientation = LinearLayout.VERTICAL
    card.layoutDirection = View.LAYOUT_DIRECTION_LOCALE
    val navId = resources.getIdentifier("navigation_bar_height", "dimen", "android")
    val navBar = if (navId > 0) resources.getDimensionPixelSize(navId) else dp(24)
    card.setPadding(dp(20), dp(10), dp(20), dp(14) + navBar)
    val shape = GradientDrawable()
    shape.setColor(surface)
    val r = dp(26).toFloat()
    shape.cornerRadii = floatArrayOf(r, r, r, r, 0f, 0f, 0f, 0f)
    card.background = shape
    card.elevation = dp(16).toFloat()

    fun label(text: String, size: Float, color: Int, face: Typeface, top: Int, center: Boolean = false): TextView = TextView(this).apply {
      this.text = text
      textSize = size
      setTextColor(color)
      typeface = face
      gravity = if (center) Gravity.CENTER else Gravity.START
      textAlignment = if (center) View.TEXT_ALIGNMENT_CENTER else View.TEXT_ALIGNMENT_VIEW_START
      setLineSpacing(0f, 1.1f)
      layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).also { it.topMargin = dp(top) }
    }
    fun pill(text: String, fill: Int, ink: Int, size: Float, weight: Float, onTap: () -> Unit): TextView = label(text, size, ink, bold, 0, true).apply {
      setPadding(dp(8), dp(10), dp(8), dp(10))
      maxLines = 1
      background = GradientDrawable().also { it.cornerRadius = dp(14).toFloat(); it.setColor(fill) }
      layoutParams = LinearLayout.LayoutParams(if (weight > 0) 0 else ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, weight).also { it.marginStart = dp(4); it.marginEnd = dp(4) }
      setOnClickListener { onTap() }
    }
    fun row(top: Int, vararg views: View) = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      layoutDirection = View.LAYOUT_DIRECTION_LOCALE
      gravity = Gravity.CENTER_VERTICAL
      layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).also { it.topMargin = dp(top) }
      views.forEach { addView(it) }
    }

    // the handle says it can be swiped away
    card.addView(View(this).apply {
      background = GradientDrawable().also { it.cornerRadius = dp(2).toFloat(); it.setColor(0x40FFFFFF) }
      layoutParams = LinearLayout.LayoutParams(dp(36), dp(4)).also { it.gravity = Gravity.CENTER_HORIZONTAL }
    })
    card.addView(label("$time  ·  ${p.optString("title")}", 13f, accent, bold, 12))
    card.addView(label(question, 21f, white, bold, 4))
    val goal = p.optString("goal")
    if (goal.isNotEmpty()) card.addView(label("🎯  $goal", 13f, soft, regular, 6))

    // writing stays hidden until asked for, so the card is never a form to fill
    val field = EditText(this).apply {
      hint = p.optString("hint", "…")
      setHintTextColor(0x80FFFFFF.toInt())
      setTextColor(white)
      textSize = 16f
      typeface = regular
      minLines = 2
      maxLines = 4
      gravity = Gravity.TOP or Gravity.START
      textAlignment = View.TEXT_ALIGNMENT_VIEW_START
      setPadding(dp(14), dp(10), dp(14), dp(10))
      background = GradientDrawable().also { it.cornerRadius = dp(14).toFloat(); it.setColor(raised) }
      visibility = View.GONE
      layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).also { it.topMargin = dp(14) }
    }
    card.addView(field)

    lateinit var write: TextView
    write = pill(p.optString("writeLabel", "✍️"), accent, surface, 15f, 1.4f) {
      if (field.visibility == View.VISIBLE) {
        Muse.save(this, field.text.toString())
      } else {
        holdOpen()
        field.visibility = View.VISIBLE
        write.text = p.optString("saveLabel", "✓")
        // only now may the card take the keyboard; until then typing belongs to the app underneath
        params?.let { it.flags = it.flags and WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE.inv(); try { window().updateViewLayout(root, it) } catch (e: Exception) {} }
        field.requestFocus()
        field.postDelayed({ (getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager).showSoftInput(field, InputMethodManager.SHOW_IMPLICIT) }, 150)
      }
    }
    val voice = pill(p.optString("voiceLabel", "🎙"), raised, white, 15f, 1f) {
      try {
        startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("hayati://journal?voice=1")).setPackage(packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP))
      } catch (e: Exception) {}
      Muse.close(this)
    }
    val okText = p.optString("okLabel", "OK")
    val ok = pill("$okText · $PAUSE_S", 0x00000000, 0x66FFFFFF, 15f, 0.9f) { if (left <= 0) Muse.close(this) }

    // the pause itself: a count from sixty and the questions worth asking before picking the phone up
    val pauses = p.optJSONArray("pause")
    val count = label("$PAUSE_S", 44f, accent, bold, 0, true).apply {
      layoutParams = LinearLayout.LayoutParams(dp(84), ViewGroup.LayoutParams.WRAP_CONTENT)
      includeFontPadding = false
    }
    val ask = label(pauses?.optString(0) ?: "", 16.5f, white, bold, 0).apply {
      layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).also { it.marginStart = dp(10) }
      minLines = 2
    }
    card.addView(row(16, count, ask).apply {
      setPadding(dp(12), dp(12), dp(14), dp(12))
      background = GradientDrawable().also { it.cornerRadius = dp(18).toFloat(); it.setColor(raised) }
    })
    left = PAUSE_S
    val tick = object : Runnable {
      override fun run() {
        if (root !== shade) return
        left -= 1
        count.text = "${maxOf(0, left)}"
        val n = pauses?.length() ?: 0
        if (n > 1 && left > 0 && left % 8 == 0) {
          ask.animate().alpha(0f).setDuration(160).withEndAction {
            ask.text = pauses?.optString(((PAUSE_S - left) / 8) % n)
            ask.animate().alpha(1f).setDuration(220).start()
          }.start()
        }
        if (left <= 0) {
          ok.text = okText
          ok.setTextColor(white)
          (ok.background as? GradientDrawable)?.setColor(raised)
          // the screen behind comes back to the hand
          shade.setBackgroundColor(0x00000000)
          params?.let { it.flags = it.flags or WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL; it.height = WindowManager.LayoutParams.WRAP_CONTENT; try { window().updateViewLayout(shade, it) } catch (e: Exception) {} }
          if (!held) handler.postDelayed(autoClose, AFTER_MS)
          return
        }
        ok.text = "$okText · $left"
        handler.postDelayed(this, 1000)
      }
    }
    card.addView(row(14, write, voice, ok))

    // the timer: one quiet line, one tap gives the coming stretch a length
    val unit = p.optString("minutes", "min")
    card.addView(label(p.optString("timerAsk", "⏱"), 12.5f, soft, regular, 14))
    val chips = listOf(15, 25, 45, 60).map { m -> pill("$m $unit", raised, white, 13.5f, 1f) { FocusTimer.start(this, m); Muse.close(this) } }
    card.addView(row(6, *chips.toTypedArray()))

    val bar = View(this)
    bar.background = GradientDrawable().also { it.cornerRadius = dp(2).toFloat(); it.setColor(accent) }
    bar.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(2)).also { it.topMargin = dp(14) }
    card.addView(bar)

    // a swipe down sends it away
    var downY = 0f
    card.setOnTouchListener { view, event ->
      when (event.action) {
        MotionEvent.ACTION_DOWN -> downY = event.rawY
        MotionEvent.ACTION_MOVE -> if (left <= 0) view.translationY = (event.rawY - downY).coerceAtLeast(0f)
        MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL ->
          if (event.rawY - downY > dp(70) && left <= 0) Muse.close(this)
          else if (abs(view.translationY) > 0) view.animate().translationY(0f).setDuration(180).start()
      }
      true
    }

    val lp = WindowManager.LayoutParams(
      WindowManager.LayoutParams.MATCH_PARENT,
      WindowManager.LayoutParams.MATCH_PARENT,
      WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
      WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
      PixelFormat.TRANSLUCENT,
    )
    lp.gravity = Gravity.BOTTOM
    lp.softInputMode = WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE
    shade.addView(card, android.widget.FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM))
    // a touch on the veil does nothing: the minute is the point
    shade.setOnClickListener { }
    try {
      window().addView(shade, lp)
    } catch (e: Exception) {
      return finishIfIdle()
    }
    root = shade
    sheet = card
    params = lp
    held = false
    card.alpha = 0f
    card.post {
      card.translationY = card.height.toFloat()
      card.alpha = 1f
      card.animate().translationY(0f).setDuration(420).setInterpolator(DecelerateInterpolator(2.2f)).start()
    }
    handler.postDelayed(tick, 1000)
    closing = ValueAnimator.ofFloat(1f, 0f).apply {
      duration = PAUSE_S * 1000L
      interpolator = LinearInterpolator()
      addUpdateListener { bar.scaleX = it.animatedValue as Float }
      start()
    }
  }

  // left alone, the card goes but its notification stays until it is read
  private val autoClose = Runnable { slideAway() }

  private var held = false

  private fun holdOpen() {
    held = true
    closing?.cancel()
    handler.removeCallbacks(autoClose)
  }

  companion object {
    private const val CHANNEL = "hour-timer"
    private const val NOTIFICATION_ID = 7345
    private const val PAUSE_S = 60
    // once the count is done, a card left alone goes after this long
    private const val AFTER_MS = 30_000L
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
