package com.inkyank.myfit.health

import android.content.Context
import android.provider.Settings
import org.json.JSONObject

/**
 * Persists per-day step totals derived from the hardware step counter.
 *
 * TYPE_STEP_COUNTER reports a cumulative value since the last boot, so the
 * daily total is built from deltas between successive readings:
 *  - first reading ever      -> baseline only (we cannot know which day earlier steps belong to)
 *  - boot count changed, or
 *    value went backwards    -> counter was reset by a reboot; delta = value (steps since boot)
 *  - otherwise               -> delta = value - previous value
 * Deltas are added to the day the reading is taken on. A nightly 23:59 snapshot
 * alarm (see ReminderScheduler) keeps late-evening steps on the correct day
 * even when the foreground service is not running.
 */
object StepStore {
    private const val PREFS = "myfit_steps"
    private const val KEEP_DAYS = 90
    private const val MAX_SANE_DELTA = 100_000f

    private val listeners = java.util.concurrent.CopyOnWriteArraySet<(String, Int) -> Unit>()

    fun addListener(listener: (String, Int) -> Unit) = listeners.add(listener)
    fun removeListener(listener: (String, Int) -> Unit) = listeners.remove(listener)

    private fun prefs(context: Context) =
        context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    private fun bootCount(context: Context): Int =
        try {
            Settings.Global.getInt(context.contentResolver, Settings.Global.BOOT_COUNT)
        } catch (_: Exception) {
            -1
        }

    @Synchronized
    fun recordCounter(context: Context, counterValue: Float, now: Long = System.currentTimeMillis()) {
        val p = prefs(context)
        val boot = bootCount(context)
        val hasBaseline = p.contains("last_counter")
        val lastCounter = p.getFloat("last_counter", 0f)
        val lastBoot = p.getInt("last_boot", Int.MIN_VALUE)

        val delta = computeDelta(hasBaseline, lastCounter, lastBoot, boot, counterValue)

        p.edit()
            .putFloat("last_counter", counterValue)
            .putInt("last_boot", boot)
            .putLong("last_reading_at", now)
            .putString("source", "counter")
            .apply()

        if (delta > 0f) {
            addInternal(context, HealthPrefs.dateKey(now), delta.toInt())
        } else {
            notifyChange(context, HealthPrefs.dateKey(now))
        }
    }

    /**
     * Steps to add for a new cumulative counter reading. Pure; unit-tested.
     * Returns 0 for the first reading and for implausible jumps (> 100k steps).
     */
    fun computeDelta(hasBaseline: Boolean, lastCounter: Float, lastBoot: Int, boot: Int, value: Float): Float {
        val delta = when {
            !hasBaseline -> 0f
            boot != lastBoot && boot != -1 -> value
            value < lastCounter -> value
            else -> value - lastCounter
        }
        return if (delta in 0f..MAX_SANE_DELTA) delta else 0f
    }

    /** For TYPE_STEP_DETECTOR and accelerometer fallback: each call is n new steps. */
    @Synchronized
    fun addSteps(context: Context, steps: Int, source: String, now: Long = System.currentTimeMillis()) {
        if (steps <= 0) return
        prefs(context).edit().putString("source", source).putLong("last_reading_at", now).apply()
        addInternal(context, HealthPrefs.dateKey(now), steps)
    }

    private fun addInternal(context: Context, dateKey: String, steps: Int) {
        val days = readDays(context)
        days.put(dateKey, days.optInt(dateKey, 0) + steps)
        trim(days)
        prefs(context).edit().putString("days", days.toString()).apply()
        notifyChange(context, dateKey)
    }

    private fun notifyChange(context: Context, dateKey: String) {
        if (listeners.isEmpty()) return
        val steps = stepsFor(context, dateKey)
        listeners.forEach { it(dateKey, steps) }
    }

    fun readDays(context: Context): JSONObject =
        try {
            JSONObject(prefs(context).getString("days", "{}") ?: "{}")
        } catch (_: Exception) {
            JSONObject()
        }

    fun stepsFor(context: Context, dateKey: String): Int = readDays(context).optInt(dateKey, 0)

    fun source(context: Context): String? = prefs(context).getString("source", null)

    fun lastReadingAt(context: Context): Long = prefs(context).getLong("last_reading_at", 0L)

    private fun trim(days: JSONObject) {
        val keys = days.keys().asSequence().toList().sorted()
        if (keys.size > KEEP_DAYS) {
            keys.take(keys.size - KEEP_DAYS).forEach { days.remove(it) }
        }
    }
}
