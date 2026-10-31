package it.gb.attivita.ui.entry

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.speech.RecognizerIntent
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CalendarMonth
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.MenuAnchorType
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SelectableDates
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import it.gb.attivita.AppContainer
import it.gb.attivita.core.Job
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.util.Locale

private val dateFormat = DateTimeFormatter.ofPattern("EEEE d MMMM yyyy", Locale.ITALIAN)

@Composable
fun EntryScreen(
    container: AppContainer,
    voiceRequestId: Long?,
    onVoiceRequestHandled: () -> Unit,
    showMessage: (String) -> Unit,
) {
    val vm = viewModel { EntryViewModel(container) }
    val state by vm.state.collectAsStateWithLifecycle()
    val event by vm.events.collectAsStateWithLifecycle()

    LaunchedEffect(event) {
        (event as? EntryEvent.Message)?.let { showMessage(it.text) }
        if (event != null) vm.eventHandled()
    }

    val speech = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { res ->
        if (res.resultCode == Activity.RESULT_OK) {
            res.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull()
                ?.let(vm::onVoiceResult)
        }
    }
    val startVoice = {
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE, "it-IT")
            .putExtra(RecognizerIntent.EXTRA_PROMPT, "Es. \"Oggi 3 ore e mezza su Portale Clienti, sviluppo login\"")
        try {
            speech.launch(intent)
        } catch (_: ActivityNotFoundException) {
            vm.onVoiceError("Riconoscimento vocale non disponibile su questo dispositivo")
        }
    }

    // Started from the "Detta a voce" action of the reminder notification.
    LaunchedEffect(voiceRequestId, state.loadingJobs) {
        if (voiceRequestId != null && !state.loadingJobs) {
            onVoiceRequestHandled()
            startVoice()
        }
    }

    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        VoiceCard(state, onStart = startVoice)

        DateField(state.date, vm::onDate)

        JobField(state, vm::onJob, vm::loadJobs)

        OutlinedTextField(
            value = state.hours,
            onValueChange = vm::onHours,
            label = { Text("Ore lavorate") },
            placeholder = { Text("es. 3:30 oppure 3,5") },
            isError = state.hoursError != null,
            supportingText = state.hoursError?.let { msg -> @Composable { Text(msg) } },
            singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Text),
            modifier = Modifier.fillMaxWidth(),
        )
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf("1:00", "2:00", "4:00", "8:00").forEach { h ->
                AssistChip(onClick = { vm.onHours(h) }, label = { Text(h) })
            }
        }

        OutlinedTextField(
            value = state.description,
            onValueChange = vm::onDescription,
            label = { Text("Descrizione attività") },
            isError = state.descriptionError != null,
            supportingText = state.descriptionError?.let { msg -> @Composable { Text(msg) } },
            minLines = 3,
            modifier = Modifier.fillMaxWidth(),
        )

        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Fatturabile", modifier = Modifier.weight(1f))
            Switch(checked = state.billable, onCheckedChange = vm::onBillable)
        }

        Button(
            onClick = vm::submit,
            enabled = !state.submitting,
            modifier = Modifier.fillMaxWidth().height(52.dp),
        ) {
            if (state.submitting) {
                CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
            } else {
                Text("Invia a Zoho People")
            }
        }
    }
}

@Composable
private fun VoiceCard(state: EntryUiState, onStart: () -> Unit) {
    Card(
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primaryContainer),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(16.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Inserimento vocale", style = MaterialTheme.typography.titleMedium)
                    Text(
                        "Di' data, ore, progetto e cosa hai fatto.",
                        style = MaterialTheme.typography.bodySmall,
                    )
                }
                FilledTonalButton(onClick = onStart, enabled = !state.loadingJobs) {
                    Icon(Icons.Filled.Mic, contentDescription = null)
                    Spacer(Modifier.width(6.dp))
                    Text("Detta")
                }
            }
            state.transcript?.let {
                Spacer(Modifier.height(8.dp))
                Text("“$it”", fontStyle = FontStyle.Italic, style = MaterialTheme.typography.bodyMedium)
            }
            state.voiceHint?.let {
                Spacer(Modifier.height(4.dp))
                Text(it, style = MaterialTheme.typography.bodySmall)
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun DateField(date: LocalDate, onDate: (LocalDate) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box {
        OutlinedTextField(
            value = date.format(dateFormat).replaceFirstChar { it.uppercase() },
            onValueChange = {},
            readOnly = true,
            label = { Text("Data") },
            trailingIcon = { Icon(Icons.Filled.CalendarMonth, contentDescription = null) },
            modifier = Modifier.fillMaxWidth(),
        )
        Box(Modifier.matchParentSize().clickable { open = true })
    }
    if (open) {
        val todayMillis = LocalDate.now().atStartOfDay().toInstant(ZoneOffset.UTC).toEpochMilli()
        val pickerState = rememberDatePickerState(
            initialSelectedDateMillis = date.atStartOfDay().toInstant(ZoneOffset.UTC).toEpochMilli(),
            selectableDates = object : SelectableDates {
                override fun isSelectableDate(utcTimeMillis: Long) = utcTimeMillis <= todayMillis
            },
        )
        DatePickerDialog(
            onDismissRequest = { open = false },
            confirmButton = {
                TextButton(onClick = {
                    pickerState.selectedDateMillis?.let {
                        onDate(Instant.ofEpochMilli(it).atZone(ZoneOffset.UTC).toLocalDate())
                    }
                    open = false
                }) { Text("OK") }
            },
            dismissButton = { TextButton(onClick = { open = false }) { Text("Annulla") } },
        ) {
            DatePicker(state = pickerState)
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun JobField(state: EntryUiState, onJob: (Job) -> Unit, onRetry: () -> Unit) {
    var expanded by remember { mutableStateOf(false) }
    var filter by remember { mutableStateOf("") }
    val shown = remember(state.jobs, filter) {
        if (filter.isBlank()) state.jobs
        else state.jobs.filter { it.displayName.contains(filter.trim(), ignoreCase = true) }
    }
    ExposedDropdownMenuBox(expanded = expanded, onExpandedChange = { expanded = it }) {
        OutlinedTextField(
            value = if (expanded) filter else state.job?.displayName.orEmpty(),
            onValueChange = { filter = it; expanded = true },
            label = { Text("Progetto / attività") },
            placeholder = { Text(if (state.loadingJobs) "Caricamento…" else "Cerca…") },
            isError = state.jobError != null || state.jobsError != null,
            supportingText = (state.jobError ?: state.jobsError)?.let { msg -> @Composable { Text(msg) } },
            trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded) },
            singleLine = true,
            modifier = Modifier.fillMaxWidth().menuAnchor(MenuAnchorType.PrimaryEditable),
        )
        ExposedDropdownMenu(expanded = expanded, onDismissRequest = { expanded = false; filter = "" }) {
            if (state.jobsError != null) {
                DropdownMenuItem(text = { Text("Riprova a caricare") }, onClick = { expanded = false; onRetry() })
            }
            shown.forEach { job ->
                DropdownMenuItem(
                    text = {
                        Column {
                            Text(job.jobName)
                            job.projectName?.let { Text(it, style = MaterialTheme.typography.bodySmall) }
                        }
                    },
                    onClick = {
                        onJob(job)
                        filter = ""
                        expanded = false
                    },
                )
            }
            if (shown.isEmpty() && !state.loadingJobs) {
                DropdownMenuItem(text = { Text("Nessun risultato") }, onClick = {}, enabled = false)
            }
        }
    }
}
