package com.inkyank.myfit.health

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Test
import java.util.Calendar

/**
 * Issue 6: after changing the reminder interval/start time, "I Drank" was
 * silently ignored because its dedupe key used the slot INDEX, which is
 * recomputed for the new schedule (slot 2 = 09:00 every 30 min, but 10:00
 * every 60 min). Keys must follow the reminder's actual time of day.
 */
class WaterReminderKeysTest {
    private fun at(y: Int, m: Int, d: Int, h: Int, min: Int): Long =
        Calendar.getInstance().apply { clear(); set(y, m - 1, d, h, min, 0) }.timeInMillis

    private val every30 = HealthPrefs.WaterConfig(true, 8 * 60, 20 * 60, 30, 250)
    private val every60 = HealthPrefs.WaterConfig(true, 8 * 60, 20 * 60, 60, 250)

    @Test fun scheduleChange_sameSlotIndexDifferentTime_getsDifferentKeys() {
        // 09:00 reminder on the 30-minute schedule (slot index 2)...
        val first = ReminderScheduler.nextWaterSlot(every30, at(2026, 12, 3, 8, 55))!!
        // ...then the user switches to every 60 minutes; 10:00 is also slot index 2.
        val second = ReminderScheduler.nextWaterSlot(every60, at(2026, 12, 3, 9, 55))!!

        assertEquals(2, first.slotIndex)
        assertEquals(2, second.slotIndex) // the old key collided here
        assertEquals(9 * 60, first.minuteOfDay)
        assertEquals(10 * 60, second.minuteOfDay)

        assertNotEquals(
            WaterReminderKeys.clientId(first.dateKey, first.minuteOfDay),
            WaterReminderKeys.clientId(second.dateKey, second.minuteOfDay)
        )
        assertNotEquals(
            WaterReminderKeys.postedKey(first.dateKey, first.minuteOfDay),
            WaterReminderKeys.postedKey(second.dateKey, second.minuteOfDay)
        )
    }

    @Test fun sameReminderTime_isStillDeduplicated_evenIfTheScheduleChanged() {
        // 10:00 exists on both schedules: pressing "I Drank" for it twice is one drink.
        val onOld = ReminderScheduler.nextWaterSlot(every30, at(2026, 12, 3, 9, 45))!!
        val onNew = ReminderScheduler.nextWaterSlot(every60, at(2026, 12, 3, 9, 45))!!

        assertNotEquals(onOld.slotIndex, onNew.slotIndex)
        assertEquals(
            WaterReminderKeys.clientId(onOld.dateKey, onOld.minuteOfDay),
            WaterReminderKeys.clientId(onNew.dateKey, onNew.minuteOfDay)
        )
    }

    @Test fun differentDays_neverShareAKey() {
        assertNotEquals(WaterReminderKeys.clientId("2026-12-03", 600), WaterReminderKeys.clientId("2026-12-04", 600))
    }

    @Test fun keyFormat_isStableAndAcceptedByTheBackend() {
        assertEquals("notif-2026-12-03-t0905", WaterReminderKeys.clientId("2026-12-03", 9 * 60 + 5))
        assertEquals("2026-12-03@0905", WaterReminderKeys.postedKey("2026-12-03", 9 * 60 + 5))
        // Backend limit: clientId at most 120 characters.
        assert(WaterReminderKeys.clientId("2026-12-03", 23 * 60 + 59).length <= 120)
    }

    @Test fun legacyNotificationsWithoutATime_keepTheirOldKey() {
        assertEquals("notif-2026-12-03-2", WaterReminderKeys.legacyClientId("2026-12-03", 2))
    }

    @Test fun minuteOfDay_fromAlarmTime() {
        assertEquals(20 * 60, WaterReminderKeys.minuteOfDay(at(2026, 12, 3, 20, 0)))
        assertEquals(0, WaterReminderKeys.minuteOfDay(at(2026, 12, 3, 0, 0)))
    }
}
