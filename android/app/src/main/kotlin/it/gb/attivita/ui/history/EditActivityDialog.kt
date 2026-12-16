package it.gb.attivita.ui.history

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.MenuAnchorType
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import it.gb.attivita.core.Activity
import it.gb.attivita.core.ActivityRequest
import it.gb.attivita.core.Catalog
import it.gb.attivita.core.Durations
import java.time.LocalDate
import java.time.format.DateTimeFormatter

private val inputFormat = DateTimeFormatter.ofPattern("dd/MM/yyyy")

/** Edits one of the user's own reports. Trip participants are not editable here. */
@Composable
fun EditActivityDialog(
    activity: Activity,
    catalog: Catalog,
    saving: Boolean,
    onSubmit: (ActivityRequest) -> Unit,
    onDismiss: () -> Unit,
) {
    var date by remember(activity.id) {
        mutableStateOf(runCatching { LocalDate.parse(activity.workDate).format(inputFormat) }.getOrDefault(activity.workDate))
    }
    var startTime by remember(activity.id) { mutableStateOf(activity.startTime ?: "") }
    var endTime by remember(activity.id) { mutableStateOf(activity.endTime ?: "") }
    var duration by remember(activity.id) {
        mutableStateOf(if (activity.startTime != null && activity.endTime != null) "" else Durations.format(activity.minutes))
    }
    var customerId by remember(activity.id) { mutableStateOf(activity.customerId) }
    var projectId by remember(activity.id) { mutableStateOf(activity.projectId) }
    var activityTypeId by remember(activity.id) { mutableStateOf(activity.activityTypeId) }
    var location by remember(activity.id) { mutableStateOf(activity.location ?: "") }
    var description by remember(activity.id) { mutableStateOf(activity.description) }
    var materials by remember(activity.id) { mutableStateOf(activity.materials ?: "") }
    var billable by remember(activity.id) { mutableStateOf(activity.billable) }
    var error by remember { mutableStateOf<String?>(null) }

    fun submit() {
        val parsedDate = runCatching { LocalDate.parse(date.trim(), inputFormat) }.getOrNull()
        val hasTimes = startTime.isNotBlank() && endTime.isNotBlank()
        val minutes = if (hasTimes) Durations.between(startTime.trim(), endTime.trim()) else Durations.parse(duration)
        error = when {
            parsedDate == null -> "Data nel formato gg/mm/aaaa"
            parsedDate.isAfter(LocalDate.now()) -> "Non è possibile inserire attività future"
            description.isBlank() -> "Descrizione obbligatoria"
            startTime.isBlank() != endTime.isBlank() -> "Indica sia l'ora di inizio sia quella di fine, oppure la durata"
            minutes == null -> "Orari o durata non validi (es. 2:30)"
            else -> null
        }
        if (error != null || parsedDate == null) return
        onSubmit(
            ActivityRequest(
                workDate = parsedDate.toString(),
                startTime = startTime.trim().ifBlank { null },
                endTime = endTime.trim().ifBlank { null },
                minutes = if (hasTimes) null else minutes,
                customerId = customerId,
                projectId = projectId,
                activityTypeId = activityTypeId,
                location = location.trim().ifBlank { null },
                description = description.trim(),
                materials = materials.trim().ifBlank { null },
                billable = billable,
                source = if (activity.source == "voice") "voice" else "manual",
            ),
        )
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Modifica rapportino") },
        text = {
            Column(
                verticalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier.heightIn(max = 560.dp).verticalScroll(rememberScrollState()),
            ) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(date, { date = it }, label = { Text("Data") }, singleLine = true, modifier = Modifier.weight(1f))
                    OutlinedTextField(
                        duration,
                        { duration = it },
                        label = { Text("Durata (es. 2:30)") },
                        singleLine = true,
                        modifier = Modifier.weight(1f),
                    )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(startTime, { startTime = it }, label = { Text("Inizio") }, singleLine = true, modifier = Modifier.weight(1f))
                    OutlinedTextField(endTime, { endTime = it }, label = { Text("Fine") }, singleLine = true, modifier = Modifier.weight(1f))
                }
                SimpleDropdown("Cliente", catalog.customers.map { it.id to it.name }, customerId) { customerId = it }
                SimpleDropdown("Commessa", catalog.projects.map { it.id to it.displayName }, projectId) { projectId = it }
                SimpleDropdown("Tipo attività", catalog.activityTypes.map { it.id to it.name }, activityTypeId) { activityTypeId = it }
                OutlinedTextField(location, { location = it }, label = { Text("Luogo") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(description, { description = it }, label = { Text("Descrizione") }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(materials, { materials = it }, label = { Text("Materiali") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Switch(checked = billable, onCheckedChange = { billable = it })
                    Text("Fatturabile", modifier = Modifier.weight(1f))
                }
                if (activity.tripId != null) {
                    Text(
                        "Rapportino legato a una trasferta: data, orari e cliente/commessa aggiornano anche la trasferta.",
                        style = MaterialTheme.typography.bodySmall,
                    )
                }
                error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            }
        },
        confirmButton = { TextButton(enabled = !saving, onClick = ::submit) { Text("Salva") } },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Annulla") } },
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SimpleDropdown(
    label: String,
    options: List<Pair<Long, String>>,
    selectedId: Long?,
    onSelect: (Long?) -> Unit,
) {
    var expanded by remember { mutableStateOf(false) }
    ExposedDropdownMenuBox(expanded = expanded, onExpandedChange = { expanded = it }) {
        OutlinedTextField(
            value = options.firstOrNull { it.first == selectedId }?.second ?: "",
            onValueChange = {},
            readOnly = true,
            label = { Text(label) },
            placeholder = { Text("—") },
            trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded) },
            singleLine = true,
            modifier = Modifier.fillMaxWidth().menuAnchor(MenuAnchorType.PrimaryNotEditable),
        )
        ExposedDropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
            DropdownMenuItem(
                text = { Text("— Nessuno —") },
                onClick = {
                    onSelect(null)
                    expanded = false
                },
            )
            options.forEach { (id, name) ->
                DropdownMenuItem(
                    text = { Text(name) },
                    onClick = {
                        onSelect(id)
                        expanded = false
                    },
                )
            }
        }
    }
}
