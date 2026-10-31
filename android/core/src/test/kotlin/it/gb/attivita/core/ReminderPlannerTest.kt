package it.gb.attivita.core

import java.time.ZoneId
import java.time.ZonedDateTime
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class ReminderPlannerTest {
    private val rome = ZoneId.of("Europe/Rome")
    private fun at(y: Int, m: Int, d: Int, h: Int, min: Int) = ZonedDateTime.of(y, m, d, h, min, 0, 0, rome)

    @Test
    fun `picks the next time on the same day`() {
        val prefs = Preferences(reminderTimes = listOf("17:30", "12:30"))
        // Thursday
        assertEquals(at(2026, 10, 29, 12, 30), ReminderPlanner.nextTrigger(at(2026, 10, 29, 9, 0), prefs))
        assertEquals(at(2026, 10, 29, 17, 30), ReminderPlanner.nextTrigger(at(2026, 10, 29, 12, 30), prefs))
    }

    @Test
    fun `skips the weekend when weekdays only`() {
        val prefs = Preferences(reminderTimes = listOf("12:30"), weekdaysOnly = true)
        // Friday evening -> Monday
        assertEquals(at(2026, 11, 2, 12, 30), ReminderPlanner.nextTrigger(at(2026, 10, 30, 18, 0), prefs))
        val all = prefs.copy(weekdaysOnly = false)
        assertEquals(at(2026, 10, 31, 12, 30), ReminderPlanner.nextTrigger(at(2026, 10, 30, 18, 0), all))
    }

    @Test
    fun `no valid times means no reminder`() {
        assertNull(ReminderPlanner.nextTrigger(at(2026, 10, 29, 9, 0), Preferences(reminderTimes = listOf("25:00"))))
        assertNull(ReminderPlanner.nextTrigger(at(2026, 10, 29, 9, 0), Preferences(reminderTimes = emptyList())))
    }
}
