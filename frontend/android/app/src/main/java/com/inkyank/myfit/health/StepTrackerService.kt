package com.inkyank.myfit.health

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.util.Log
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat

/**
 * Foreground service that keeps the step sensor registered while MyFit is in
 * the background. Android requires a visible ongoing notification for this;
 * it is only running when the user enabled background step tracking.
 * Android stops it (and it cannot restart) if the user force-stops the app.
 */
class StepTrackerService : Service() {
    private var session: StepSensorSession? = null
    private val handler = Handler(Looper.getMainLooper())
    private var lastNotifiedSteps = -1
    private var notifyScheduled = false
    private val stepListener: (String, Int) -> Unit = { _, _ -> scheduleNotificationUpdate() }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (!HealthPrefs.stepsEnabled(this) || !HealthPrefs.stepsBackground(this) ||
            !HealthPrefs.hasActivityPermission(this)
        ) {
            stopSelf()
            return START_NOT_STICKY
        }

        val today = StepStore.stepsFor(this, HealthPrefs.dateKey())
        try {
            ServiceCompat.startForeground(
                this,
                NotificationHelper.ID_STEP_SERVICE,
                NotificationHelper.stepServiceNotification(this, today),
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) ServiceInfo.FOREGROUND_SERVICE_TYPE_HEALTH else 0
            )
        } catch (e: Exception) {
            // e.g. ForegroundServiceStartNotAllowedException when started from the background.
            Log.w(TAG, "Could not start step foreground service: ${e.message}")
            stopSelf()
            return START_NOT_STICKY
        }

        isRunning = true
        if (session == null) {
            // Batch counter events for up to 30 s to save battery.
            session = StepSensorSession(
                this,
                batchLatencyUs = 30_000_000,
                priority = StepSessionArbiter.Priority.SERVICE
            ).also { it.start() }
            StepStore.addListener(stepListener)
        }
        return START_STICKY
    }

    private fun scheduleNotificationUpdate() {
        if (notifyScheduled) return
        notifyScheduled = true
        handler.postDelayed({
            notifyScheduled = false
            val steps = StepStore.stepsFor(this, HealthPrefs.dateKey())
            if (steps != lastNotifiedSteps && HealthPrefs.hasNotificationPermission(this)) {
                lastNotifiedSteps = steps
                try {
                    NotificationManagerCompat.from(this)
                        .notify(NotificationHelper.ID_STEP_SERVICE, NotificationHelper.stepServiceNotification(this, steps))
                } catch (_: SecurityException) {
                }
            }
        }, 5_000)
    }

    override fun onDestroy() {
        session?.stop()
        session = null
        isRunning = false
        StepStore.removeListener(stepListener)
        handler.removeCallbacksAndMessages(null)
        super.onDestroy()
    }

    companion object {
        private const val TAG = "MyFitSteps"

        @Volatile
        var isRunning = false
            private set

        fun startIfEnabled(context: Context) {
            if (!HealthPrefs.stepsEnabled(context) || !HealthPrefs.stepsBackground(context) ||
                !HealthPrefs.hasActivityPermission(context)
            ) return
            try {
                ContextCompat.startForegroundService(context, Intent(context, StepTrackerService::class.java))
            } catch (e: Exception) {
                Log.w(TAG, "startForegroundService refused: ${e.message}")
            }
        }

        fun stop(context: Context) {
            context.stopService(Intent(context, StepTrackerService::class.java))
        }
    }
}
