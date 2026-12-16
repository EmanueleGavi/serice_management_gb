package it.gb.attivita.ui.trips

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import it.gb.attivita.AppContainer
import it.gb.attivita.core.Trip
import it.gb.attivita.core.TripResponse
import it.gb.attivita.ui.history.Empty
import it.gb.attivita.ui.history.StatusPill
import it.gb.attivita.ui.history.formatDate
import it.gb.attivita.ui.theme.StatusColors
import it.gb.attivita.ui.theme.statusLabel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class TripsUiState(
    val loading: Boolean = true,
    val trips: List<Trip> = emptyList(),
    val answering: Long? = null,
) {
    /** Trips where a colleague indicated me as participant and I have not answered yet. */
    val toConfirm get() = trips.filter { it.myRole == "participant" && it.myStatus == "pending" && it.status != "cancelled" }
    val others get() = trips - toConfirm.toSet()
}

class TripsViewModel(private val container: AppContainer, private val onPendingChanged: (Int) -> Unit) : ViewModel() {
    private val _state = MutableStateFlow(TripsUiState())
    val state = _state.asStateFlow()

    private val _messages = MutableStateFlow<String?>(null)
    val messages = _messages.asStateFlow()

    init {
        refresh()
    }

    fun refresh() {
        _state.update { it.copy(loading = true) }
        viewModelScope.launch {
            try {
                val trips = container.api.trips()
                _state.update { it.copy(loading = false, trips = trips) }
                onPendingChanged(_state.value.toConfirm.size)
            } catch (e: Exception) {
                _state.update { it.copy(loading = false) }
                _messages.value = "Errore di caricamento: ${e.message}"
            }
        }
    }

    fun respond(trip: Trip, confirm: Boolean, note: String?, createActivity: Boolean) {
        _state.update { it.copy(answering = trip.id) }
        viewModelScope.launch {
            try {
                val updated = container.api.respondToTrip(
                    trip.id,
                    TripResponse(if (confirm) "confirm" else "reject", note?.ifBlank { null }, createActivity),
                )
                _state.update { s -> s.copy(answering = null, trips = s.trips.map { if (it.id == updated.id) updated else it }) }
                onPendingChanged(_state.value.toConfirm.size)
                _messages.value = if (confirm) {
                    "Partecipazione confermata" + if (createActivity) ": rapportino aggiunto ai tuoi" else ""
                } else {
                    "Partecipazione rifiutata"
                }
            } catch (e: Exception) {
                _state.update { it.copy(answering = null) }
                _messages.value = "Risposta non inviata: ${e.message}"
            }
        }
    }

    fun cancel(trip: Trip) {
        _state.update { it.copy(answering = trip.id) }
        viewModelScope.launch {
            try {
                val updated = container.api.cancelTrip(trip.id)
                _state.update { s -> s.copy(answering = null, trips = s.trips.map { if (it.id == updated.id) updated else it }) }
                onPendingChanged(_state.value.toConfirm.size)
                _messages.value = "Trasferta annullata: i colleghi sono stati avvisati"
            } catch (e: Exception) {
                _state.update { it.copy(answering = null) }
                _messages.value = "Annullamento non riuscito: ${e.message}"
            }
        }
    }

    fun messageShown() {
        _messages.value = null
    }
}

@Composable
fun TripsScreen(container: AppContainer, showMessage: (String) -> Unit, onPendingChanged: (Int) -> Unit) {
    val vm = viewModel { TripsViewModel(container, onPendingChanged) }
    val state by vm.state.collectAsStateWithLifecycle()
    val message by vm.messages.collectAsStateWithLifecycle()
    var rejecting by remember { mutableStateOf<Trip?>(null) }
    var confirming by remember { mutableStateOf<Trip?>(null) }
    var cancelling by remember { mutableStateOf<Trip?>(null) }

    LaunchedEffect(message) {
        message?.let {
            showMessage(it)
            vm.messageShown()
        }
    }

    if (state.loading && state.trips.isEmpty()) {
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
        return
    }

    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        item {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Da confermare", style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
                IconButton(onClick = vm::refresh, enabled = !state.loading) {
                    Icon(Icons.Filled.Refresh, contentDescription = "Aggiorna")
                }
            }
        }
        if (state.toConfirm.isEmpty()) {
            item { Text("Nessuna trasferta in attesa di conferma.", style = MaterialTheme.typography.bodyMedium) }
        }
        items(state.toConfirm, key = { "p-${it.id}" }) { trip ->
            TripCard(trip, highlight = true) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 8.dp)) {
                    Button(onClick = { confirming = trip }, enabled = state.answering == null) { Text("Ho partecipato") }
                    OutlinedButton(onClick = { rejecting = trip }, enabled = state.answering == null) { Text("Non c'ero") }
                }
            }
        }
        item { Text("Tutte le trasferte", style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(top = 16.dp)) }
        if (state.others.isEmpty()) {
            item { Empty("Nessuna trasferta") }
        }
        items(state.others, key = { "t-${it.id}" }) { trip ->
            TripCard(trip, highlight = false) {
                if (trip.myRole == "organizer" && trip.status != "cancelled") {
                    Row(modifier = Modifier.padding(top = 8.dp)) {
                        OutlinedButton(onClick = { cancelling = trip }, enabled = state.answering == null) {
                            Text("Annulla trasferta", color = MaterialTheme.colorScheme.error)
                        }
                    }
                }
            }
        }
    }

    confirming?.let { trip ->
        var createActivity by remember(trip.id) { mutableStateOf(true) }
        AlertDialog(
            onDismissRequest = { confirming = null },
            title = { Text("Conferma trasferta") },
            text = {
                Column {
                    Text("Confermi di aver partecipato alla trasferta del ${formatDate(trip.tripDate)} a ${trip.destination}?")
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Checkbox(checked = createActivity, onCheckedChange = { createActivity = it })
                        Text("Aggiungi il rapportino anche tra i miei")
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    vm.respond(trip, confirm = true, note = null, createActivity = createActivity)
                    confirming = null
                }) { Text("Conferma") }
            },
            dismissButton = { TextButton(onClick = { confirming = null }) { Text("Annulla") } },
        )
    }

    cancelling?.let { trip ->
        AlertDialog(
            onDismissRequest = { cancelling = null },
            title = { Text("Annulla trasferta") },
            text = {
                Text(
                    "Annullare la trasferta del ${formatDate(trip.tripDate)} a ${trip.destination}? " +
                        "I colleghi verranno avvisati e i rapportini copiati a chi aveva già confermato saranno rimossi. " +
                        "Il tuo rapportino resta.",
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    vm.cancel(trip)
                    cancelling = null
                }) { Text("Annulla trasferta") }
            },
            dismissButton = { TextButton(onClick = { cancelling = null }) { Text("Indietro") } },
        )
    }

    rejecting?.let { trip ->
        var note by remember(trip.id) { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { rejecting = null },
            title = { Text("Rifiuta trasferta") },
            text = {
                OutlinedTextField(
                    value = note,
                    onValueChange = { note = it },
                    label = { Text("Motivo (facoltativo)") },
                    modifier = Modifier.fillMaxWidth(),
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    vm.respond(trip, confirm = false, note = note, createActivity = false)
                    rejecting = null
                }) { Text("Rifiuta") }
            },
            dismissButton = { TextButton(onClick = { rejecting = null }) { Text("Annulla") } },
        )
    }
}

@Composable
private fun TripCard(trip: Trip, highlight: Boolean, actions: @Composable () -> Unit) {
    Card(
        Modifier.fillMaxWidth(),
        colors = if (highlight) CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.tertiaryContainer)
        else CardDefaults.cardColors(),
    ) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(trip.destination, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                StatusPill(statusLabel(trip.status), StatusColors.forStatus(trip.status))
            }
            val time = if (trip.startTime != null && trip.endTime != null) " · ${trip.startTime}–${trip.endTime}" else ""
            Text(formatDate(trip.tripDate).replaceFirstChar { it.uppercase() } + time, style = MaterialTheme.typography.bodyMedium)
            listOfNotNull(trip.customerName, trip.projectName).joinToString(" · ").takeIf { it.isNotBlank() }?.let {
                Text(it, style = MaterialTheme.typography.bodySmall)
            }
            Text(
                if (trip.myRole == "organizer") "Organizzata da te" else "Organizzata da ${trip.organizer.name}",
                style = MaterialTheme.typography.bodySmall,
            )
            trip.description?.let { Text(it, style = MaterialTheme.typography.bodySmall, maxLines = 3) }
            trip.participants.filter { it.role == "participant" }.forEach { p ->
                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(top = 2.dp)) {
                    Text(p.name, style = MaterialTheme.typography.bodySmall, modifier = Modifier.weight(1f))
                    StatusPill(statusLabel(p.status), StatusColors.forStatus(p.status))
                }
                p.note?.let { Text("“$it”", style = MaterialTheme.typography.bodySmall) }
            }
            actions()
        }
    }
}
