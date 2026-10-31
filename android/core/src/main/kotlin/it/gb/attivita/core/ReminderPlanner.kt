package it.gb.attivita.core

import java.time.DayOfWeek
import java.time.LocalTime
import java.time.ZonedDateTime

/** Computes when the next "insert your activities" reminder must fire. */
object ReminderPlanner {

    fun parseTime(value: String): LocalTime? =
        Regex("""^(\d{1,2}):(\d{2})$""").matchEntire(value.trim())?.let {
            runCatching { LocalTime.of(it.groupValues[1].toInt(), it.groupValues[2].toInt()) }.getOrNull()
        }

    /** Next reminder strictly after [now], or null when no valid time is configured. */
    fun nextTrigger(now: ZonedDateTime, preferences: Preferences): ZonedDateTime? {
        val times = preferences.reminderTimes.mapNotNull(::parseTime).distinct().sorted()
        if (times.isEmpty()) return null
        for (dayOffset in 0L..7L) {
            val day = now.toLocalDate().plusDays(dayOffset)
            if (preferences.weekdaysOnly && day.dayOfWeek in setOf(DayOfWeek.SATURDAY, DayOfWeek.SUNDAY)) continue
            for (time in times) {
                val candidate = day.atTime(time).atZone(now.zone)
                if (candidate.isAfter(now)) return candidate
            }
        }
        return null
    }
}
