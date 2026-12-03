package com.inkyank.myfit.health

/**
 * Makes sure only ONE step sensor session counts steps at a time.
 *
 * The in-app (foreground) session and the background StepTrackerService each
 * register a sensor. The service starts asynchronously, so on resume both
 * could be registered at once. With the hardware step counter that is
 * harmless (it reports an absolute total), but with the step-detector or
 * accelerometer fallback every step was added twice.
 *
 * The background service has priority: it takes over from the foreground
 * session, and a foreground session is refused while the service counts.
 */
class StepSessionArbiter {
    enum class Priority { FOREGROUND, SERVICE }

    data class Claim(val granted: Boolean, val displaced: Any?)

    private var owner: Any? = null
    private var ownerPriority: Priority? = null

    @Synchronized
    fun claim(token: Any, priority: Priority): Claim {
        val current = owner
        val currentPriority = ownerPriority

        if (current === token) return Claim(granted = true, displaced = null)
        if (current != null && currentPriority != null && currentPriority >= priority) {
            return Claim(granted = false, displaced = null)
        }

        owner = token
        ownerPriority = priority
        return Claim(granted = true, displaced = current)
    }

    @Synchronized
    fun release(token: Any) {
        if (owner === token) {
            owner = null
            ownerPriority = null
        }
    }

    @Synchronized
    fun isOwner(token: Any): Boolean = owner === token

    companion object {
        /** The process-wide arbiter used by the app. */
        @JvmStatic
        val shared = StepSessionArbiter()
    }
}
