package com.inkyank.myfit.health

import android.Manifest
import android.content.Context
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.content.ContextCompat
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

/**
 * Native-side copy of the reminder / tracking settings. The React app owns the
 * settings UI and pushes them here via the plugin; native keeps its own copy
 * because alarms must be rescheduled after reboot without the WebView running.
 */
object HealthPrefs {
    private const val PREFS = "myfit_health_settings"

    const val DEFAULT_WATER_START = 8 * 60
    const val DEFAULT_WATER_END = 20 * 60
    const val DEFAULT_WATER_INTERVAL = 30
    const val DEFAULT_WATER_AMOUNT = 250
    const val DEFAULT_QUOTE_MINUTES = 7 * 60

    fun prefs(context: Context): SharedPreferences =
        context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    data class WaterConfig(
        val enabled: Boolean,
        val startMinutes: Int,
        val endMinutes: Int,
        val intervalMinutes: Int,
        val amountMl: Int
    )

    data class QuoteConfig(val enabled: Boolean, val minutes: Int, val quotesJson: String)

    fun water(context: Context): WaterConfig {
        val p = prefs(context)
        return WaterConfig(
            enabled = p.getBoolean("water_enabled", false),
            startMinutes = p.getInt("water_start", DEFAULT_WATER_START),
            endMinutes = p.getInt("water_end", DEFAULT_WATER_END),
            intervalMinutes = p.getInt("water_interval", DEFAULT_WATER_INTERVAL),
            amountMl = p.getInt("water_amount", DEFAULT_WATER_AMOUNT)
        )
    }

    fun quote(context: Context): QuoteConfig {
        val p = prefs(context)
        return QuoteConfig(
            enabled = p.getBoolean("quote_enabled", false),
            minutes = p.getInt("quote_minutes", DEFAULT_QUOTE_MINUTES),
            quotesJson = p.getString("quotes_json", "{}") ?: "{}"
        )
    }

    fun stepsEnabled(context: Context) = prefs(context).getBoolean("steps_enabled", false)
    fun stepsBackground(context: Context) = prefs(context).getBoolean("steps_background", true)

    fun hasActivityPermission(context: Context): Boolean =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.Q ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.ACTIVITY_RECOGNITION) ==
            PackageManager.PERMISSION_GRANTED

    fun hasNotificationPermission(context: Context): Boolean =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) ==
            PackageManager.PERMISSION_GRANTED

    /** Local-time day key, identical to getTodayKey() in frontend/src/lib/api.js. */
    fun dateKey(timeMillis: Long = System.currentTimeMillis()): String =
        SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date(timeMillis))

    fun weekdayName(timeMillis: Long = System.currentTimeMillis()): String {
        val cal = Calendar.getInstance().apply { timeInMillis = timeMillis }
        return when (cal.get(Calendar.DAY_OF_WEEK)) {
            Calendar.MONDAY -> "Monday"
            Calendar.TUESDAY -> "Tuesday"
            Calendar.WEDNESDAY -> "Wednesday"
            Calendar.THURSDAY -> "Thursday"
            Calendar.FRIDAY -> "Friday"
            Calendar.SATURDAY -> "Saturday"
            else -> "Sunday"
        }
    }
}
