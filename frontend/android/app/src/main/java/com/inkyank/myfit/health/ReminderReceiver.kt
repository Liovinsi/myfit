package com.inkyank.myfit.health

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import androidx.core.app.NotificationManagerCompat

/**
 * Handles reminder alarms, the "I Drank" notification action, and system
 * events (boot, app update, clock / time-zone change) that require alarms to
 * be rescheduled. Not exported: only the system and this app can reach it.
 */
class ReminderReceiver : BroadcastReceiver() {
    companion object {
        const val ACTION_WATER = "com.inkyank.myfit.action.WATER_REMINDER"
        const val ACTION_QUOTE = "com.inkyank.myfit.action.DAILY_QUOTE"
        const val ACTION_STEP_SNAPSHOT = "com.inkyank.myfit.action.STEP_SNAPSHOT"
        const val ACTION_DRANK = "com.inkyank.myfit.action.I_DRANK"
        private const val TAG = "MyFitReminders"
    }

    override fun onReceive(context: Context, intent: Intent) {
        val app = context.applicationContext
        when (intent.action) {
            ACTION_WATER -> onWaterAlarm(app, intent)
            ACTION_QUOTE -> onQuoteAlarm(app)
            ACTION_DRANK -> onDrank(app, intent)
            ACTION_STEP_SNAPSHOT -> {
                val result = goAsync()
                StepSensorSession.readCounterOnce(app) {
                    ReminderScheduler.scheduleStepSnapshot(app, System.currentTimeMillis() + 60_000)
                    result.finish()
                }
            }
            Intent.ACTION_BOOT_COMPLETED,
            Intent.ACTION_MY_PACKAGE_REPLACED,
            Intent.ACTION_TIME_CHANGED,
            Intent.ACTION_TIMEZONE_CHANGED -> {
                Log.i(TAG, "Rescheduling after ${intent.action}")
                ReminderScheduler.scheduleAll(app)
                if (intent.action == Intent.ACTION_BOOT_COMPLETED || intent.action == Intent.ACTION_MY_PACKAGE_REPLACED) {
                    StepTrackerService.startIfEnabled(app)
                }
            }
        }
    }

    private fun onWaterAlarm(context: Context, intent: Intent) {
        val cfg = HealthPrefs.water(context)
        val triggerAt = intent.getLongExtra("triggerAt", System.currentTimeMillis())
        val dateKey = intent.getStringExtra("dateKey") ?: HealthPrefs.dateKey()
        val slotIndex = intent.getIntExtra("slotIndex", -1)
        // Time of day identifies the reminder; slot indexes change with the schedule.
        val slotMinute = intent.getIntExtra("slotMinute", WaterReminderKeys.minuteOfDay(triggerAt))
        val now = System.currentTimeMillis()

        if (cfg.enabled && slotIndex >= 0) {
            val postedKey = WaterReminderKeys.postedKey(dateKey, slotMinute)
            val prefs = HealthPrefs.prefs(context)
            // Skip stale alarms (device was off / dozing past the next slot) and
            // never post the same slot twice.
            val isStale = now - triggerAt > cfg.intervalMinutes * 60_000L
            if (!isStale && prefs.getString("water_last_posted", null) != postedKey) {
                if (NotificationHelper.postWaterReminder(context, dateKey, slotIndex, cfg.amountMl, slotMinute)) {
                    prefs.edit().putString("water_last_posted", postedKey).apply()
                }
            }
        }
        ReminderScheduler.scheduleWater(context, maxOf(now, triggerAt) + 1000)
    }

    private fun onQuoteAlarm(context: Context) {
        val prefs = HealthPrefs.prefs(context)
        val today = HealthPrefs.dateKey()
        if (HealthPrefs.quote(context).enabled && prefs.getString("quote_last_posted", null) != today) {
            if (NotificationHelper.postDailyQuote(context)) {
                prefs.edit().putString("quote_last_posted", today).apply()
            }
        }
        ReminderScheduler.scheduleQuote(context, System.currentTimeMillis() + 60_000)
    }

    private fun onDrank(context: Context, intent: Intent) {
        val dateKey = intent.getStringExtra("dateKey") ?: return
        val slotIndex = intent.getIntExtra("slotIndex", -1)
        val slotMinute = intent.getIntExtra("slotMinute", -1)
        val amountMl = intent.getIntExtra("amountMl", HealthPrefs.DEFAULT_WATER_AMOUNT)
        val notificationId = intent.getIntExtra("notificationId", -1)
        if (slotIndex < 0) return

        // Keyed by the reminder's time of day so it stays correct after the
        // schedule changes; notifications from an older version keep their key.
        val clientId = if (slotMinute >= 0) {
            WaterReminderKeys.clientId(dateKey, slotMinute)
        } else {
            WaterReminderKeys.legacyClientId(dateKey, slotIndex)
        }
        val recorded = WaterStore.recordFromNotification(context, dateKey, clientId, amountMl)
        Log.i(TAG, "I Drank for $clientId: ${if (recorded) "recorded" else "duplicate ignored"}")
        if (notificationId != -1) NotificationManagerCompat.from(context).cancel(notificationId)
    }
}
