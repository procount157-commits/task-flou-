package expo.modules.phonelock

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Fires at the top of each hour, when the focus timer runs out, and after a restart or an update of the
 * app, which both wipe every alarm the app had booked.
 */
class HourlyReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val revived = intent.action == Intent.ACTION_BOOT_COMPLETED || intent.action == Intent.ACTION_MY_PACKAGE_REPLACED ||
      intent.action == "android.intent.action.QUICKBOOT_POWERON"
    if (revived) {
      Alarms.restore(context)
      Nudges.restore(context)
    }
    if (intent.action == FocusTimer.ACTION_END) {
      FocusTimer.finish(context)
      return
    }
    if (!Hourly.isEnabled(context)) return
    if (!revived) Hourly.fire(context, false)
    Hourly.scheduleNext(context)
    HourService.sync(context)
  }
}
