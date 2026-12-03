package com.inkyank.myfit.health

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Handler
import android.os.Looper
import kotlin.math.sqrt

/**
 * Registers the best available step source and feeds StepStore:
 *   1. TYPE_STEP_COUNTER  (hardware, primary, low power)
 *   2. TYPE_STEP_DETECTOR (hardware, one event per step)
 *   3. TYPE_ACCELEROMETER (software peak detection, only if 1 and 2 are missing)
 */
class StepSensorSession(
    private val context: Context,
    private val batchLatencyUs: Int = 0,
    private val priority: StepSessionArbiter.Priority = StepSessionArbiter.Priority.FOREGROUND,
    private val arbiter: StepSessionArbiter = StepSessionArbiter.shared
) : SensorEventListener {
    private val sensorManager = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
    var activeSource: String? = null
        private set

    // Accelerometer fallback state
    private var smoothedMagnitude = SensorManager.GRAVITY_EARTH
    private var aboveThreshold = false
    private var lastStepAt = 0L

    fun start(): String? {
        if (activeSource != null) return activeSource

        // Only one session may count (see StepSessionArbiter); the background
        // service takes over from the in-app session.
        val claim = arbiter.claim(this, priority)
        if (!claim.granted) return null
        (claim.displaced as? StepSensorSession)?.unregister()

        val counter = sensorManager.getDefaultSensor(Sensor.TYPE_STEP_COUNTER)
        val detector = sensorManager.getDefaultSensor(Sensor.TYPE_STEP_DETECTOR)
        val accel = sensorManager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)

        activeSource = when {
            counter != null && sensorManager.registerListener(
                this, counter, SensorManager.SENSOR_DELAY_NORMAL, batchLatencyUs
            ) -> "counter"
            detector != null && sensorManager.registerListener(
                this, detector, SensorManager.SENSOR_DELAY_NORMAL, batchLatencyUs
            ) -> "detector"
            accel != null && sensorManager.registerListener(
                this, accel, SensorManager.SENSOR_DELAY_GAME
            ) -> "accelerometer"
            else -> null
        }
        if (activeSource == null) arbiter.release(this)
        return activeSource
    }

    fun stop() {
        unregister()
        arbiter.release(this)
    }

    /** Stops listening without touching ownership (used when another session takes over). */
    private fun unregister() {
        sensorManager.unregisterListener(this)
        activeSource = null
    }

    override fun onSensorChanged(event: SensorEvent) {
        // Ignore events still queued for a session that was taken over.
        if (!arbiter.isOwner(this)) return
        when (event.sensor.type) {
            Sensor.TYPE_STEP_COUNTER -> StepStore.recordCounter(context, event.values[0])
            Sensor.TYPE_STEP_DETECTOR -> StepStore.addSteps(context, 1, "detector")
            Sensor.TYPE_ACCELEROMETER -> onAccelerometer(event)
        }
    }

    private fun onAccelerometer(event: SensorEvent) {
        val (x, y, z) = Triple(event.values[0], event.values[1], event.values[2])
        val magnitude = sqrt(x * x + y * y + z * z)
        smoothedMagnitude = smoothedMagnitude * 0.8f + magnitude * 0.2f
        val now = System.currentTimeMillis()

        if (!aboveThreshold && smoothedMagnitude > SensorManager.GRAVITY_EARTH + STEP_THRESHOLD) {
            aboveThreshold = true
            // Debounce: human steps are at least ~280 ms apart.
            if (now - lastStepAt >= MIN_STEP_INTERVAL_MS) {
                lastStepAt = now
                StepStore.addSteps(context, 1, "accelerometer")
            }
        } else if (aboveThreshold && smoothedMagnitude < SensorManager.GRAVITY_EARTH + RESET_THRESHOLD) {
            aboveThreshold = false
        }
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit

    companion object {
        private const val STEP_THRESHOLD = 1.6f
        private const val RESET_THRESHOLD = 0.4f
        private const val MIN_STEP_INTERVAL_MS = 280L

        fun availability(context: Context): Map<String, Boolean> {
            val sm = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
            return mapOf(
                "stepCounter" to (sm.getDefaultSensor(Sensor.TYPE_STEP_COUNTER) != null),
                "stepDetector" to (sm.getDefaultSensor(Sensor.TYPE_STEP_DETECTOR) != null),
                "accelerometer" to (sm.getDefaultSensor(Sensor.TYPE_ACCELEROMETER) != null)
            )
        }

        /**
         * Reads the hardware step counter once (used by the 23:59 snapshot alarm and
         * after boot). Calls [done] after the first value or after a timeout.
         */
        fun readCounterOnce(context: Context, done: () -> Unit) {
            val sm = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
            val counter = sm.getDefaultSensor(Sensor.TYPE_STEP_COUNTER)
            if (counter == null || !HealthPrefs.hasActivityPermission(context)) {
                done()
                return
            }
            val handler = Handler(Looper.getMainLooper())
            var finished = false
            val listener = object : SensorEventListener {
                override fun onSensorChanged(event: SensorEvent) {
                    if (finished) return
                    finished = true
                    StepStore.recordCounter(context, event.values[0])
                    sm.unregisterListener(this)
                    done()
                }

                override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit
            }
            sm.registerListener(listener, counter, SensorManager.SENSOR_DELAY_NORMAL)
            handler.postDelayed({
                if (!finished) {
                    finished = true
                    sm.unregisterListener(listener)
                    done()
                }
            }, 8000)
        }
    }
}
