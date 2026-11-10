package it.gb.attivita.ui.history

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import it.gb.attivita.core.Durations
import it.gb.attivita.core.LeaveRequest
import java.time.LocalDate
import java.time.format.DateTimeFormatter

private val inputFormat = DateTimeFormatter.ofPattern("dd/MM/yyyy")
private val leaveTypes = listOf("Ferie", "Permesso", "ROL", "Malattia")

/** Simple form for a leave/permit request; approval happens in the back office (status in the database). */
@Composable
fun LeaveRequestDialog(saving: Boolean, onSubmit: (LeaveRequest) -> Unit, onDismiss: () -> Unit) {
    var type by remember { mutableStateOf(leaveTypes.first()) }
    var from by remember { mutableStateOf(LocalDate.now().format(inputFormat)) }
    var to by remember { mutableStateOf(LocalDate.now().format(inputFormat)) }
    var hours by remember { mutableStateOf("") }
    var reason by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }

    fun parse(s: String) = runCatching { LocalDate.parse(s.trim(), inputFormat) }.getOrNull()

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Richiesta ferie / permesso") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    leaveTypes.forEach { t -> FilterChip(selected = type == t, onClick = { type = t }, label = { Text(t) }) }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(from, { from = it }, label = { Text("Dal") }, singleLine = true, modifier = Modifier.weight(1f))
                    OutlinedTextField(to, { to = it }, label = { Text("Al") }, singleLine = true, modifier = Modifier.weight(1f))
                }
                OutlinedTextField(
                    hours,
                    { hours = it },
                    label = { Text("Ore (solo permessi, es. 2:00)") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(reason, { reason = it }, label = { Text("Motivo (facoltativo)") }, modifier = Modifier.fillMaxWidth())
                error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            }
        },
        confirmButton = {
            TextButton(enabled = !saving, onClick = {
                val f = parse(from)
                val t = parse(to)
                val h = hours.takeIf { it.isNotBlank() }?.let { Durations.parse(it) }
                error = when {
                    f == null || t == null -> "Date nel formato gg/mm/aaaa"
                    t!!.isBefore(f!!) -> "La data di fine precede quella di inizio"
                    hours.isNotBlank() && h == null -> "Ore non valide"
                    else -> null
                }
                if (error == null && f != null && t != null) {
                    onSubmit(
                        LeaveRequest(
                            leaveType = type,
                            from = f.toString(),
                            to = t.toString(),
                            hours = h?.let(Durations::format),
                            days = if (h == null) workingDays(f, t).toDouble() else null,
                            reason = reason.trim().ifBlank { null },
                        ),
                    )
                }
            }) { Text("Invia") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Annulla") } },
    )
}

/** Monday-Friday days in the interval (holidays are handled in the back office). */
private fun workingDays(from: LocalDate, to: LocalDate): Int =
    generateSequence(from) { it.plusDays(1) }
        .takeWhile { !it.isAfter(to) }
        .count { it.dayOfWeek.value <= 5 }
