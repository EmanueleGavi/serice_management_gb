package it.gb.attivita.reminders

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import it.gb.attivita.GbApp
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

/** Alarms are lost on reboot / clock changes / app updates: reschedule them. */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val container = (context.applicationContext as GbApp).container
        val pending = goAsync()
        CoroutineScope(SupervisorJob() + Dispatchers.Default).launch {
            try {
                container.reminders.schedule(container.settings.current())
            } finally {
                pending.finish()
            }
        }
    }
}
