package it.gb.attivita

import android.content.Context
import it.gb.attivita.auth.AuthManager
import it.gb.attivita.core.VoiceActivityParser
import it.gb.attivita.data.ApiClient
import it.gb.attivita.data.SettingsStore
import it.gb.attivita.reminders.ReminderScheduler

/** Manual dependency injection. */
class AppContainer(context: Context) {
    val auth = AuthManager(context, scopes = listOf(BuildConfig.API_SCOPE))
    val api = ApiClient(BuildConfig.API_BASE_URL) { auth.accessToken() }
    val settings = SettingsStore(context)
    val reminders = ReminderScheduler(context)
    val parser = VoiceActivityParser()
}
