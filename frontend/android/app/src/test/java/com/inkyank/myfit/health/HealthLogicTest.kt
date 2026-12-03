package com.inkyank.myfit.health

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.util.Calendar
import java.util.TimeZone

class HealthLogicTest {
    private fun at(y: Int, m: Int, d: Int, h: Int, min: Int, s: Int = 0): Long =
        Calendar.getInstance().apply { clear(); set(y, m - 1, d, h, min, s) }.timeInMillis

    private val defaultWater = HealthPrefs.WaterConfig(true, 8 * 60, 20 * 60, 30, 250)

    @Test fun waterSlots_default_is25IncludingBothEnds() {
        val slots = ReminderScheduler.waterSlots(8 * 60, 20 * 60, 30)
        assertEquals(25, slots.size)
        assertEquals(8 * 60, slots.first())
        assertEquals(20 * 60, slots.last())
    }

    @Test fun waterSlots_invalidRangesAreEmpty() {
        assertEquals(0, ReminderScheduler.waterSlots(20 * 60, 8 * 60, 30).size)
        assertEquals(0, ReminderScheduler.waterSlots(8 * 60, 20 * 60, 0).size)
        assertEquals(13, ReminderScheduler.waterSlots(8 * 60, 20 * 60, 60).size)
    }

    @Test fun nextWaterSlot_beforeStart_isEightAm() {
        val next = ReminderScheduler.nextWaterSlot(defaultWater, at(2026, 12, 2, 6, 0))!!
        assertEquals(at(2026, 12, 2, 8, 0), next.triggerAt)
        assertEquals(0, next.slotIndex)
        assertEquals("2026-12-02", next.dateKey)
    }

    @Test fun nextWaterSlot_exactlyOnSlot_movesToFollowingSlot() {
        val next = ReminderScheduler.nextWaterSlot(defaultWater, at(2026, 12, 2, 8, 0))!!
        assertEquals(at(2026, 12, 2, 8, 30), next.triggerAt)
        assertEquals(1, next.slotIndex)
    }

    @Test fun nextWaterSlot_lastSlotIsEightPm() {
        val next = ReminderScheduler.nextWaterSlot(defaultWater, at(2026, 12, 2, 19, 45))!!
        assertEquals(at(2026, 12, 2, 20, 0), next.triggerAt)
        assertEquals(24, next.slotIndex)
    }

    @Test fun nextWaterSlot_afterEnd_rollsToTomorrow() {
        val next = ReminderScheduler.nextWaterSlot(defaultWater, at(2026, 12, 2, 20, 0, 1))!!
        assertEquals(at(2026, 12, 3, 8, 0), next.triggerAt)
        assertEquals("2026-12-03", next.dateKey)
    }

    @Test fun nextWaterSlot_walkingAFullDayYields25Reminders() {
        var t = at(2026, 12, 2, 0, 0)
        val end = at(2026, 12, 3, 0, 0)
        var count = 0
        while (true) {
            val next = ReminderScheduler.nextWaterSlot(defaultWater, t)!!
            if (next.triggerAt >= end) break
            count++
            t = next.triggerAt + 1000
        }
        assertEquals(25, count)
    }

    @Test fun nextDailyTime_quoteAtSeven() {
        assertEquals(at(2026, 12, 2, 7, 0), ReminderScheduler.nextDailyTime(7 * 60, at(2026, 12, 2, 6, 59)))
        assertEquals(at(2026, 12, 3, 7, 0), ReminderScheduler.nextDailyTime(7 * 60, at(2026, 12, 2, 7, 0)))
    }

    @Test fun stepDelta_firstReadingIsBaselineOnly() {
        assertEquals(0f, StepStore.computeDelta(false, 0f, Int.MIN_VALUE, 5, 12000f))
    }

    @Test fun stepDelta_normalIncrease() {
        assertEquals(150f, StepStore.computeDelta(true, 1000f, 5, 5, 1150f))
    }

    @Test fun stepDelta_rebootDetectedByBootCount() {
        // After reboot the counter restarts from 0; the 40 steps since boot all count.
        assertEquals(40f, StepStore.computeDelta(true, 9000f, 5, 6, 40f))
        // Even if the new counter value happens to be larger than before.
        assertEquals(9500f, StepStore.computeDelta(true, 9000f, 5, 6, 9500f))
    }

    @Test fun stepDelta_counterResetWithoutBootCount() {
        assertEquals(30f, StepStore.computeDelta(true, 9000f, -1, -1, 30f))
    }

    @Test fun stepDelta_implausibleJumpIgnored() {
        assertEquals(0f, StepStore.computeDelta(true, 0f, 5, 5, 500_000f))
    }

    @Test fun dateKey_usesLocalDate() {
        val saved = TimeZone.getDefault()
        try {
            TimeZone.setDefault(TimeZone.getTimeZone("Asia/Kolkata"))
            assertEquals("2026-12-03", HealthPrefs.dateKey(at(2026, 12, 3, 0, 30)))
        } finally {
            TimeZone.setDefault(saved)
        }
    }

    @Test fun nullWhenDisabledRange() {
        assertNull(ReminderScheduler.nextWaterSlot(defaultWater.copy(startMinutes = 21 * 60), at(2026, 12, 2, 6, 0)))
    }
}
