package it.gb.attivita.data

import android.content.Context
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import it.gb.attivita.core.Preferences
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map

private val Context.dataStore by preferencesDataStore(name = "settings")

/**
 * Local copy of the user preferences (DataStore), so reminder notifications
 * keep working offline and after a reboot, before any login.
 */
class SettingsStore(private val context: Context) {
    private object Keys {
        val reminderTimes = stringPreferencesKey("reminder_times")
        val weekdaysOnly = booleanPreferencesKey("weekdays_only")
        val emailReminders = booleanPreferencesKey("email_reminders")
        val emailConfirmations = booleanPreferencesKey("email_confirmations")
        val timeZone = stringPreferencesKey("time_zone")
    }

    val preferences: Flow<Preferences> = context.dataStore.data.map { p ->
        val defaults = Preferences()
        Preferences(
            reminderTimes = p[Keys.reminderTimes]
                ?.split(",")?.map { it.trim() }?.filter { it.isNotEmpty() }
                ?: defaults.reminderTimes,
            weekdaysOnly = p[Keys.weekdaysOnly] ?: defaults.weekdaysOnly,
            emailReminders = p[Keys.emailReminders] ?: defaults.emailReminders,
            emailConfirmations = p[Keys.emailConfirmations] ?: defaults.emailConfirmations,
            timeZone = p[Keys.timeZone] ?: defaults.timeZone,
        )
    }

    suspend fun current(): Preferences = preferences.first()

    suspend fun save(preferences: Preferences) {
        context.dataStore.edit { p ->
            p[Keys.reminderTimes] = preferences.reminderTimes.joinToString(",")
            p[Keys.weekdaysOnly] = preferences.weekdaysOnly
            p[Keys.emailReminders] = preferences.emailReminders
            p[Keys.emailConfirmations] = preferences.emailConfirmations
            p[Keys.timeZone] = preferences.timeZone
        }
    }
}
