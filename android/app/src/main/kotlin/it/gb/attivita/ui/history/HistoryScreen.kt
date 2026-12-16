package it.gb.attivita.ui.history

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
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import it.gb.attivita.AppContainer
import it.gb.attivita.core.Activity
import it.gb.attivita.core.ActivityRequest
import it.gb.attivita.core.Catalog
import it.gb.attivita.core.Durations
import it.gb.attivita.core.LeaveRecord
import it.gb.attivita.core.LeaveRequest
import it.gb.attivita.ui.theme.StatusColors
import it.gb.attivita.ui.theme.statusLabel
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale

data class HistoryUiState(
    val rangeDays: Int = 30,
    val loading: Boolean = true,
    val activities: List<Activity> = emptyList(),
    val leaves: List<LeaveRecord> = emptyList(),
    val error: String? = null,
    val savingLeave: Boolean = false,
    val catalog: Catalog = Catalog(),
    val savingActivity: Boolean = false,
)

class HistoryViewModel(private val container: AppContainer) : ViewModel() {
    private val _state = MutableStateFlow(HistoryUiState())
    val state = _state.asStateFlow()

    private val _messages = MutableStateFlow<String?>(null)
    val messages = _messages.asStateFlow()

    init {
        refresh()
    }

    fun setRange(days: Int) {
        _state.update { it.copy(rangeDays = days) }
        refresh()
    }

    fun refresh() {
        val days = _state.value.rangeDays
        _state.update { it.copy(loading = true, error = null) }
        viewModelScope.launch {
            val today = LocalDate.now()
            val acts = async { runCatching { container.api.activities(today.minusDays(days.toLong() - 1), today) } }
            // Leave: the whole current year plus requests already submitted for the next months.
            val leaves = async { runCatching { container.api.leaves(today.withDayOfYear(1), today.plusMonths(12)) } }
            val a = acts.await()
            val l = leaves.await()
            _state.update {
                it.copy(
                    loading = false,
                    activities = a.getOrDefault(it.activities),
                    leaves = l.getOrDefault(it.leaves),
                    error = (a.exceptionOrNull() ?: l.exceptionOrNull())?.message,
                )
            }
        }
    }

    fun submitLeave(request: LeaveRequest, onDone: () -> Unit) {
        _state.update { it.copy(savingLeave = true) }
        viewModelScope.launch {
            try {
                container.api.createLeave(request)
                _messages.value = "Richiesta inviata"
                onDone()
                refresh()
            } catch (e: Exception) {
                _messages.value = "Invio non riuscito: ${e.message}"
            } finally {
                _state.update { it.copy(savingLeave = false) }
            }
        }
    }

    fun loadCatalog() {
        viewModelScope.launch {
            runCatching { container.api.catalog() }.onSuccess { catalog ->
                _state.update { it.copy(catalog = catalog) }
            }
        }
    }

    fun updateActivity(activity: Activity, request: ActivityRequest, onDone: () -> Unit) {
        _state.update { it.copy(savingActivity = true) }
        viewModelScope.launch {
            try {
                container.api.updateActivity(activity.id, request)
                _messages.value = "Rapportino aggiornato"
                onDone()
                refresh()
            } catch (e: Exception) {
                _messages.value = "Modifica non riuscita: ${e.message}"
            } finally {
                _state.update { it.copy(savingActivity = false) }
            }
        }
    }

    fun deleteActivity(activity: Activity, onDone: () -> Unit) {
        _state.update { it.copy(savingActivity = true) }
        viewModelScope.launch {
            try {
                val result = container.api.deleteActivity(activity.id)
                _messages.value =
                    if (result.tripCancelled) "Rapportino eliminato e trasferta annullata" else "Rapportino eliminato"
                onDone()
                refresh()
            } catch (e: Exception) {
                _messages.value = "Eliminazione non riuscita: ${e.message}"
            } finally {
                _state.update { it.copy(savingActivity = false) }
            }
        }
    }

    fun messageShown() {
        _messages.value = null
    }
}

private val dayFormat = DateTimeFormatter.ofPattern("EEE d MMM", Locale.ITALIAN)

internal fun formatDate(iso: String): String =
    runCatching { LocalDate.parse(iso).format(dayFormat) }.getOrDefault(iso)

@Composable
fun HistoryScreen(container: AppContainer, showMessage: (String) -> Unit) {
    val vm = viewModel { HistoryViewModel(container) }
    val state by vm.state.collectAsStateWithLifecycle()
    val message by vm.messages.collectAsStateWithLifecycle()
    var tab by rememberSaveable { mutableIntStateOf(0) }
    var newLeave by remember { mutableStateOf(false) }
    var editing by remember { mutableStateOf<Activity?>(null) }
    var deleting by remember { mutableStateOf<Activity?>(null) }

    LaunchedEffect(state.error) { state.error?.let { showMessage("Errore di caricamento: $it") } }
    LaunchedEffect(message) {
        message?.let {
            showMessage(it)
            vm.messageShown()
        }
    }

    Column(Modifier.fillMaxSize()) {
        TabRow(selectedTabIndex = tab) {
            Tab(selected = tab == 0, onClick = { tab = 0 }, text = { Text("Rapportini") })
            Tab(selected = tab == 1, onClick = { tab = 1 }, text = { Text("Ferie e permessi") })
        }
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            if (tab == 0) {
                listOf(7, 30, 90).forEach { d ->
                    FilterChip(selected = state.rangeDays == d, onClick = { vm.setRange(d) }, label = { Text("$d gg") })
                }
            } else {
                TextButton(onClick = { newLeave = true }) {
                    Icon(Icons.Filled.Add, contentDescription = null)
                    Text("Nuova richiesta")
                }
            }
            Box(Modifier.weight(1f))
            IconButton(onClick = vm::refresh, enabled = !state.loading) {
                Icon(Icons.Filled.Refresh, contentDescription = "Aggiorna")
            }
        }
        if (state.loading) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
        } else if (tab == 0) {
            ActivityList(
                state.activities,
                onEdit = {
                    editing = it
                    vm.loadCatalog()
                },
                onDelete = { deleting = it },
            )
        } else {
            LeaveList(state.leaves)
        }
    }

    editing?.let { activity ->
        EditActivityDialog(
            activity = activity,
            catalog = state.catalog,
            saving = state.savingActivity,
            onSubmit = { vm.updateActivity(activity, it) { editing = null } },
            onDismiss = { editing = null },
        )
    }

    deleting?.let { activity ->
        AlertDialog(
            onDismissRequest = { deleting = null },
            title = { Text("Elimina rapportino") },
            text = {
                Text(
                    "Eliminare il rapportino del ${formatDate(activity.workDate)} (${activity.hours} ore)?" +
                        if (activity.tripId != null) {
                            "\nÈ legato a una trasferta: se l'hai organizzata tu, la trasferta verrà annullata e i colleghi avvisati."
                        } else {
                            ""
                        },
                )
            },
            confirmButton = {
                TextButton(enabled = !state.savingActivity, onClick = { vm.deleteActivity(activity) { deleting = null } }) {
                    Text("Elimina")
                }
            },
            dismissButton = { TextButton(onClick = { deleting = null }) { Text("Annulla") } },
        )
    }

    if (newLeave) {
        LeaveRequestDialog(
            saving = state.savingLeave,
            onSubmit = { vm.submitLeave(it) { newLeave = false } },
            onDismiss = { newLeave = false },
        )
    }
}

@Composable
private fun ActivityList(activities: List<Activity>, onEdit: (Activity) -> Unit, onDelete: (Activity) -> Unit) {
    if (activities.isEmpty()) {
        Empty("Nessun rapportino nel periodo")
        return
    }
    val byDay = activities.groupBy { it.workDate }
    val total = activities.sumOf { it.minutes }
    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        item {
            Text(
                "Totale periodo: ${Durations.format(total)} ore · ${activities.size} rapportini",
                style = MaterialTheme.typography.titleSmall,
            )
        }
        byDay.forEach { (day, entries) ->
            item(key = "h-$day") {
                Row(Modifier.fillMaxWidth().padding(top = 8.dp)) {
                    Text(
                        formatDate(day).replaceFirstChar { it.uppercase() },
                        style = MaterialTheme.typography.titleMedium,
                        modifier = Modifier.weight(1f),
                    )
                    Text(Durations.format(entries.sumOf { it.minutes }), style = MaterialTheme.typography.titleMedium)
                }
            }
            items(entries, key = { "a-${it.id}" }) { ActivityCard(it, onEdit, onDelete) }
        }
    }
}

@Composable
private fun ActivityCard(a: Activity, onEdit: (Activity) -> Unit, onDelete: (Activity) -> Unit) {
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(12.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(a.customerName ?: a.projectName ?: "Attività interna", fontWeight = FontWeight.SemiBold)
                    val sub = listOfNotNull(
                        a.projectName.takeIf { a.customerName != null },
                        a.activityTypeName,
                        a.location,
                    ).joinToString(" · ")
                    if (sub.isNotBlank()) Text(sub, style = MaterialTheme.typography.bodySmall)
                }
                Column(horizontalAlignment = Alignment.End) {
                    Text(a.hours, style = MaterialTheme.typography.titleMedium)
                    if (a.startTime != null && a.endTime != null) {
                        Text("${a.startTime}–${a.endTime}", style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
            Text(a.description, style = MaterialTheme.typography.bodyMedium, maxLines = 3, overflow = TextOverflow.Ellipsis)
            a.materials?.let { Text("Materiali: $it", style = MaterialTheme.typography.bodySmall, maxLines = 2) }
            Row(Modifier.padding(top = 6.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                if (a.tripId != null) StatusPill("Trasferta: ${statusLabel(a.tripStatus)}", StatusColors.forStatus(a.tripStatus))
                if (a.source == "voice") StatusPill("Vocale", MaterialTheme.colorScheme.primary)
                if (a.source == "trip_confirmation") StatusPill("Da conferma trasferta", MaterialTheme.colorScheme.primary)
                StatusPill(if (a.billable) "Fatturabile" else "Non fatturabile", MaterialTheme.colorScheme.outline)
            }
            Row {
                TextButton(onClick = { onEdit(a) }) { Text("Modifica") }
                TextButton(onClick = { onDelete(a) }) {
                    Text("Elimina", color = MaterialTheme.colorScheme.error)
                }
            }
        }
    }
}

@Composable
private fun LeaveList(leaves: List<LeaveRecord>) {
    if (leaves.isEmpty()) {
        Empty("Nessuna richiesta di ferie o permesso")
        return
    }
    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        items(leaves, key = { "l-${it.id}" }) { leave ->
            Card(Modifier.fillMaxWidth()) {
                Column(Modifier.padding(12.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(leave.leaveType, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                        StatusPill(statusLabel(leave.status), StatusColors.forStatus(leave.status))
                    }
                    val period = if (leave.from == leave.to) formatDate(leave.from)
                    else "${formatDate(leave.from)} → ${formatDate(leave.to)}"
                    val amount = leave.hours?.let { "$it ore" }
                        ?: leave.days?.let { d -> if (d == 1.0) "1 giorno" else "${d.toString().removeSuffix(".0")} giorni" }
                    Text(listOfNotNull(period, amount).joinToString(" · "), style = MaterialTheme.typography.bodyMedium)
                    leave.reason?.takeIf { it.isNotBlank() }?.let { Text(it, style = MaterialTheme.typography.bodySmall) }
                    leave.decisionNote?.takeIf { it.isNotBlank() }?.let {
                        Text("Nota: $it", style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
        }
    }
}

@Composable
internal fun StatusPill(text: String, color: Color) {
    Surface(color = color.copy(alpha = 0.15f), contentColor = color, shape = MaterialTheme.shapes.small) {
        Text(text, style = MaterialTheme.typography.labelSmall, modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp))
    }
}

@Composable
internal fun Empty(text: String) {
    Box(Modifier.fillMaxSize().padding(32.dp), contentAlignment = Alignment.Center) {
        Text(text, style = MaterialTheme.typography.bodyLarge)
    }
}
