package it.gb.attivita.ui.entry

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import it.gb.attivita.AppContainer
import it.gb.attivita.core.ActivityRequest
import it.gb.attivita.core.ActivityType
import it.gb.attivita.core.Catalog
import it.gb.attivita.core.Colleague
import it.gb.attivita.core.Customer
import it.gb.attivita.core.Durations
import it.gb.attivita.core.Project
import it.gb.attivita.core.ReportDraft
import it.gb.attivita.core.TripRequest
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.time.LocalDate

data class EntryUiState(
    val catalog: Catalog = Catalog(),
    val loadingCatalog: Boolean = true,
    val catalogError: String? = null,

    val date: LocalDate = LocalDate.now(),
    val startTime: String = "",
    val endTime: String = "",
    /** Used when start/end are not given: "3:30" or "3,5". */
    val duration: String = "",
    val customer: Customer? = null,
    val project: Project? = null,
    val activityType: ActivityType? = null,
    val location: String = "",
    val description: String = "",
    val materials: String = "",
    val billable: Boolean = true,

    val isTrip: Boolean = false,
    val tripDestination: String = "",
    val participants: List<Colleague> = emptyList(),
    val colleagueResults: List<Colleague> = emptyList(),
    val searchingColleagues: Boolean = false,

    val transcript: String? = null,
    val drafting: Boolean = false,
    val voiceHint: String? = null,
    val fromVoice: Boolean = false,
    val submitting: Boolean = false,
    val errors: Map<String, String> = emptyMap(),
) {
    /** Minutes worked, from start/end when both present, otherwise from the duration field. */
    val minutes: Int?
        get() = if (startTime.isNotBlank() && endTime.isNotBlank()) Durations.between(startTime, endTime)
        else Durations.parse(duration)

    val projectsForCustomer: List<Project>
        get() = customer?.let { c -> catalog.projects.filter { it.customerId == null || it.customerId == c.id } }
            ?: catalog.projects
}

object Field {
    const val TIME = "time"
    const val DESCRIPTION = "description"
    const val DESTINATION = "destination"
}

class EntryViewModel(private val container: AppContainer) : ViewModel() {
    private val _state = MutableStateFlow(EntryUiState())
    val state: StateFlow<EntryUiState> = _state.asStateFlow()

    private val _messages = MutableStateFlow<String?>(null)
    val messages: StateFlow<String?> = _messages.asStateFlow()

    private var colleagueSearch: Job? = null

    init {
        loadCatalog()
    }

    fun loadCatalog() {
        _state.update { it.copy(loadingCatalog = true, catalogError = null) }
        viewModelScope.launch {
            try {
                val catalog = container.api.catalog()
                _state.update { it.copy(catalog = catalog, loadingCatalog = false) }
            } catch (e: Exception) {
                _state.update { it.copy(loadingCatalog = false, catalogError = e.message ?: "Impossibile caricare clienti e commesse") }
            }
        }
    }

    // ---------------------------------------------------------------- field updates

    private fun edit(block: (EntryUiState) -> EntryUiState) = _state.update { block(it).copy(errors = emptyMap()) }

    fun onDate(v: LocalDate) = edit { it.copy(date = v) }
    fun onStartTime(v: String) = edit { it.copy(startTime = v) }
    fun onEndTime(v: String) = edit { it.copy(endTime = v) }
    fun onDuration(v: String) = edit { it.copy(duration = v) }
    fun onLocation(v: String) = edit { it.copy(location = v) }
    fun onDescription(v: String) = edit { it.copy(description = v) }
    fun onMaterials(v: String) = edit { it.copy(materials = v) }
    fun onBillable(v: Boolean) = edit { it.copy(billable = v) }
    fun onActivityType(v: ActivityType?) = edit { it.copy(activityType = v) }
    fun onTrip(v: Boolean) = edit { it.copy(isTrip = v, tripDestination = it.tripDestination.ifBlank { it.location }) }
    fun onTripDestination(v: String) = edit { it.copy(tripDestination = v) }

    fun onCustomer(v: Customer?) = edit { s ->
        // Keep the project only if it belongs to the newly selected customer.
        val project = s.project?.takeIf { v == null || it.customerId == null || it.customerId == v.id }
        s.copy(customer = v, project = project)
    }

    fun onProject(v: Project?) = edit { s ->
        val customer = v?.customerId?.let { id -> s.catalog.customers.firstOrNull { it.id == id } } ?: s.customer
        s.copy(project = v, customer = customer)
    }

    fun addParticipant(c: Colleague) = edit { s ->
        if (s.participants.any { it.id == c.id }) s else s.copy(participants = s.participants + c)
    }

    fun removeParticipant(c: Colleague) = edit { s -> s.copy(participants = s.participants.filterNot { it.id == c.id }) }

    fun searchColleagues(query: String) {
        colleagueSearch?.cancel()
        colleagueSearch = viewModelScope.launch {
            delay(250)
            _state.update { it.copy(searchingColleagues = true) }
            val result = runCatching { container.api.colleagues(query) }
            _state.update {
                it.copy(searchingColleagues = false, colleagueResults = result.getOrDefault(it.colleagueResults))
            }
            result.exceptionOrNull()?.let { _messages.value = "Ricerca colleghi non riuscita: ${it.message}" }
        }
    }

    // ---------------------------------------------------------------- voice

    /**
     * The transcript is sent to the backend, which asks Ollama to fill the technical report.
     * If Ollama is not configured or not reachable, the on-device parser is used instead.
     */
    fun onVoiceResult(transcript: String) {
        _state.update { it.copy(transcript = transcript, drafting = true, voiceHint = null, fromVoice = true) }
        viewModelScope.launch {
            val s = _state.value
            if (s.catalog.aiEnabled) {
                try {
                    val draft = container.api.draftReport(transcript)
                    applyDraft(draft)
                    return@launch
                } catch (e: Exception) {
                    applyLocalParse(transcript, "Compilazione automatica non disponibile (${e.message}); usato il riconoscimento base.")
                    return@launch
                }
            }
            applyLocalParse(transcript, null)
        }
    }

    private fun applyDraft(d: ReportDraft) {
        _state.update { s ->
            val c = s.catalog
            val project = d.projectId?.let { id -> c.projects.firstOrNull { it.id == id } } ?: s.project
            val customer = d.customerId?.let { id -> c.customers.firstOrNull { it.id == id } }
                ?: project?.customerId?.let { id -> c.customers.firstOrNull { it.id == id } }
                ?: s.customer
            val hasTimes = d.startTime != null && d.endTime != null
            val missing = buildList {
                if (d.minutes == null && !hasTimes) add("ore")
                if (customer == null) add("cliente")
                if (d.description.isBlank()) add("descrizione")
            }
            s.copy(
                drafting = false,
                date = d.workDate?.let { runCatching { LocalDate.parse(it) }.getOrNull() } ?: s.date,
                startTime = d.startTime ?: s.startTime,
                endTime = d.endTime ?: s.endTime,
                duration = if (!hasTimes && d.minutes != null) Durations.format(d.minutes!!) else s.duration,
                customer = customer,
                project = project,
                activityType = d.activityTypeId?.let { id -> c.activityTypes.firstOrNull { it.id == id } } ?: s.activityType,
                location = d.location ?: s.location,
                description = d.description.ifBlank { s.description },
                materials = d.materials ?: s.materials,
                billable = d.billable ?: s.billable,
                isTrip = d.isTrip || s.isTrip,
                tripDestination = d.tripDestination ?: s.tripDestination,
                participants = (s.participants + d.participants).distinctBy { it.id },
                voiceHint = if (missing.isEmpty()) "Rapportino compilato con l'assistente. Controlla i dati e premi Salva."
                else "Compilato con l'assistente; mancano: ${missing.joinToString(", ")}.",
                errors = emptyMap(),
            )
        }
    }

    private fun applyLocalParse(transcript: String, prefix: String?) {
        val parsed = container.parser.parse(transcript, _state.value.catalog.projects)
        _state.update { s ->
            val project = parsed.project ?: s.project
            val customer = project?.customerId?.let { id -> s.catalog.customers.firstOrNull { it.id == id } } ?: s.customer
            val missing = parsed.missingFields
            s.copy(
                drafting = false,
                date = parsed.date ?: s.date,
                duration = parsed.hours ?: s.duration,
                project = project,
                customer = customer,
                description = parsed.description ?: s.description,
                billable = parsed.billable ?: s.billable,
                voiceHint = listOfNotNull(
                    prefix,
                    if (missing.isEmpty()) "Controlla i dati e premi Salva."
                    else "Non ho riconosciuto: ${missing.joinToString(", ")}. Completa i campi a mano.",
                ).joinToString(" "),
                errors = emptyMap(),
            )
        }
    }

    fun onVoiceError(message: String) {
        _messages.value = message
    }

    // ---------------------------------------------------------------- submit

    fun submit() {
        val s = _state.value
        val errors = buildMap {
            val start = s.startTime.takeIf { it.isNotBlank() }?.let(Durations::clock)
            val end = s.endTime.takeIf { it.isNotBlank() }?.let(Durations::clock)
            when {
                s.startTime.isNotBlank() && start == null -> put(Field.TIME, "Ora di inizio non valida (es. 9:00)")
                s.endTime.isNotBlank() && end == null -> put(Field.TIME, "Ora di fine non valida (es. 17:30)")
                start != null && end != null && Durations.between(start, end) == null ->
                    put(Field.TIME, "L'ora di fine deve seguire quella di inizio")
                s.minutes == null || s.minutes!! <= 0 || s.minutes!! > 24 * 60 ->
                    put(Field.TIME, "Indica orario di inizio e fine oppure la durata (es. 3:30)")
            }
            if (s.description.isBlank()) put(Field.DESCRIPTION, "Inserisci la descrizione dell'intervento")
            if (s.isTrip && s.tripDestination.isBlank()) put(Field.DESTINATION, "Indica la destinazione della trasferta")
        }
        if (s.date.isAfter(LocalDate.now())) {
            _messages.value = "Non puoi inserire attività in date future"
            return
        }
        if (errors.isNotEmpty()) {
            _state.update { it.copy(errors = errors) }
            return
        }

        val hasTimes = s.startTime.isNotBlank() && s.endTime.isNotBlank()
        val request = ActivityRequest(
            workDate = s.date.toString(),
            startTime = if (hasTimes) Durations.clock(s.startTime) else null,
            endTime = if (hasTimes) Durations.clock(s.endTime) else null,
            minutes = s.minutes,
            customerId = s.customer?.id,
            projectId = s.project?.id,
            activityTypeId = s.activityType?.id,
            location = s.location.trim().ifBlank { null },
            description = s.description.trim(),
            materials = s.materials.trim().ifBlank { null },
            billable = s.billable,
            source = if (s.fromVoice) "voice" else "manual",
            trip = if (s.isTrip) TripRequest(s.tripDestination.trim(), s.participants.map { it.id }) else null,
        )

        _state.update { it.copy(submitting = true) }
        viewModelScope.launch {
            try {
                val result = container.api.createActivity(request)
                // Keep date, customer and project: often several reports are logged for the same day/customer.
                _state.update {
                    it.copy(
                        submitting = false,
                        startTime = "",
                        endTime = "",
                        duration = "",
                        description = "",
                        materials = "",
                        isTrip = false,
                        tripDestination = "",
                        participants = emptyList(),
                        transcript = null,
                        voiceHint = null,
                        fromVoice = false,
                    )
                }
                _messages.value = buildString {
                    append("Rapportino salvato")
                    if (s.isTrip && s.participants.isNotEmpty()) {
                        append(". Richiesta di conferma inviata a ${s.participants.size} collega/i")
                    }
                    if (result.emailSent) append(". Riceverai una conferma via email")
                    append(".")
                }
            } catch (e: Exception) {
                _state.update { it.copy(submitting = false) }
                _messages.value = "Salvataggio non riuscito: ${e.message}"
            }
        }
    }

    fun messageShown() {
        _messages.value = null
    }
}
