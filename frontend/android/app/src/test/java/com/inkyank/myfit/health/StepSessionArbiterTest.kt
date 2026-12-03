package com.inkyank.myfit.health

import com.inkyank.myfit.health.StepSessionArbiter.Priority.FOREGROUND
import com.inkyank.myfit.health.StepSessionArbiter.Priority.SERVICE
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Issue 5: on a phone without a hardware step counter, the in-app session and
 * the background service both counted every step. Only one may count.
 */
class StepSessionArbiterTest {
    private val foreground = Any()
    private val service = Any()

    /** Simulates sessions that each add +1 per detected step if they own counting. */
    private fun stepsCounted(arbiter: StepSessionArbiter, sessions: List<Any>, steps: Int): Int =
        (1..steps).sumOf { sessions.count { arbiter.isOwner(it) } }

    @Test fun resumeRace_serviceStartsAfterForegroundSession_onlyOneCounts() {
        val arbiter = StepSessionArbiter()
        // onResume: service start is async, so the foreground session starts first...
        assertTrue(arbiter.claim(foreground, FOREGROUND).granted)
        // ...then the service's onStartCommand registers its own session.
        val claim = arbiter.claim(service, SERVICE)

        assertTrue(claim.granted)
        assertSame(foreground, claim.displaced) // caller stops the displaced session
        assertEquals(100, stepsCounted(arbiter, listOf(foreground, service), 100))
    }

    @Test fun foregroundSessionIsRefusedWhileServiceCounts() {
        val arbiter = StepSessionArbiter()
        arbiter.claim(service, SERVICE)

        val claim = arbiter.claim(foreground, FOREGROUND)

        assertFalse(claim.granted)
        assertTrue(arbiter.isOwner(service))
        assertEquals(100, stepsCounted(arbiter, listOf(foreground, service), 100))
    }

    @Test fun afterServiceStops_foregroundSessionCanCountAgain() {
        val arbiter = StepSessionArbiter()
        arbiter.claim(service, SERVICE)
        arbiter.release(service)

        assertTrue(arbiter.claim(foreground, FOREGROUND).granted)
        assertTrue(arbiter.isOwner(foreground))
    }

    @Test fun releaseByANonOwnerChangesNothing() {
        val arbiter = StepSessionArbiter()
        arbiter.claim(service, SERVICE)
        arbiter.release(foreground)
        assertTrue(arbiter.isOwner(service))
    }

    @Test fun reclaimBySameSessionIsIdempotent() {
        val arbiter = StepSessionArbiter()
        arbiter.claim(foreground, FOREGROUND)
        val again = arbiter.claim(foreground, FOREGROUND)
        assertTrue(again.granted)
        assertNull(again.displaced)
    }

    @Test fun twoForegroundSessions_secondIsRefused() {
        val arbiter = StepSessionArbiter()
        val other = Any()
        arbiter.claim(foreground, FOREGROUND)
        assertFalse(arbiter.claim(other, FOREGROUND).granted)
    }
}
