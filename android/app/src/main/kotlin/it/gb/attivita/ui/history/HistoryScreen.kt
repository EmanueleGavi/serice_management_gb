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
import androidx.compose.material.icons.filled.Refresh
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
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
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
import it.gb.attivita.core.Durations
import it.gb.attivita.core.LeaveRecord
import it.gb.attivita.core.TimeLog
import it.gb.attivita.ui.theme.StatusColors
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
    val timeLogs: List<TimeLog> = emptyList(),
    val leaves: List<LeaveRecord> = emptyList(),
    val timeLogsError: String? = null,
    val leavesError: String? = null,
)

class HistoryViewModel(private val container: AppContainer) : ViewModel() {
    private val _state = MutableStateFlow(HistoryUiState())
    val state = _state.asStateFlow()

    init {
        refresh()
    }

    fun setRange(days: Int) {
        _state.update { it.copy(rangeDays = days) }
        refresh()
    }

    fun refresh() {
        val days = _state.value.rangeDays
        _state.update { it.copy(loading = true) }
        viewModelScope.launch {
            val today = LocalDate.now()
            val logs = async { runCatching { container.api.timeLogs(today.minusDays(days.toLong() - 1), today) } }
            // Leave: the whole current year plus requests already submitted for the next months.
            val leaves = async {
                runCatching { container.api.leaves(today.withDayOfYear(1), today.plusMonths(6)) }
            }
            val l = logs.await()
            val lv = leaves.await()
            _state.update {
                it.copy(
                    loading = false,
                    timeLogs = l.getOrDefault(it.timeLogs).sortedByDescending { t -> t.workDate },
                    timeLogsError = l.exceptionOrNull()?.message,
                    leaves = lv.getOrDefault(it.leaves).sortedByDescending { r -> r.from },
                    leavesError = lv.exceptionOrNull()?.message,
                )
            }
        }
    }
}

private val dayFormat = DateTimeFormatter.ofPattern("EEE d MMM", Locale.ITALIAN)

private fun formatDate(iso: String): String =
    runCatching { LocalDate.parse(iso).format(dayFormat) }.getOrDefault(iso)

@Composable
fun HistoryScreen(container: AppContainer, showMessage: (String) -> Unit) {
    val vm = viewModel { HistoryViewModel(container) }
    val state by vm.state.collectAsStateWithLifecycle()
    var tab by rememberSaveable { mutableIntStateOf(0) }

    LaunchedEffect(state.timeLogsError, state.leavesError) {
        (state.timeLogsError ?: state.leavesError)?.let { showMessage("Errore di caricamento: $it") }
    }

    Column(Modifier.fillMaxSize()) {
        TabRow(selectedTabIndex = tab) {
            Tab(selected = tab == 0, onClick = { tab = 0 }, text = { Text("Attività") })
            Tab(selected = tab == 1, onClick = { tab = 1 }, text = { Text("Ferie e permessi") })
        }
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            if (tab == 0) {
                listOf(7, 30, 90).forEach { d ->
                    FilterChip(
                        selected = state.rangeDays == d,
                        onClick = { vm.setRange(d) },
                        label = { Text("$d giorni") },
                    )
                }
            } else {
                Text("Anno in corso", style = MaterialTheme.typography.labelLarge)
            }
            Box(Modifier.weight(1f))
            IconButton(onClick = vm::refresh, enabled = !state.loading) {
                Icon(Icons.Filled.Refresh, contentDescription = "Aggiorna")
            }
        }
        if (state.loading) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
        } else if (tab == 0) {
            TimeLogList(state.timeLogs)
        } else {
            LeaveList(state.leaves)
        }
    }
}

@Composable
private fun TimeLogList(logs: List<TimeLog>) {
    if (logs.isEmpty()) {
        Empty("Nessuna attività inviata nel periodo")
        return
    }
    val byDay = logs.groupBy { it.workDate }
    val total = logs.sumOf { Durations.parse(it.hours) ?: 0 }
    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        item {
            Text(
                "Totale periodo: ${Durations.format(total)} ore · ${logs.size} attività",
                style = MaterialTheme.typography.titleSmall,
            )
        }
        byDay.forEach { (day, entries) ->
            item(key = "h-$day") {
                val dayTotal = entries.sumOf { Durations.parse(it.hours) ?: 0 }
                Row(Modifier.fillMaxWidth().padding(top = 8.dp)) {
                    Text(
                        formatDate(day).replaceFirstChar { it.uppercase() },
                        style = MaterialTheme.typography.titleMedium,
                        modifier = Modifier.weight(1f),
                    )
                    Text(Durations.format(dayTotal), style = MaterialTheme.typography.titleMedium)
                }
            }
            items(entries) { log -> TimeLogCard(log) }
        }
    }
}

@Composable
private fun TimeLogCard(log: TimeLog) {
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(12.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(log.jobName ?: "—", fontWeight = FontWeight.SemiBold)
                    log.projectName?.let { Text(it, style = MaterialTheme.typography.bodySmall) }
                }
                Text(log.hours, style = MaterialTheme.typography.titleMedium)
            }
            log.description?.takeIf { it.isNotBlank() }?.let {
                Text(it, style = MaterialTheme.typography.bodyMedium, maxLines = 3, overflow = TextOverflow.Ellipsis)
            }
            Row(Modifier.padding(top = 6.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                log.approvalStatus?.let { StatusPill(it) }
                StatusPill(if (log.billable) "Fatturabile" else "Non fatturabile", MaterialTheme.colorScheme.outline)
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
        items(leaves) { leave ->
            Card(Modifier.fillMaxWidth()) {
                Column(Modifier.padding(12.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(leave.leaveType, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                        StatusPill(leave.status)
                    }
                    val period = if (leave.from == leave.to) formatDate(leave.from)
                    else "${formatDate(leave.from)} → ${formatDate(leave.to)}"
                    val amount = leave.hours?.let { "$it ore" }
                        ?: leave.days?.let { d -> if (d == 1.0) "1 giorno" else "${d.toString().removeSuffix(".0")} giorni" }
                    Text(listOfNotNull(period, amount).joinToString(" · "), style = MaterialTheme.typography.bodyMedium)
                    leave.reason?.takeIf { it.isNotBlank() }?.let {
                        Text(it, style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
        }
    }
}

@Composable
private fun StatusPill(text: String, color: Color = StatusColors.forStatus(text)) {
    Surface(color = color.copy(alpha = 0.15f), contentColor = color, shape = MaterialTheme.shapes.small) {
        Text(text, style = MaterialTheme.typography.labelSmall, modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp))
    }
}

@Composable
private fun Empty(text: String) {
    Box(Modifier.fillMaxSize().padding(32.dp), contentAlignment = Alignment.Center) {
        Text(text, style = MaterialTheme.typography.bodyLarge)
    }
}
