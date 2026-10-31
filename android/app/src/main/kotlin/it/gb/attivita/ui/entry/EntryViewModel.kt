package it.gb.attivita.ui.entry

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import it.gb.attivita.AppContainer
import it.gb.attivita.core.Durations
import it.gb.attivita.core.Job
import it.gb.attivita.core.TimeLogRequest
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.time.LocalDate

data class EntryUiState(
    val jobs: List<Job> = emptyList(),
    val loadingJobs: Boolean = true,
    val jobsError: String? = null,
    val date: LocalDate = LocalDate.now(),
    val job: Job? = null,
    val hours: String = "",
    val description: String = "",
    val billable: Boolean = true,
    val transcript: String? = null,
    val voiceHint: String? = null,
    val fromVoice: Boolean = false,
    val submitting: Boolean = false,
    val hoursError: String? = null,
    val jobError: String? = null,
    val descriptionError: String? = null,
)

sealed interface EntryEvent {
    data class Message(val text: String) : EntryEvent
}

class EntryViewModel(private val container: AppContainer) : ViewModel() {
    private val _state = MutableStateFlow(EntryUiState())
    val state: StateFlow<EntryUiState> = _state.asStateFlow()

    private val _events = MutableStateFlow<EntryEvent?>(null)
    val events: StateFlow<EntryEvent?> = _events.asStateFlow()

    init {
        loadJobs()
    }

    fun loadJobs() {
        _state.update { it.copy(loadingJobs = true, jobsError = null) }
        viewModelScope.launch {
            try {
                val jobs = container.api.jobs().sortedBy { it.displayName.lowercase() }
                _state.update { it.copy(jobs = jobs, loadingJobs = false) }
            } catch (e: Exception) {
                _state.update { it.copy(loadingJobs = false, jobsError = e.message ?: "Impossibile caricare i progetti") }
            }
        }
    }

    fun onDate(date: LocalDate) = _state.update { it.copy(date = date) }
    fun onJob(job: Job) = _state.update { it.copy(job = job, jobError = null) }
    fun onHours(value: String) = _state.update { it.copy(hours = value, hoursError = null) }
    fun onDescription(value: String) = _state.update { it.copy(description = value, descriptionError = null) }
    fun onBillable(value: Boolean) = _state.update { it.copy(billable = value) }

    /** Fills the form with what the parser recognised in the dictated sentence. */
    fun onVoiceResult(transcript: String) {
        val parsed = container.parser.parse(transcript, _state.value.jobs)
        _state.update { s ->
            s.copy(
                transcript = parsed.transcript,
                fromVoice = true,
                date = parsed.date ?: s.date,
                job = parsed.job ?: s.job,
                hours = parsed.hours ?: s.hours,
                description = parsed.description ?: s.description,
                billable = parsed.billable ?: s.billable,
                hoursError = null,
                jobError = null,
                descriptionError = null,
                voiceHint = parsed.missingFields.takeIf { it.isNotEmpty() }
                    ?.let { "Non ho riconosciuto: ${it.joinToString(", ")}. Completa i campi a mano o ripeti." }
                    ?: "Controlla i dati e premi Invia.",
            )
        }
    }

    fun onVoiceError(message: String) = emit(message)

    fun submit() {
        val s = _state.value
        val minutes = Durations.parse(s.hours)
        val hoursError = when {
            minutes == null -> "Formato ore non valido (es. 3:30 o 3,5)"
            minutes <= 0 || minutes > 24 * 60 -> "Le ore devono essere tra 0:01 e 24:00"
            else -> null
        }
        val jobError = if (s.job == null) "Seleziona il progetto/attività" else null
        val descriptionError = if (s.description.isBlank()) "Inserisci una descrizione" else null
        val dateError = s.date.isAfter(LocalDate.now())
        if (hoursError != null || jobError != null || descriptionError != null || dateError) {
            _state.update { it.copy(hoursError = hoursError, jobError = jobError, descriptionError = descriptionError) }
            if (dateError) emit("Non puoi inserire attività in date future")
            return
        }

        _state.update { it.copy(submitting = true) }
        viewModelScope.launch {
            try {
                val result = container.api.submitTimeLog(
                    TimeLogRequest(
                        workDate = s.date.toString(),
                        jobId = s.job!!.jobId,
                        hours = Durations.format(minutes!!),
                        description = s.description.trim(),
                        billable = s.billable,
                        source = if (s.fromVoice) "voice" else "manual",
                    ),
                )
                // Keep date and job: often several entries are logged for the same day/project.
                _state.update {
                    it.copy(
                        submitting = false,
                        hours = "",
                        description = "",
                        transcript = null,
                        voiceHint = null,
                        fromVoice = false,
                    )
                }
                emit(
                    "Attività inviata a Zoho People" +
                        if (result.emailSent) ". Riceverai una conferma via email." else ".",
                )
            } catch (e: Exception) {
                _state.update { it.copy(submitting = false) }
                emit("Invio non riuscito: ${e.message}")
            }
        }
    }

    fun eventHandled() {
        _events.value = null
    }

    private fun emit(text: String) {
        _events.value = EntryEvent.Message(text)
    }
}
