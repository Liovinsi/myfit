package com.inkyank.myfit.health

import android.Manifest
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import androidx.core.app.NotificationManagerCompat
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import org.json.JSONObject

@CapacitorPlugin(
    name = "MyFitNative",
    permissions = [
        Permission(alias = "notifications", strings = [Manifest.permission.POST_NOTIFICATIONS]),
        Permission(alias = "activityRecognition", strings = [Manifest.permission.ACTIVITY_RECOGNITION])
    ]
)
class MyFitNativePlugin : Plugin() {
    private var foregroundSession: StepSensorSession? = null
    private var pendingRoute: String? = null
    private val handler = Handler(Looper.getMainLooper())
    private var stepEmitScheduled = false

    private val stepListener: (String, Int) -> Unit = { _, _ -> scheduleStepEmit() }
    private val waterListener: (JSONObject) -> Unit = { entry ->
        handler.post { notifyListeners("waterLogged", JSObject.fromJSONObject(entry), true) }
    }

    override fun load() {
        NotificationHelper.ensureChannels(context)
        StepStore.addListener(stepListener)
        WaterStore.listener = waterListener
        pendingRoute = activity?.intent?.getStringExtra(NotificationHelper.EXTRA_ROUTE)
        activity?.intent?.removeExtra(NotificationHelper.EXTRA_ROUTE)
    }

    override fun handleOnNewIntent(intent: Intent) {
        val route = intent.getStringExtra(NotificationHelper.EXTRA_ROUTE) ?: return
        intent.removeExtra(NotificationHelper.EXTRA_ROUTE)
        notifyListeners("openRoute", JSObject().put("route", route), true)
    }

    override fun handleOnResume() {
        StepTrackerService.startIfEnabled(context)
        startForegroundSessionIfNeeded()
        // WebView visibility events are unreliable on resume; tell the web app explicitly.
        notifyListeners("appResumed", JSObject())
    }

    override fun handleOnPause() {
        foregroundSession?.stop()
        foregroundSession = null
    }

    override fun handleOnDestroy() {
        handleOnPause()
        StepStore.removeListener(stepListener)
        if (WaterStore.listener === waterListener) WaterStore.listener = null
        handler.removeCallbacksAndMessages(null)
    }

    /** While the app is visible and the background service is off, read the sensor directly. */
    private fun startForegroundSessionIfNeeded() {
        if (!HealthPrefs.stepsEnabled(context) || !HealthPrefs.hasActivityPermission(context)) return
        if (StepTrackerService.isRunning || foregroundSession?.activeSource != null) return
        // If the background service is (about to start) counting, it takes
        // over this session, so steps are never counted twice.
        foregroundSession?.stop()
        foregroundSession = StepSensorSession(context, priority = StepSessionArbiter.Priority.FOREGROUND).also { it.start() }
    }

    private fun scheduleStepEmit() {
        if (stepEmitScheduled) return
        stepEmitScheduled = true
        handler.postDelayed({
            stepEmitScheduled = false
            val today = HealthPrefs.dateKey()
            notifyListeners("stepsUpdated", JSObject().put("dateKey", today).put("steps", StepStore.stepsFor(context, today)))
        }, 1000)
    }

    // ---------- status & permissions ----------

    private fun statusObject(): JSObject {
        val sensors = StepSensorSession.availability(context)
        val pm = context.getSystemService(PowerManager::class.java)
        val water = HealthPrefs.water(context)
        val prefs = HealthPrefs.prefs(context)
        val activitySource = when {
            sensors["stepCounter"] == true -> "counter"
            sensors["stepDetector"] == true -> "detector"
            sensors["accelerometer"] == true -> "accelerometer"
            else -> "none"
        }
        return JSObject()
            .put("sensors", JSObject().apply { sensors.forEach { (k, v) -> put(k, v) } })
            .put("stepSource", activitySource)
            .put("stepsEnabled", HealthPrefs.stepsEnabled(context))
            .put("backgroundTracking", HealthPrefs.stepsBackground(context))
            .put("backgroundServiceRunning", StepTrackerService.isRunning)
            .put("lastStepReadingAt", StepStore.lastReadingAt(context))
            .put(
                "permissions",
                JSObject()
                    .put("notifications", permissionString(HealthPrefs.hasNotificationPermission(context), "notifications"))
                    .put("notificationsEnabledInSystem", NotificationManagerCompat.from(context).areNotificationsEnabled())
                    .put("activityRecognition", permissionString(HealthPrefs.hasActivityPermission(context), "activityRecognition"))
                    .put("exactAlarms", ReminderScheduler.canScheduleExact(context))
                    .put("ignoringBatteryOptimizations", pm.isIgnoringBatteryOptimizations(context.packageName))
            )
            .put("waterSlotsPerDay", ReminderScheduler.waterSlots(water.startMinutes, water.endMinutes, water.intervalMinutes).size)
            .put("waterNextAt", prefs.getLong("water_next_at", 0L))
            .put("quoteNextAt", prefs.getLong("quote_next_at", 0L))
            .put("sdkInt", Build.VERSION.SDK_INT)
    }

    private fun permissionString(granted: Boolean, alias: String): String {
        if (granted) return "granted"
        return getPermissionState(alias)?.toString()?.lowercase() ?: "denied"
    }

    @PluginMethod
    fun getStatus(call: PluginCall) = call.resolve(statusObject())

    @PluginMethod
    fun requestNotificationPermission(call: PluginCall) {
        if (HealthPrefs.hasNotificationPermission(context)) {
            call.resolve(statusObject())
            return
        }
        requestPermissionForAlias("notifications", call, "permissionCallback")
    }

    @PluginMethod
    fun requestActivityPermission(call: PluginCall) {
        if (HealthPrefs.hasActivityPermission(context)) {
            call.resolve(statusObject())
            return
        }
        requestPermissionForAlias("activityRecognition", call, "permissionCallback")
    }

    @PermissionCallback
    private fun permissionCallback(call: PluginCall) {
        // Permission may have just been granted: (re)start whatever depends on it.
        ReminderScheduler.scheduleAll(context)
        StepTrackerService.startIfEnabled(context)
        startForegroundSessionIfNeeded()
        call.resolve(statusObject())
    }

    // ---------- configuration ----------

    @PluginMethod
    fun configure(call: PluginCall) {
        val editor = HealthPrefs.prefs(context).edit()
        call.getObject("steps")?.let { steps ->
            editor.putBoolean("steps_enabled", steps.optBoolean("enabled", false))
            editor.putBoolean("steps_background", steps.optBoolean("background", true))
        }
        call.getObject("water")?.let { water ->
            editor.putBoolean("water_enabled", water.optBoolean("enabled", false))
            editor.putInt("water_start", water.optInt("startMinutes", HealthPrefs.DEFAULT_WATER_START).coerceIn(0, 1439))
            editor.putInt("water_end", water.optInt("endMinutes", HealthPrefs.DEFAULT_WATER_END).coerceIn(0, 1439))
            editor.putInt("water_interval", water.optInt("intervalMinutes", HealthPrefs.DEFAULT_WATER_INTERVAL).coerceIn(5, 720))
            editor.putInt("water_amount", water.optInt("amountMl", HealthPrefs.DEFAULT_WATER_AMOUNT).coerceIn(50, 2000))
        }
        call.getObject("quote")?.let { quote ->
            editor.putBoolean("quote_enabled", quote.optBoolean("enabled", false))
            editor.putInt("quote_minutes", quote.optInt("minutes", HealthPrefs.DEFAULT_QUOTE_MINUTES).coerceIn(0, 1439))
            quote.optJSONObject("quotes")?.let { editor.putString("quotes_json", it.toString()) }
        }
        editor.commit()

        ReminderScheduler.scheduleAll(context)
        if (HealthPrefs.stepsEnabled(context) && HealthPrefs.stepsBackground(context)) {
            foregroundSession?.stop()
            foregroundSession = null
            StepTrackerService.startIfEnabled(context)
        } else {
            StepTrackerService.stop(context)
        }
        if (HealthPrefs.stepsEnabled(context)) {
            handler.postDelayed({ startForegroundSessionIfNeeded() }, 500)
        } else {
            handleOnPause()
        }
        call.resolve(statusObject())
    }

    // ---------- steps ----------

    @PluginMethod
    fun getSteps(call: PluginCall) {
        val days = StepStore.readDays(context)
        val today = HealthPrefs.dateKey()
        call.resolve(
            JSObject()
                .put("dateKey", today)
                .put("steps", days.optInt(today, 0))
                .put("days", JSObject.fromJSONObject(days))
                .put("source", StepStore.source(context))
        )
    }

    // ---------- water entries recorded from notifications ----------

    @PluginMethod
    fun getPendingWaterEntries(call: PluginCall) {
        call.resolve(JSObject().put("entries", JSArray.from(WaterStore.pending(context).let { arr ->
            (0 until arr.length()).map { arr.getJSONObject(it) }.toTypedArray()
        })))
    }

    @PluginMethod
    fun ackWaterEntries(call: PluginCall) {
        val ids = call.getArray("clientIds")?.toList<String>()?.toSet() ?: emptySet()
        WaterStore.acknowledge(context, ids)
        call.resolve()
    }

    // ---------- navigation from notifications ----------

    @PluginMethod
    fun getLaunchRoute(call: PluginCall) {
        val route = pendingRoute
        pendingRoute = null
        call.resolve(JSObject().put("route", route))
    }

    // ---------- settings shortcuts & testing ----------

    @PluginMethod
    fun openSettings(call: PluginCall) {
        val pkgUri = Uri.parse("package:${context.packageName}")
        val intent = when (call.getString("target", "app")) {
            "notifications" -> Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
            "exactAlarm" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, pkgUri)
            } else null
            "battery" -> Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
            else -> null
        } ?: Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkgUri)
        try {
            activity.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            call.resolve()
        } catch (e: Exception) {
            activity.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkgUri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            call.resolve()
        }
    }

    /** Posts a reminder immediately so the user can verify notifications/actions on-device. */
    @PluginMethod
    fun sendTestNotification(call: PluginCall) {
        val posted = when (call.getString("type", "water")) {
            "quote" -> NotificationHelper.postDailyQuote(context)
            else -> {
                // Slot 999 never collides with a real slot (max 288 per day), so the test
                // reminder has its own dedupe key. Tapping "I Drank" on it logs real water.
                NotificationHelper.postWaterReminder(context, HealthPrefs.dateKey(), TEST_SLOT, HealthPrefs.water(context).amountMl)
            }
        }
        if (posted) call.resolve() else call.reject("Notification not posted (permission denied or no quote available)")
    }

    companion object {
        const val TEST_SLOT = 999
    }
}
