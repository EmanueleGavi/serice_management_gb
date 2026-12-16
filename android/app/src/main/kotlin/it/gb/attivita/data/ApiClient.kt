package it.gb.attivita.data

import it.gb.attivita.core.Activity
import it.gb.attivita.core.ActivityRequest
import it.gb.attivita.core.ActivityResult
import it.gb.attivita.core.ApiError
import it.gb.attivita.core.Catalog
import it.gb.attivita.core.Colleague
import it.gb.attivita.core.DeleteActivityResult
import it.gb.attivita.core.DraftRequest
import it.gb.attivita.core.LeaveRecord
import it.gb.attivita.core.LeaveRequest
import it.gb.attivita.core.Preferences
import it.gb.attivita.core.Profile
import it.gb.attivita.core.ReportDraft
import it.gb.attivita.core.Trip
import it.gb.attivita.core.TripResponse
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.time.LocalDate
import java.util.concurrent.TimeUnit

/** Typed client of the GB Attività backend. Every call carries the Microsoft access token. */
class ApiClient(
    baseUrl: String,
    private val tokenProvider: suspend () -> String,
) {
    private val base = baseUrl.trimEnd('/')
    private val json = Json {
        ignoreUnknownKeys = true
        encodeDefaults = true
        explicitNulls = false
    }
    private val http = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .writeTimeout(30, TimeUnit.SECONDS)
        .build()
    /** The Ollama draft can take up to a minute on the backend. */
    private val slowHttp = http.newBuilder().readTimeout(90, TimeUnit.SECONDS).build()

    suspend fun profile(): Profile = get("/api/me")

    suspend fun updatePreferences(preferences: Preferences): Preferences =
        request("PUT", "/api/me/preferences", json.encodeToString(preferences))

    suspend fun catalog(): Catalog = get("/api/catalog")

    suspend fun colleagues(query: String): List<Colleague> =
        get("/api/users", mapOf("q" to query))

    suspend fun draftReport(transcript: String): ReportDraft =
        request("POST", "/api/reports/draft", json.encodeToString(DraftRequest(transcript)), slow = true)

    suspend fun createActivity(request: ActivityRequest): ActivityResult =
        request("POST", "/api/activities", json.encodeToString(request))

    suspend fun updateActivity(id: Long, request: ActivityRequest): ActivityResult =
        request("PUT", "/api/activities/$id", json.encodeToString(request))

    suspend fun deleteActivity(id: Long): DeleteActivityResult =
        request("DELETE", "/api/activities/$id", null)

    suspend fun activities(from: LocalDate, to: LocalDate): List<Activity> =
        get("/api/activities", mapOf("from" to from.toString(), "to" to to.toString()))

    suspend fun trips(pendingOnly: Boolean = false): List<Trip> =
        get("/api/trips", mapOf("scope" to if (pendingOnly) "pending" else "all"))

    suspend fun respondToTrip(id: Long, response: TripResponse): Trip =
        request("POST", "/api/trips/$id/respond", json.encodeToString(response))

    suspend fun cancelTrip(id: Long): Trip =
        request("POST", "/api/trips/$id/cancel", null)

    suspend fun leaves(from: LocalDate, to: LocalDate): List<LeaveRecord> =
        get("/api/leaves", mapOf("from" to from.toString(), "to" to to.toString()))

    suspend fun createLeave(request: LeaveRequest) {
        request<LeaveCreated>("POST", "/api/leaves", json.encodeToString(request))
    }

    @kotlinx.serialization.Serializable
    private data class LeaveCreated(val id: Long)

    private suspend inline fun <reified T> get(path: String, query: Map<String, String> = emptyMap()): T =
        request("GET", path, null, query)

    private suspend inline fun <reified T> request(
        method: String,
        path: String,
        body: String?,
        query: Map<String, String> = emptyMap(),
        slow: Boolean = false,
    ): T = withContext(Dispatchers.IO) {
        val url = (base + path).toHttpUrl().newBuilder()
            .apply { query.forEach { (k, v) -> addQueryParameter(k, v) } }
            .build()
        val request = Request.Builder()
            .url(url)
            .header("Authorization", "Bearer ${tokenProvider()}")
            .header("Accept", "application/json")
            .method(method, (body ?: if (method == "GET" || method == "DELETE") null else "{}")?.toRequestBody(JSON_MEDIA_TYPE))
            .build()
        val response = try {
            (if (slow) slowHttp else http).newCall(request).execute()
        } catch (e: IOException) {
            throw IOException("Server non raggiungibile. Controlla la connessione.", e)
        }
        response.use { res ->
            val text = res.body?.string().orEmpty()
            if (!res.isSuccessful) {
                val message = runCatching { json.decodeFromString<ApiError>(text).error }.getOrNull()
                throw IOException(message ?: "Errore del server (${res.code})")
            }
            json.decodeFromString<T>(text)
        }
    }

    private companion object {
        val JSON_MEDIA_TYPE = "application/json; charset=utf-8".toMediaType()
    }
}
