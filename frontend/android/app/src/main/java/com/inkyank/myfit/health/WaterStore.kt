package com.inkyank.myfit.health

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/**
 * Water entries recorded natively (notification "I Drank" action) while the
 * web app may not be running. The web app imports them via the plugin and
 * then acknowledges them. Each entry's clientId is derived from the reminder's
 * date and time of day (WaterReminderKeys), so pressing the action twice, or
 * the receiver running twice, can only ever produce one entry, while a
 * reminder at a different time (e.g. after a schedule change) is never
 * mistaken for a duplicate.
 */
object WaterStore {
    private const val PREFS = "myfit_water_native"
    private const val MAX_REMEMBERED_IDS = 400

    @Volatile
    var listener: ((JSONObject) -> Unit)? = null

    private fun prefs(context: Context) =
        context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    /** @return true if a new entry was recorded, false if it was a duplicate. */
    @Synchronized
    fun recordFromNotification(context: Context, dateKey: String, clientId: String, amountMl: Int): Boolean {
        val p = prefs(context)
        val seen = JSONArray(p.getString("seen_ids", "[]"))
        for (i in 0 until seen.length()) {
            if (seen.optString(i) == clientId) return false
        }

        val entry = JSONObject()
            .put("clientId", clientId)
            .put("dateKey", dateKey)
            .put("amountMl", amountMl)
            .put("loggedAt", System.currentTimeMillis())
            .put("source", "notification")

        val pending = JSONArray(p.getString("pending", "[]")).put(entry)
        seen.put(clientId)
        val trimmedSeen = JSONArray()
        val start = maxOf(0, seen.length() - MAX_REMEMBERED_IDS)
        for (i in start until seen.length()) trimmedSeen.put(seen.optString(i))

        p.edit().putString("pending", pending.toString()).putString("seen_ids", trimmedSeen.toString()).apply()
        listener?.invoke(entry)
        return true
    }

    @Synchronized
    fun pending(context: Context): JSONArray = JSONArray(prefs(context).getString("pending", "[]"))

    @Synchronized
    fun acknowledge(context: Context, clientIds: Set<String>) {
        val current = pending(context)
        val remaining = JSONArray()
        for (i in 0 until current.length()) {
            val entry = current.optJSONObject(i) ?: continue
            if (entry.optString("clientId") !in clientIds) remaining.put(entry)
        }
        prefs(context).edit().putString("pending", remaining.toString()).apply()
    }
}
