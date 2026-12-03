package com.inkyank.myfit.health

import java.util.Calendar

/**
 * Dedupe keys for water reminders. They are based on the reminder's time of
 * day, NOT its slot index: slot indexes are recomputed whenever the interval
 * or start time changes (slot 2 is 09:00 every 30 min but 10:00 every 60 min),
 * which made "I Drank" for a new reminder look like a duplicate of an old one.
 * Pure: unit-tested.
 */
object WaterReminderKeys {
    private fun hhmm(minuteOfDay: Int) = "%02d%02d".format(minuteOfDay / 60, minuteOfDay % 60)

    /** clientId of the water entry an "I Drank" tap creates (unique per day + reminder time). */
    fun clientId(dateKey: String, minuteOfDay: Int) = "notif-$dateKey-t${hhmm(minuteOfDay)}"

    /** Remembers which reminder was already posted, so it is never posted twice. */
    fun postedKey(dateKey: String, minuteOfDay: Int) = "$dateKey@${hhmm(minuteOfDay)}"

    /** Key used before this fix; only for notifications posted by an older app version. */
    fun legacyClientId(dateKey: String, slotIndex: Int) = "notif-$dateKey-$slotIndex"

    fun minuteOfDay(millis: Long): Int {
        val cal = Calendar.getInstance().apply { timeInMillis = millis }
        return cal.get(Calendar.HOUR_OF_DAY) * 60 + cal.get(Calendar.MINUTE)
    }
}
