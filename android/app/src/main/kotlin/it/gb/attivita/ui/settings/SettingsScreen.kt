package it.gb.attivita.ui.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Alarm
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Card
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TimePicker
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import it.gb.attivita.AppContainer
import it.gb.attivita.auth.SignedInUser
import it.gb.attivita.core.Preferences
import it.gb.attivita.core.Profile
import it.gb.attivita.core.ReminderPlanner
import it.gb.attivita.reminders.Notifications
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import java.time.format.DateTimeFormatter
import java.util.Locale

class SettingsViewModel(private val container: AppContainer) : ViewModel() {
    val preferences: StateFlow<Preferences> =
        container.settings.preferences.stateIn(viewModelScope, SharingStarted.Eagerly, Preferences())

    /**
     * Saves locally (reminders keep working offline), reschedules the notification and
     * syncs to the backend, which uses the same times for the reminder emails.
     */
    fun update(preferences: Preferences, onResult: (String) -> Unit) {
        viewModelScope.launch {
            container.settings.save(preferences)
            val next = container.reminders.schedule(preferences)
            val nextText = next?.let {
                "Prossimo promemoria: " + it.format(DateTimeFormatter.ofPattern("EEE d MMM HH:mm", Locale.ITALIAN))
            } ?: "Nessun promemoria programmato"
            try {
                container.api.updatePreferences(preferences)
                onResult(nextText)
            } catch (e: Exception) {
                onResult("$nextText. Sincronizzazione email non riuscita: ${e.message}")
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SettingsScreen(
    container: AppContainer,
    user: SignedInUser,
    profile: Profile?,
    showMessage: (String) -> Unit,
    onSignOut: () -> Unit,
) {
    val vm = viewModel { SettingsViewModel(container) }
    val prefs by vm.preferences.collectAsStateWithLifecycle()
    val context = LocalContext.current
    var showPicker by remember { mutableStateOf(false) }
    val save: (Preferences) -> Unit = { vm.update(it, showMessage) }

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Card(Modifier.fillMaxWidth()) {
            Column(Modifier.padding(16.dp)) {
                Text(user.name ?: profile?.name ?: user.email, style = MaterialTheme.typography.titleMedium)
                Text(user.email, style = MaterialTheme.typography.bodyMedium)
                Text(
                    profile?.zohoEmployeeId?.let { "Dipendente Zoho People: $it" } ?: "Profilo Zoho People non collegato",
                    style = MaterialTheme.typography.bodySmall,
                )
            }
        }

        Text("Promemoria (notifiche push)", style = MaterialTheme.typography.titleMedium)
        Card(Modifier.fillMaxWidth()) {
            Column(Modifier.padding(vertical = 8.dp)) {
                val times = prefs.reminderTimes.sortedBy { ReminderPlanner.parseTime(it) }
                if (times.isEmpty()) {
                    Text("Nessun orario impostato", modifier = Modifier.padding(16.dp))
                }
                times.forEach { time ->
                    Row(Modifier.fillMaxWidth().padding(start = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Filled.Alarm, contentDescription = null)
                        Text(time, style = MaterialTheme.typography.titleLarge, modifier = Modifier.padding(start = 12.dp).weight(1f))
                        IconButton(onClick = { save(prefs.copy(reminderTimes = prefs.reminderTimes - time)) }) {
                            Icon(Icons.Filled.Delete, contentDescription = "Rimuovi $time")
                        }
                    }
                }
                TextButton(onClick = { showPicker = true }, modifier = Modifier.padding(start = 8.dp)) {
                    Icon(Icons.Filled.Add, contentDescription = null)
                    Text("Aggiungi orario")
                }
                HorizontalDivider()
                SwitchRow("Solo giorni feriali (lun-ven)", prefs.weekdaysOnly) { save(prefs.copy(weekdaysOnly = it)) }
            }
        }

        Text("Email aziendale", style = MaterialTheme.typography.titleMedium)
        Card(Modifier.fillMaxWidth()) {
            Column(Modifier.padding(vertical = 8.dp)) {
                SwitchRow(
                    "Promemoria via email se non hai inserito attività",
                    prefs.emailReminders,
                ) { save(prefs.copy(emailReminders = it)) }
                SwitchRow(
                    "Conferma via email di ogni attività inviata",
                    prefs.emailConfirmations,
                ) { save(prefs.copy(emailConfirmations = it)) }
            }
        }

        OutlinedButton(
            onClick = {
                if (Notifications.canNotify(context)) Notifications.showReminder(context)
                else showMessage("Abilita le notifiche per l'app nelle impostazioni di Android")
            },
            modifier = Modifier.fillMaxWidth(),
        ) { Text("Invia notifica di prova") }

        OutlinedButton(onClick = onSignOut, modifier = Modifier.fillMaxWidth()) { Text("Esci") }
    }

    if (showPicker) {
        val pickerState = rememberTimePickerState(initialHour = 17, initialMinute = 30, is24Hour = true)
        AlertDialog(
            onDismissRequest = { showPicker = false },
            title = { Text("Orario promemoria") },
            text = { TimePicker(state = pickerState) },
            confirmButton = {
                TextButton(onClick = {
                    val value = "%02d:%02d".format(pickerState.hour, pickerState.minute)
                    if (value !in prefs.reminderTimes) save(prefs.copy(reminderTimes = prefs.reminderTimes + value))
                    showPicker = false
                }) { Text("Aggiungi") }
            },
            dismissButton = { TextButton(onClick = { showPicker = false }) { Text("Annulla") } },
        )
    }
}

@Composable
private fun SwitchRow(label: String, checked: Boolean, onChange: (Boolean) -> Unit) {
    Row(
        Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(label, modifier = Modifier.weight(1f))
        Switch(checked = checked, onCheckedChange = onChange)
    }
}
