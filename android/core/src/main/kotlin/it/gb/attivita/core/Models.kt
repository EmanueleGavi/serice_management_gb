package it.gb.attivita.core

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/** A Zoho People time-tracker job (and the project/client it belongs to). */
@Serializable
data class Job(
    val jobId: String,
    val jobName: String,
    val projectName: String? = null,
    val clientName: String? = null,
) {
    val displayName: String
        get() = if (projectName.isNullOrBlank()) jobName else "$projectName · $jobName"
}

/** Payload sent to the backend to create a time log on Zoho People. */
@Serializable
data class TimeLogRequest(
    /** ISO date, yyyy-MM-dd. */
    val workDate: String,
    val jobId: String,
    /** Duration as HH:mm. */
    val hours: String,
    val description: String,
    val billable: Boolean = true,
    /** "manual" or "voice": kept for the submission history. */
    val source: String = "manual",
)

@Serializable
data class TimeLog(
    val id: String,
    val workDate: String,
    val jobName: String? = null,
    val projectName: String? = null,
    val hours: String,
    val description: String? = null,
    val billable: Boolean = true,
    val approvalStatus: String? = null,
)

@Serializable
data class LeaveRecord(
    val id: String,
    val leaveType: String,
    val from: String,
    val to: String,
    val days: Double? = null,
    val hours: String? = null,
    val status: String,
    val reason: String? = null,
)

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
    val email: String,
    val name: String? = null,
    @SerialName("zohoEmployeeId") val zohoEmployeeId: String? = null,
    val preferences: Preferences = Preferences(),
)

@Serializable
data class TimeLogResult(
    val id: String,
    val message: String? = null,
    val emailSent: Boolean = false,
)

@Serializable
data class ApiError(val error: String, val details: String? = null)
