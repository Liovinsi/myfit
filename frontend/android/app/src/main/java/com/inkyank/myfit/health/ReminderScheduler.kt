package com.inkyank.myfit.health

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import java.util.Calendar

/**
 * Schedules one AlarmManager alarm per category (water, quote, step snapshot).
 * Each alarm, when it fires, posts its notification and schedules the next
 * occurrence. Using one PendingIntent per category (fixed request code) means
 * rescheduling always replaces the previous alarm — never duplicates it.
 */
object ReminderScheduler {
    private const val RC_WATER = 501
    private const val RC_QUOTE = 502
    private const val RC_STEP_SNAPSHOT = 503
    private const val SNAPSHOT_MINUTES = 23 * 60 + 59

    /** Minutes-of-day for every water reminder, start and end inclusive. Pure, unit-tested. */
    fun waterSlots(startMinutes: Int, endMinutes: Int, intervalMinutes: Int): List<Int> {
        if (intervalMinutes < 5 || startMinutes < 0 || endMinutes > 24 * 60 - 1 || endMinutes < startMinutes) {
            return emptyList()
        }
        return (startMinutes..endMinutes step intervalMinutes).toList()
    }

    /** [minuteOfDay] identifies the reminder across schedule changes (see WaterReminderKeys). */
    data class NextSlot(val triggerAt: Long, val dateKey: String, val slotIndex: Int, val minuteOfDay: Int)

    /** Next slot strictly after [afterMillis]. Pure apart from the default time zone; unit-tested. */
    fun nextWaterSlot(cfg: HealthPrefs.WaterConfig, afterMillis: Long): NextSlot? {
        val slots = waterSlots(cfg.startMinutes, cfg.endMinutes, cfg.intervalMinutes)
        if (slots.isEmpty()) return null
        for (dayOffset in 0..1) {
            val day = Calendar.getInstance().apply {
                timeInMillis = afterMillis
                add(Calendar.DAY_OF_YEAR, dayOffset)
                set(Calendar.HOUR_OF_DAY, 0); set(Calendar.MINUTE, 0)
                set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
            }
            slots.forEachIndexed { index, minutes ->
                val t = (day.clone() as Calendar).apply {
                    set(Calendar.HOUR_OF_DAY, minutes / 60); set(Calendar.MINUTE, minutes % 60)
                }.timeInMillis
                if (t > afterMillis) return NextSlot(t, HealthPrefs.dateKey(t), index, minutes)
            }
        }
        return null
    }

    fun nextDailyTime(minutesOfDay: Int, afterMillis: Long): Long {
        val cal = Calendar.getInstance().apply {
            timeInMillis = afterMillis
            set(Calendar.HOUR_OF_DAY, minutesOfDay / 60); set(Calendar.MINUTE, minutesOfDay % 60)
            set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
        }
        if (cal.timeInMillis <= afterMillis) cal.add(Calendar.DAY_OF_YEAR, 1)
        return cal.timeInMillis
    }

    fun canScheduleExact(context: Context): Boolean {
        val am = context.getSystemService(AlarmManager::class.java)
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms()
    }

    private fun pending(context: Context, action: String, requestCode: Int, extras: Intent.() -> Unit = {}) =
        PendingIntent.getBroadcast(
            context, requestCode,
            Intent(context, ReminderReceiver::class.java).apply { this.action = action; extras() },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

    private fun setAlarm(context: Context, triggerAt: Long, pi: PendingIntent) {
        val am = context.getSystemService(AlarmManager::class.java)
        if (canScheduleExact(context)) {
            am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi)
        } else {
            // Without the exact-alarm grant Android may delay delivery by a few minutes.
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi)
        }
    }

    fun scheduleAll(context: Context) {
        scheduleWater(context)
        scheduleQuote(context)
        scheduleStepSnapshot(context)
    }

    /** @return next trigger time, or null when disabled. */
    fun scheduleWater(context: Context, afterMillis: Long = System.currentTimeMillis()): Long? {
        val cfg = HealthPrefs.water(context)
        val am = context.getSystemService(AlarmManager::class.java)
        val next = if (cfg.enabled) nextWaterSlot(cfg, afterMillis) else null
        if (next == null) {
            am.cancel(pending(context, ReminderReceiver.ACTION_WATER, RC_WATER))
            HealthPrefs.prefs(context).edit().remove("water_next_at").apply()
            return null
        }
        val pi = pending(context, ReminderReceiver.ACTION_WATER, RC_WATER) {
            putExtra("triggerAt", next.triggerAt)
            putExtra("dateKey", next.dateKey)
            putExtra("slotIndex", next.slotIndex)
            putExtra("slotMinute", next.minuteOfDay)
        }
        setAlarm(context, next.triggerAt, pi)
        HealthPrefs.prefs(context).edit().putLong("water_next_at", next.triggerAt).apply()
        return next.triggerAt
    }

    fun scheduleQuote(context: Context, afterMillis: Long = System.currentTimeMillis()): Long? {
        val cfg = HealthPrefs.quote(context)
        val am = context.getSystemService(AlarmManager::class.java)
        if (!cfg.enabled) {
            am.cancel(pending(context, ReminderReceiver.ACTION_QUOTE, RC_QUOTE))
            HealthPrefs.prefs(context).edit().remove("quote_next_at").apply()
            return null
        }
        val triggerAt = nextDailyTime(cfg.minutes, afterMillis)
        setAlarm(context, triggerAt, pending(context, ReminderReceiver.ACTION_QUOTE, RC_QUOTE) {
            putExtra("triggerAt", triggerAt)
        })
        HealthPrefs.prefs(context).edit().putLong("quote_next_at", triggerAt).apply()
        return triggerAt
    }

    fun scheduleStepSnapshot(context: Context, afterMillis: Long = System.currentTimeMillis()) {
        val am = context.getSystemService(AlarmManager::class.java)
        val pi = pending(context, ReminderReceiver.ACTION_STEP_SNAPSHOT, RC_STEP_SNAPSHOT)
        if (!HealthPrefs.stepsEnabled(context)) {
            am.cancel(pi)
            return
        }
        // Inexact is fine here: it only needs to land before midnight.
        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, nextDailyTime(SNAPSHOT_MINUTES, afterMillis), pi)
    }
}
