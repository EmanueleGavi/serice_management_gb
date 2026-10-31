package it.gb.attivita.reminders

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import it.gb.attivita.GbApp
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

/** Fires at the configured times: shows the push notification and schedules the next one. */
class ReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != ReminderScheduler.ACTION_REMINDER) return
        val container = (context.applicationContext as GbApp).container
        val pending = goAsync()
        CoroutineScope(SupervisorJob() + Dispatchers.Default).launch {
            try {
                Notifications.showReminder(context)
                container.reminders.schedule(container.settings.current())
            } finally {
                pending.finish()
            }
        }
    }
}
