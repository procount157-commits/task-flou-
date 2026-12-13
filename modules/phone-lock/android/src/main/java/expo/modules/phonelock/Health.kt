package expo.modules.phonelock

import android.app.AlarmManager
import android.app.NotificationManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import org.json.JSONObject

/** What this phone allows the app to do in the background, and the way to each system page that decides it. */
object Health {
  fun report(context: Context): String {
    val power = context.getSystemService(Context.POWER_SERVICE) as PowerManager
    val alarms = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    val notes = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    val p = Hourly.prefs(context)
    return JSONObject()
      .put("maker", Build.MANUFACTURER)
      .put("model", Build.MODEL)
      .put("sdk", Build.VERSION.SDK_INT)
      .put("battery", power.isIgnoringBatteryOptimizations(context.packageName))
      .put("overlay", Settings.canDrawOverlays(context))
      .put("exact", Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarms.canScheduleExactAlarms())
      .put("notify", notes.areNotificationsEnabled())
      .put("fullScreen", Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE || notes.canUseFullScreenIntent())
      .put("autostart", autostartPages().isNotEmpty())
      .put("running", HourService.running)
      .put("enabled", Hourly.isEnabled(context))
      .put("nextAt", p.getLong("nextAt", 0))
      .put("lastFired", p.getLong("lastFired", 0))
      .put("serviceError", p.getString("serviceError", ""))
      .toString()
  }

  // Each maker hides "may start by itself" in its own app; there is no Android setting for it.
  private fun autostartPages(): List<ComponentName> = when (Build.MANUFACTURER.lowercase()) {
    "infinix", "tecno", "itel", "transsion", "infinix mobility limited", "tecno mobile limited" -> listOf(
      ComponentName("com.transsion.phonemaster", "com.cyin.himgr.autostart.AutoStartActivity"),
      ComponentName("com.transsion.phonemanager", "com.itel.autobootmanager.activity.AutoBootMgrActivity"),
    )
    "xiaomi", "redmi", "poco" -> listOf(ComponentName("com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity"))
    "oppo", "realme" -> listOf(
      ComponentName("com.coloros.safecenter", "com.coloros.safecenter.permission.startup.StartupAppListActivity"),
      ComponentName("com.coloros.safecenter", "com.coloros.safecenter.startupapp.StartupAppListActivity"),
    )
    "vivo" -> listOf(ComponentName("com.vivo.permissionmanager", "com.vivo.permissionmanager.activity.BgStartUpManagerActivity"))
    "huawei", "honor" -> listOf(ComponentName("com.huawei.systemmanager", "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity"))
    "samsung" -> listOf(ComponentName("com.samsung.android.lool", "com.samsung.android.sm.ui.battery.BatteryActivity"))
    else -> emptyList()
  }

  /** Opens the page for [what]; false when only the app's general settings page could be opened. */
  fun open(context: Context, what: String): Boolean {
    val self = Uri.parse("package:" + context.packageName)
    val wanted: List<Intent> = when (what) {
      "battery" -> listOf(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, self), Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
      "overlay" -> listOf(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, self))
      "exact" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) listOf(Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, self)) else emptyList()
      "fullScreen" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) listOf(Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, self)) else emptyList()
      "notify" -> listOf(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName))
      "autostart" -> autostartPages().map { Intent().setComponent(it) } +
        listOf("com.transsion.phonemaster", "com.transsion.phonemanager").mapNotNull { context.packageManager.getLaunchIntentForPackage(it) }
      else -> emptyList()
    }
    for (intent in wanted) {
      try {
        context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        return true
      } catch (e: Exception) {
        // this phone has no such page, or guards it; try the next way in
      }
    }
    try { context.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, self).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (e: Exception) {}
    return false
  }
}
