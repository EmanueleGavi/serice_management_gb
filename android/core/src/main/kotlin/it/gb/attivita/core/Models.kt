package it.gb.attivita.core

import kotlinx.serialization.Serializable

@Serializable
data class Customer(val id: Long, val name: String, val code: String? = null)

/** Commessa / progetto, optionally linked to a customer. */
@Serializable
data class Project(
    val id: Long,
    val name: String,
    val code: String? = null,
    val customerId: Long? = null,
    val customerName: String? = null,
) {
    val displayName: String
        get() = if (customerName.isNullOrBlank()) name else "$name · $customerName"
}

@Serializable
data class ActivityType(val id: Long, val name: String)

@Serializable
data class Catalog(
    val customers: List<Customer> = emptyList(),
    val projects: List<Project> = emptyList(),
    val activityTypes: List<ActivityType> = emptyList(),
    /** True when the backend is connected to Ollama for the automatic report compilation. */
    val aiEnabled: Boolean = false,
)

@Serializable
data class Colleague(val id: Long, val name: String, val email: String)

@Serializable
data class TripRequest(
    val destination: String,
    val participantIds: List<Long> = emptyList(),
)

/** Technical report (rapportino) sent to the backend. */
@Serializable
data class ActivityRequest(
    /** ISO date, yyyy-MM-dd. */
    val workDate: String,
    val startTime: String? = null,
    val endTime: String? = null,
    val minutes: Int? = null,
    val customerId: Long? = null,
    val projectId: Long? = null,
    val activityTypeId: Long? = null,
    val location: String? = null,
    val description: String,
    val materials: String? = null,
    val billable: Boolean = true,
    /** "manual" or "voice". */
    val source: String = "manual",
    /** Set when the activity was a trip with colleagues who must confirm it. */
    val trip: TripRequest? = null,
)

@Serializable
data class Activity(
    val id: Long,
    val userId: Long? = null,
    val workDate: String,
    val startTime: String? = null,
    val endTime: String? = null,
    val minutes: Int,
    val hours: String,
    val customerId: Long? = null,
    val customerName: String? = null,
    val projectId: Long? = null,
    val projectName: String? = null,
    val activityTypeId: Long? = null,
    val activityTypeName: String? = null,
    val location: String? = null,
    val description: String,
    val materials: String? = null,
    val billable: Boolean = true,
    val source: String = "manual",
    val tripId: Long? = null,
    val tripStatus: String? = null,
)

@Serializable
data class DeleteActivityResult(val ok: Boolean = true, val tripCancelled: Boolean = false)

@Serializable
data class ActivityResult(
    val activity: Activity,
    val emailSent: Boolean = false,
    val tripId: Long? = null,
)

@Serializable
data class TripParticipant(
    val userId: Long,
    val name: String,
    val email: String,
    val role: String,
    /** pending | confirmed | rejected */
    val status: String,
    val respondedAt: String? = null,
    val note: String? = null,
)

@Serializable
data class Trip(
    val id: Long,
    val tripDate: String,
    val destination: String,
    val customerName: String? = null,
    val projectName: String? = null,
    val startTime: String? = null,
    val endTime: String? = null,
    val description: String? = null,
    /** pending | confirmed | partially_confirmed | cancelled */
    val status: String,
    val organizer: Colleague,
    val participants: List<TripParticipant> = emptyList(),
    val myStatus: String,
    val myRole: String,
)

@Serializable
data class TripResponse(
    /** "confirm" or "reject" */
    val response: String,
    val note: String? = null,
    val createActivity: Boolean = true,
)

@Serializable
data class LeaveRecord(
    val id: Long,
    val leaveType: String,
    val from: String,
    val to: String,
    val days: Double? = null,
    val hours: String? = null,
    val status: String,
    val reason: String? = null,
    val decisionNote: String? = null,
)

@Serializable
data class LeaveRequest(
    val leaveType: String,
    val from: String,
    val to: String,
    val days: Double? = null,
    val hours: String? = null,
    val reason: String? = null,
)

/** Draft produced by Ollama on the backend from the voice transcript. */
@Serializable
data class ReportDraft(
    val workDate: String? = null,
    val startTime: String? = null,
    val endTime: String? = null,
    val minutes: Int? = null,
    val customerId: Long? = null,
    val projectId: Long? = null,
    val activityTypeId: Long? = null,
    val location: String? = null,
    val description: String = "",
    val materials: String? = null,
    val billable: Boolean? = null,
    val isTrip: Boolean = false,
    val tripDestination: String? = null,
    val participants: List<Colleague> = emptyList(),
)

@Serializable
data class DraftRequest(val transcript: String)

@Serializable
data class Preferences(
    /** Reminder times as HH:mm in the user's local time zone. */
    val reminderTimes: List<String> = listOf("12:30", "17:30"),
    val weekdaysOnly: Boolean = true,
    val emailReminders: Boolean = true,
    val emailConfirmations: Boolean = true,
    val timeZone: String = "Europe/Rome",
)

@Serializable
data class Profile(
    val id: Long,
    val email: String,
    val name: String? = null,
    /** "employee" or "admin" (back office). */
    val role: String = "employee",
    val preferences: Preferences = Preferences(),
)

@Serializable
data class ApiError(val error: String)
