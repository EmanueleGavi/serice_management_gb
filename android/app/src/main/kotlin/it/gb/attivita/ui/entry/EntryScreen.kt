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
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CalendarMonth
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.PersonAdd
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.InputChip
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.MenuAnchorType
import androidx.compose.material3.OutlinedButton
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
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import it.gb.attivita.AppContainer
import it.gb.attivita.core.Colleague
import it.gb.attivita.core.Durations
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
    val message by vm.messages.collectAsStateWithLifecycle()

    LaunchedEffect(message) {
        message?.let {
            showMessage(it)
            vm.messageShown()
        }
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
            .putExtra(
                RecognizerIntent.EXTRA_PROMPT,
                "Descrivi l'intervento: cliente, orari, cosa hai fatto, materiali, colleghi in trasferta",
            )
        try {
            speech.launch(intent)
        } catch (_: ActivityNotFoundException) {
            vm.onVoiceError("Riconoscimento vocale non disponibile su questo dispositivo")
        }
    }

    // Started from the "Detta a voce" action of the reminder notification.
    LaunchedEffect(voiceRequestId, state.loadingCatalog) {
        if (voiceRequestId != null && !state.loadingCatalog) {
            onVoiceRequestHandled()
            startVoice()
        }
    }

    var pickColleagues by remember { mutableStateOf(false) }

    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        VoiceCard(state, onStart = startVoice)

        state.catalogError?.let {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(it, color = MaterialTheme.colorScheme.error, modifier = Modifier.weight(1f))
                TextButton(onClick = vm::loadCatalog) { Text("Riprova") }
            }
        }

        DateField(state.date, vm::onDate)

        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(
                value = state.startTime,
                onValueChange = vm::onStartTime,
                label = { Text("Inizio") },
                placeholder = { Text("08:30") },
                singleLine = true,
                isError = state.errors[Field.TIME] != null,
                modifier = Modifier.weight(1f),
            )
            OutlinedTextField(
                value = state.endTime,
                onValueChange = vm::onEndTime,
                label = { Text("Fine") },
                placeholder = { Text("12:30") },
                singleLine = true,
                isError = state.errors[Field.TIME] != null,
                modifier = Modifier.weight(1f),
            )
            OutlinedTextField(
                value = if (state.startTime.isNotBlank() && state.endTime.isNotBlank()) {
                    state.minutes?.let(Durations::format) ?: ""
                } else {
                    state.duration
                },
                onValueChange = vm::onDuration,
                enabled = state.startTime.isBlank() || state.endTime.isBlank(),
                label = { Text("Ore") },
                placeholder = { Text("3:30") },
                singleLine = true,
                isError = state.errors[Field.TIME] != null,
                modifier = Modifier.weight(1f),
            )
        }
        state.errors[Field.TIME]?.let { ErrorText(it) }

        SearchableDropdown(
            label = "Cliente",
            items = state.catalog.customers,
            selected = state.customer,
            itemLabel = { it.name },
            itemDetail = { it.code },
            onSelect = vm::onCustomer,
            loading = state.loadingCatalog,
        )
        SearchableDropdown(
            label = "Commessa",
            items = state.projectsForCustomer,
            selected = state.project,
            itemLabel = { it.name },
            itemDetail = { listOfNotNull(it.code, it.customerName).joinToString(" · ").ifBlank { null } },
            onSelect = vm::onProject,
            loading = state.loadingCatalog,
        )
        SearchableDropdown(
            label = "Tipo di attività",
            items = state.catalog.activityTypes,
            selected = state.activityType,
            itemLabel = { it.name },
            itemDetail = { null },
            onSelect = vm::onActivityType,
            loading = state.loadingCatalog,
        )

        OutlinedTextField(
            value = state.location,
            onValueChange = vm::onLocation,
            label = { Text("Luogo dell'intervento") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth(),
        )
        OutlinedTextField(
            value = state.description,
            onValueChange = vm::onDescription,
            label = { Text("Descrizione intervento") },
            isError = state.errors[Field.DESCRIPTION] != null,
            supportingText = state.errors[Field.DESCRIPTION]?.let { msg -> @Composable { Text(msg) } },
            minLines = 3,
            modifier = Modifier.fillMaxWidth(),
        )
        OutlinedTextField(
            value = state.materials,
            onValueChange = vm::onMaterials,
            label = { Text("Materiali / ricambi utilizzati") },
            minLines = 2,
            modifier = Modifier.fillMaxWidth(),
        )

        SwitchRow("Fatturabile", state.billable, vm::onBillable)
        HorizontalDivider()
        SwitchRow("Trasferta con colleghi", state.isTrip, vm::onTrip)

        if (state.isTrip) {
            TripSection(
                state = state,
                onDestination = vm::onTripDestination,
                onRemove = vm::removeParticipant,
                onAdd = {
                    pickColleagues = true
                    vm.searchColleagues("")
                },
            )
        }

        Button(
            onClick = vm::submit,
            enabled = !state.submitting && !state.drafting,
            modifier = Modifier.fillMaxWidth().height(52.dp),
        ) {
            if (state.submitting) {
                CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
            } else {
                Text("Salva rapportino")
            }
        }
    }

    if (pickColleagues) {
        ColleaguePicker(
            state = state,
            onSearch = vm::searchColleagues,
            onToggle = { c, add -> if (add) vm.addParticipant(c) else vm.removeParticipant(c) },
            onDismiss = { pickColleagues = false },
        )
    }
}

@Composable
private fun ErrorText(text: String) {
    Text(text, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
}

@Composable
private fun SwitchRow(label: String, checked: Boolean, onChange: (Boolean) -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(label, modifier = Modifier.weight(1f))
        Switch(checked = checked, onCheckedChange = onChange)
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
                    Text("Rapportino vocale", style = MaterialTheme.typography.titleMedium)
                    Text(
                        if (state.catalog.aiEnabled) "Descrivi l'intervento: l'assistente compila il rapportino."
                        else "Di' data, ore, cliente e cosa hai fatto.",
                        style = MaterialTheme.typography.bodySmall,
                    )
                }
                FilledTonalButton(onClick = onStart, enabled = !state.loadingCatalog && !state.drafting) {
                    Icon(Icons.Filled.Mic, contentDescription = null)
                    Spacer(Modifier.width(6.dp))
                    Text("Detta")
                }
            }
            if (state.drafting) {
                Spacer(Modifier.height(8.dp))
                LinearProgressIndicator(Modifier.fillMaxWidth())
                Text("Compilazione in corso…", style = MaterialTheme.typography.bodySmall)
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

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun TripSection(
    state: EntryUiState,
    onDestination: (String) -> Unit,
    onRemove: (Colleague) -> Unit,
    onAdd: () -> Unit,
) {
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(
                value = state.tripDestination,
                onValueChange = onDestination,
                label = { Text("Destinazione trasferta") },
                isError = state.errors[Field.DESTINATION] != null,
                supportingText = state.errors[Field.DESTINATION]?.let { msg -> @Composable { Text(msg) } },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
            Text("Colleghi presenti", style = MaterialTheme.typography.labelLarge)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                state.participants.forEach { c ->
                    InputChip(
                        selected = false,
                        onClick = { onRemove(c) },
                        label = { Text(c.name) },
                        trailingIcon = { Icon(Icons.Filled.Close, contentDescription = "Rimuovi ${c.name}", Modifier.size(16.dp)) },
                    )
                }
            }
            OutlinedButton(onClick = onAdd) {
                Icon(Icons.Filled.PersonAdd, contentDescription = null)
                Spacer(Modifier.width(6.dp))
                Text("Aggiungi colleghi")
            }
            Text(
                "Ogni collega riceverà una richiesta di conferma (email e sezione Trasferte dell'app).",
                style = MaterialTheme.typography.bodySmall,
            )
        }
    }
}

@Composable
private fun ColleaguePicker(
    state: EntryUiState,
    onSearch: (String) -> Unit,
    onToggle: (Colleague, Boolean) -> Unit,
    onDismiss: () -> Unit,
) {
    var query by remember { mutableStateOf("") }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Colleghi in trasferta") },
        text = {
            Column {
                OutlinedTextField(
                    value = query,
                    onValueChange = {
                        query = it
                        onSearch(it)
                    },
                    label = { Text("Cerca per nome o email") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                if (state.searchingColleagues) LinearProgressIndicator(Modifier.fillMaxWidth().padding(top = 4.dp))
                LazyColumn(Modifier.heightIn(max = 320.dp)) {
                    items(state.colleagueResults) { c ->
                        val checked = state.participants.any { it.id == c.id }
                        Row(
                            Modifier.fillMaxWidth().clickable { onToggle(c, !checked) }.padding(vertical = 4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Checkbox(checked = checked, onCheckedChange = { onToggle(c, it) })
                            Column {
                                Text(c.name)
                                Text(c.email, style = MaterialTheme.typography.bodySmall)
                            }
                        }
                    }
                }
            }
        },
        confirmButton = { TextButton(onClick = onDismiss) { Text("Fatto") } },
    )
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

/** Dropdown with type-to-filter, used for customers, projects and activity types. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun <T> SearchableDropdown(
    label: String,
    items: List<T>,
    selected: T?,
    itemLabel: (T) -> String,
    itemDetail: (T) -> String?,
    onSelect: (T?) -> Unit,
    loading: Boolean,
) {
    var expanded by remember { mutableStateOf(false) }
    var filter by remember { mutableStateOf("") }
    val shown = remember(items, filter) {
        if (filter.isBlank()) items
        else items.filter { item ->
            itemLabel(item).contains(filter.trim(), ignoreCase = true) ||
                itemDetail(item)?.contains(filter.trim(), ignoreCase = true) == true
        }
    }
    ExposedDropdownMenuBox(expanded = expanded, onExpandedChange = { expanded = it }) {
        OutlinedTextField(
            value = if (expanded) filter else selected?.let(itemLabel).orEmpty(),
            onValueChange = {
                filter = it
                expanded = true
            },
            label = { Text(label) },
            placeholder = { Text(if (loading) "Caricamento…" else "Cerca…") },
            trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded) },
            singleLine = true,
            modifier = Modifier.fillMaxWidth().menuAnchor(MenuAnchorType.PrimaryEditable),
        )
        ExposedDropdownMenu(
            expanded = expanded,
            onDismissRequest = {
                expanded = false
                filter = ""
            },
        ) {
            if (selected != null) {
                DropdownMenuItem(
                    text = { Text("— Nessuno —") },
                    onClick = {
                        onSelect(null)
                        filter = ""
                        expanded = false
                    },
                )
            }
            shown.take(100).forEach { item ->
                DropdownMenuItem(
                    text = {
                        Column {
                            Text(itemLabel(item))
                            itemDetail(item)?.let { Text(it, style = MaterialTheme.typography.bodySmall) }
                        }
                    },
                    onClick = {
                        onSelect(item)
                        filter = ""
                        expanded = false
                    },
                )
            }
            if (shown.isEmpty() && !loading) {
                DropdownMenuItem(text = { Text("Nessun risultato") }, onClick = {}, enabled = false)
            }
        }
    }
}
