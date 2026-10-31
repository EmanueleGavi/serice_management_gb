package it.gb.attivita.reminders

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import it.gb.attivita.core.Preferences
import it.gb.attivita.core.ReminderPlanner
import java.time.ZoneId
import java.time.ZonedDateTime

/**
 * Schedules the next local reminder notification with AlarmManager.
 * Only one alarm is pending at any time: when it fires, the receiver schedules the following one.
 * A 10 minute window is used so no special "exact alarm" permission is required.
 */
class ReminderScheduler(private val context: Context) {
    private val alarmManager = context.getSystemService(AlarmManager::class.java)

    fun schedule(preferences: Preferences): ZonedDateTime? {
        cancel()
        val zone = runCatching { ZoneId.of(preferences.timeZone) }.getOrDefault(ZoneId.systemDefault())
        val next = ReminderPlanner.nextTrigger(ZonedDateTime.now(zone), preferences) ?: return null
        alarmManager.setWindow(
            AlarmManager.RTC_WAKEUP,
            next.toInstant().toEpochMilli(),
            WINDOW_MILLIS,
            pendingIntent(),
        )
        return next
    }

    fun cancel() = alarmManager.cancel(pendingIntent())

    private fun pendingIntent(): PendingIntent = PendingIntent.getBroadcast(
        context,
        REQUEST_CODE,
        Intent(context, ReminderReceiver::class.java).setAction(ACTION_REMINDER),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    companion object {
        const val ACTION_REMINDER = "it.gb.attivita.action.REMINDER"
        private const val REQUEST_CODE = 42
        private const val WINDOW_MILLIS = 10 * 60 * 1000L
    }
}
