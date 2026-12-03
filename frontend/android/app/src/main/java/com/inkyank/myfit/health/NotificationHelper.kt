package com.inkyank.myfit.health

import android.annotation.SuppressLint
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.inkyank.myfit.MainActivity
import com.inkyank.myfit.R
import org.json.JSONObject

object NotificationHelper {
    const val CHANNEL_WATER = "myfit_water_reminders"
    const val CHANNEL_QUOTE = "myfit_daily_quote"
    const val CHANNEL_STEPS = "myfit_step_tracking"

    // Notification id ranges (unique per category):
    const val ID_STEP_SERVICE = 1001
    const val ID_QUOTE = 1100
    private const val ID_WATER_BASE = 2000 // + slot index (max 288 slots/day)

    const val EXTRA_ROUTE = "myfit_route"

    private val WATER_MESSAGES = listOf(
        "Time to drink water! Stay hydrated.",
        "Your body needs water. Take a quick sip.",
        "Hydration check! A glass of water keeps you going.",
        "Quick break: drink some water now."
    )

    fun waterNotificationId(slotIndex: Int) = ID_WATER_BASE + slotIndex

    fun ensureChannels(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = context.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(
            NotificationChannel(CHANNEL_WATER, "Water reminders", NotificationManager.IMPORTANCE_DEFAULT).apply {
                description = "Reminders to drink water during the day"
            }
        )
        nm.createNotificationChannel(
            NotificationChannel(CHANNEL_QUOTE, "Daily motivation", NotificationManager.IMPORTANCE_DEFAULT).apply {
                description = "One motivational quote each morning"
            }
        )
        nm.createNotificationChannel(
            NotificationChannel(CHANNEL_STEPS, "Step tracking", NotificationManager.IMPORTANCE_LOW).apply {
                description = "Shown while MyFit counts steps in the background (required by Android)"
                setShowBadge(false)
            }
        )
    }

    fun openAppIntent(context: Context, route: String, requestCode: Int): PendingIntent {
        val intent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra(EXTRA_ROUTE, route)
            // Distinct data so PendingIntents for different routes don't collapse into one.
            data = Uri.parse("myfit://open/$requestCode")
        }
        return PendingIntent.getActivity(
            context, requestCode, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }

    private fun canPost(context: Context) =
        HealthPrefs.hasNotificationPermission(context) &&
            NotificationManagerCompat.from(context).areNotificationsEnabled()

    @SuppressLint("MissingPermission")
    /** [slotMinute] = the reminder's time of day; -1 for test notifications (legacy key). */
    fun postWaterReminder(context: Context, dateKey: String, slotIndex: Int, amountMl: Int, slotMinute: Int = -1): Boolean {
        if (!canPost(context)) return false
        ensureChannels(context)
        val nm = NotificationManagerCompat.from(context)

        // Keep only the latest water reminder visible.
        val lastId = HealthPrefs.prefs(context).getInt("water_last_notification_id", -1)
        if (lastId != -1) nm.cancel(lastId)

        val notificationId = waterNotificationId(slotIndex)
        val drankIntent = Intent(context, ReminderReceiver::class.java).apply {
            action = ReminderReceiver.ACTION_DRANK
            data = Uri.parse("myfit://drank/$dateKey/$slotIndex/$slotMinute")
            putExtra("dateKey", dateKey)
            putExtra("slotIndex", slotIndex)
            putExtra("slotMinute", slotMinute)
            putExtra("amountMl", amountMl)
            putExtra("notificationId", notificationId)
        }
        val drankPending = PendingIntent.getBroadcast(
            context, notificationId, drankIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val message = WATER_MESSAGES[slotIndex % WATER_MESSAGES.size]
        val notification = NotificationCompat.Builder(context, CHANNEL_WATER)
            .setSmallIcon(R.drawable.ic_stat_water)
            .setContentTitle("💧 Water reminder")
            .setContentText(message)
            .setStyle(NotificationCompat.BigTextStyle().bigText("$message\nTap “I Drank” to log ${amountMl} ml."))
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setAutoCancel(true)
            .setContentIntent(openAppIntent(context, "/routine", notificationId))
            .addAction(R.drawable.ic_stat_water, "I Drank", drankPending)
            .build()

        nm.notify(notificationId, notification)
        HealthPrefs.prefs(context).edit().putInt("water_last_notification_id", notificationId).apply()
        return true
    }

    /** Quote for the given weekday from the quotes the web app pushed (MotivationCard). */
    fun quoteFor(context: Context, weekday: String): Pair<String, String?>? {
        val json = try {
            JSONObject(HealthPrefs.quote(context).quotesJson)
        } catch (_: Exception) {
            return null
        }
        val entry = json.opt(weekday) ?: return null
        return when (entry) {
            is JSONObject -> entry.optString("text").takeIf { it.isNotBlank() }
                ?.let { it to entry.optString("author").takeIf { a -> a.isNotBlank() } }
            is String -> entry.takeIf { it.isNotBlank() }?.let { it to null }
            else -> null
        }
    }

    @SuppressLint("MissingPermission")
    fun postDailyQuote(context: Context, weekday: String = HealthPrefs.weekdayName()): Boolean {
        if (!canPost(context)) return false
        val (text, author) = quoteFor(context, weekday) ?: return false
        ensureChannels(context)
        val body = if (author != null) "“$text” — $author" else "“$text”"
        val notification = NotificationCompat.Builder(context, CHANNEL_QUOTE)
            .setSmallIcon(R.drawable.ic_stat_quote)
            .setContentTitle("🔥 Daily Motivation")
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setAutoCancel(true)
            .setContentIntent(openAppIntent(context, "/dashboard?quote=$weekday", ID_QUOTE))
            .build()
        NotificationManagerCompat.from(context).notify(ID_QUOTE, notification)
        return true
    }

    fun stepServiceNotification(context: Context, steps: Int): android.app.Notification {
        ensureChannels(context)
        return NotificationCompat.Builder(context, CHANNEL_STEPS)
            .setSmallIcon(R.drawable.ic_stat_steps)
            .setContentTitle("MyFit is counting your steps")
            .setContentText("Today: ${"%,d".format(steps)} steps")
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .setContentIntent(openAppIntent(context, "/routine", ID_STEP_SERVICE))
            .build()
    }
}
