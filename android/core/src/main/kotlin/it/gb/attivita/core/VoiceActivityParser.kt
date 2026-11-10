package it.gb.attivita.core

import java.text.Normalizer
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.temporal.TemporalAdjusters

/** Result of interpreting a spoken (or typed) sentence describing a work activity. */
data class ParsedActivity(
    val transcript: String,
    val date: LocalDate? = null,
    val minutes: Int? = null,
    val project: Project? = null,
    val projectScore: Double = 0.0,
    val billable: Boolean? = null,
    val description: String? = null,
) {
    /** Duration formatted as HH:mm. */
    val hours: String? get() = minutes?.let { Durations.format(it) }

    /** Fields that could not be recognised and must be completed by the user. */
    val missingFields: List<String>
        get() = buildList {
            if (minutes == null) add("ore")
            if (project == null) add("commessa")
            if (description.isNullOrBlank()) add("descrizione")
        }
}

object Durations {
    fun format(minutes: Int): String = "%02d:%02d".format(minutes / 60, minutes % 60)

    /** Normalises a clock time ("9", "9.30", "09:30") to "HH:mm", or null when invalid. */
    fun clock(text: String): String? {
        val m = Regex("""^(\d{1,2})(?:[:.](\d{2}))?$""").matchEntire(text.trim()) ?: return null
        val h = m.groupValues[1].toInt()
        val min = m.groupValues[2].toIntOrNull() ?: 0
        return if (h in 0..23 && min in 0..59) "%02d:%02d".format(h, min) else null
    }

    /** Minutes between two "HH:mm" times, or null when the end is not after the start. */
    fun between(start: String, end: String): Int? {
        val s = clock(start) ?: return null
        val e = clock(end) ?: return null
        val diff = e.substring(0, 2).toInt() * 60 + e.substring(3).toInt() - (s.substring(0, 2).toInt() * 60 + s.substring(3).toInt())
        return diff.takeIf { it > 0 }
    }

    /** Parses "HH:mm", "H.mm", "H,5" or plain hours; returns minutes or null. */
    fun parse(text: String): Int? {
        val t = text.trim()
        Regex("""^(\d{1,2})[:.](\d{2})$""").matchEntire(t)?.let {
            val h = it.groupValues[1].toInt()
            val m = it.groupValues[2].toInt()
            return if (m < 60) h * 60 + m else null
        }
        Regex("""^(\d{1,2})(?:,(\d+))?$""").matchEntire(t)?.let {
            val h = it.groupValues[1].toInt()
            val frac = it.groupValues[2].takeIf { f -> f.isNotEmpty() }?.let { f -> "0.$f".toDouble() } ?: 0.0
            return h * 60 + Math.round(frac * 60).toInt()
        }
        return null
    }
}

/**
 * Offline fallback used when Ollama is not configured or not reachable.
 * Rule-based Italian parser that turns sentences such as
 * "Ieri 3 ore e mezza sul progetto Alfa, sviluppo login, non fatturabile"
 * into the fields of a technical report.
 *
 * It runs fully on device so it works offline and does not send voice data anywhere.
 */
class VoiceActivityParser(
    private val today: () -> LocalDate = { LocalDate.now() },
) {

    fun parse(transcript: String, projects: List<Project> = emptyList()): ParsedActivity {
        val original = Normalizer.normalize(transcript.trim(), Normalizer.Form.NFC)
        val text = normalize(original)
        val consumed = mutableListOf<IntRange>()

        val date = findDate(text, consumed)
        val minutes = findDuration(text, consumed)
        val billable = findBillable(text, consumed)
        val (project, score) = matchProject(text, projects)
        val description = findDescription(original, text, consumed)

        return ParsedActivity(
            transcript = original,
            date = date,
            minutes = minutes?.takeIf { it in 1..(24 * 60) },
            project = project,
            projectScore = score,
            billable = billable,
            description = description,
        )
    }

    // ---------------------------------------------------------------- normalisation

    /** Lower-cases, strips accents and unifies apostrophes while keeping the same length. */
    internal fun normalize(s: String): String = buildString(s.length) {
        for (c in s) {
            val base = Normalizer.normalize(c.toString(), Normalizer.Form.NFD)[0]
            append(
                when (base) {
                    '’', '‘', '`', '´' -> '\''
                    else -> base.lowercaseChar()
                },
            )
        }
    }

    // ---------------------------------------------------------------- numbers

    private val numberWords: Map<String, Int> by lazy {
        val units = listOf("zero", "uno", "due", "tre", "quattro", "cinque", "sei", "sette", "otto", "nove")
        val teens = listOf(
            "dieci", "undici", "dodici", "tredici", "quattordici",
            "quindici", "sedici", "diciassette", "diciotto", "diciannove",
        )
        val tens = listOf("venti" to 20, "trenta" to 30, "quaranta" to 40, "cinquanta" to 50)
        val map = mutableMapOf<String, Int>()
        units.forEachIndexed { i, w -> map[w] = i }
        teens.forEachIndexed { i, w -> map[w] = 10 + i }
        for ((word, value) in tens) {
            map[word] = value
            for (u in 1..9) {
                val unit = units[u]
                // "ventuno", "ventotto": the final vowel of the tens word is dropped.
                val compound = if (u == 1 || u == 8) word.dropLast(1) + unit else word + unit
                map[compound] = value + u
            }
        }
        map["un"] = 1
        map["una"] = 1
        map["primo"] = 1
        map
    }

    private val numberPattern: String by lazy {
        val words = numberWords.keys.sortedByDescending { it.length }.joinToString("|")
        """(?:\d+(?:[.,]\d+)?|$words)"""
    }

    private fun toNumber(token: String): Double? =
        numberWords[token]?.toDouble() ?: token.replace(',', '.').toDoubleOrNull()

    // ---------------------------------------------------------------- date

    private val weekdays = mapOf(
        "lunedi" to DayOfWeek.MONDAY,
        "martedi" to DayOfWeek.TUESDAY,
        "mercoledi" to DayOfWeek.WEDNESDAY,
        "giovedi" to DayOfWeek.THURSDAY,
        "venerdi" to DayOfWeek.FRIDAY,
        "sabato" to DayOfWeek.SATURDAY,
        "domenica" to DayOfWeek.SUNDAY,
    )

    private val months = listOf(
        "gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno",
        "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre",
    )

    private fun findDate(text: String, consumed: MutableList<IntRange>): LocalDate? {
        val now = today()

        Regex("""\b(?:l'\s*|l\s+)?altro\s*ieri\b|\bavantieri\b""").find(text)?.let {
            consumed += it.range
            return now.minusDays(2)
        }
        Regex("""\bieri\b""").find(text)?.let {
            consumed += it.range
            return now.minusDays(1)
        }
        Regex("""\boggi\b""").find(text)?.let {
            consumed += it.range
            return now
        }

        // "15 ottobre", "il primo marzo 2026"
        val monthAlt = months.joinToString("|")
        Regex("""\b(?:il\s+)?($numberPattern)\s+($monthAlt)(?:\s+(\d{4}))?\b""").find(text)?.let { m ->
            val day = toNumber(m.groupValues[1])?.toInt()
            val month = months.indexOf(m.groupValues[2]) + 1
            val year = m.groupValues[3].toIntOrNull()
            if (day != null) {
                safeDate(year ?: now.year, month, day)?.let { d ->
                    consumed += m.range
                    return if (year == null && d.isAfter(now)) d.minusYears(1) else d
                }
            }
        }

        // "15/10", "15-10-2026"
        Regex("""\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b""").find(text)?.let { m ->
            val day = m.groupValues[1].toInt()
            val month = m.groupValues[2].toInt()
            val year = m.groupValues[3].toIntOrNull()?.let { if (it < 100) 2000 + it else it }
            safeDate(year ?: now.year, month, day)?.let { d ->
                consumed += m.range
                return if (year == null && d.isAfter(now)) d.minusYears(1) else d
            }
        }

        // "lunedì", "venerdì scorso": the most recent such day (today included).
        val dayAlt = weekdays.keys.joinToString("|")
        Regex("""\b(?:(?:lo\s+)?scors[oa]\s+)?($dayAlt)(?:\s+scors[oa])?\b""").find(text)?.let { m ->
            consumed += m.range
            return now.with(TemporalAdjusters.previousOrSame(weekdays.getValue(m.groupValues[1])))
        }
        return null
    }

    private fun safeDate(year: Int, month: Int, day: Int): LocalDate? =
        runCatching { LocalDate.of(year, month, day) }.getOrNull()

    // ---------------------------------------------------------------- duration

    private fun findDuration(text: String, consumed: MutableList<IntRange>): Int? {
        // "dalle 9 alle 12:30", "dalle 14.00 alle 18"
        val clock = """(\d{1,2})(?:[:.](\d{2}))?"""
        Regex("""\bdall[e']\s*$clock\s+all[e']\s*$clock\b""").find(text)?.let { m ->
            val start = m.groupValues[1].toInt() * 60 + (m.groupValues[2].toIntOrNull() ?: 0)
            val end = m.groupValues[3].toInt() * 60 + (m.groupValues[4].toIntOrNull() ?: 0)
            if (end > start) {
                consumed += m.range
                return end - start
            }
        }

        // "3 ore e mezza", "un'ora e un quarto", "2 ore e 30 minuti", "1,5 ore", "4h"
        val hours = Regex(
            """\b($numberPattern)\s*'?\s*(?:ore|ora|h)\b""" +
                """(?:\s+e\s+(?:(mezz[ao])|(un\s+quarto)|(tre\s+quarti)|($numberPattern)(?:\s+(?:minuti|min)\b)?))?""",
        )
        hours.find(text)?.let { m ->
            val h = toNumber(m.groupValues[1]) ?: return@let
            var minutes = Math.round(h * 60).toInt()
            minutes += when {
                m.groupValues[2].isNotEmpty() -> 30
                m.groupValues[3].isNotEmpty() -> 15
                m.groupValues[4].isNotEmpty() -> 45
                m.groupValues[5].isNotEmpty() -> toNumber(m.groupValues[5])?.toInt()?.takeIf { it < 60 } ?: 0
                else -> 0
            }
            consumed += m.range
            return minutes
        }

        Regex("""\bmezz\s*'?\s*ora\b""").find(text)?.let {
            consumed += it.range
            return 30
        }
        Regex("""\btre\s+quarti\s+d\s*'?\s*ora\b""").find(text)?.let {
            consumed += it.range
            return 45
        }
        Regex("""\bun\s+quarto\s+d\s*'?\s*ora\b""").find(text)?.let {
            consumed += it.range
            return 15
        }
        Regex("""\b($numberPattern)\s+(?:minuti|min)\b""").find(text)?.let { m ->
            val n = toNumber(m.groupValues[1])?.toInt() ?: return@let
            consumed += m.range
            return n
        }
        return null
    }

    // ---------------------------------------------------------------- billable

    private fun findBillable(text: String, consumed: MutableList<IntRange>): Boolean? {
        Regex("""\bnon\s+(?:fatturabil[ei]|billable|da\s+fatturare)\b""").find(text)?.let {
            consumed += it.range
            return false
        }
        Regex("""\b(?:fatturabil[ei]|billable|da\s+fatturare)\b""").find(text)?.let {
            consumed += it.range
            return true
        }
        return null
    }

    // ---------------------------------------------------------------- project matching

    private val stopWords = setOf(
        "il", "lo", "la", "le", "gli", "di", "del", "della", "dei", "per", "con", "sul", "sulla",
        "the", "and", "srl", "spa", "progetto", "commessa", "attivita", "cliente",
    )

    private fun tokens(s: String): List<String> =
        normalize(s).split(Regex("""[^a-z0-9]+""")).filter { it.length >= 2 && it !in stopWords }

    /** 1.0 when the whole phrase is contained, otherwise the share of its tokens that are (fuzzily) present. */
    private fun phraseScore(phrase: String?, text: String, textTokens: List<String>): Double {
        if (phrase.isNullOrBlank()) return 0.0
        val normalized = normalize(phrase).trim()
        if (normalized.length >= 3 && Regex("""\b${Regex.escape(normalized)}\b""").containsMatchIn(text)) return 1.0
        val phraseTokens = tokens(phrase)
        if (phraseTokens.isEmpty()) return 0.0
        val hits = phraseTokens.count { pt -> textTokens.any { tt -> tokenMatches(pt, tt) } }
        return hits.toDouble() / phraseTokens.size
    }

    private fun tokenMatches(a: String, b: String): Boolean = when {
        a == b -> true
        a.length >= 5 && b.length >= 5 -> levenshtein(a, b) <= 1 || a.startsWith(b) || b.startsWith(a)
        else -> false
    }

    /** Best project (commessa) mentioned in the text, by project name and customer name. */
    internal fun matchProject(text: String, projects: List<Project>): Pair<Project?, Double> {
        if (projects.isEmpty()) return null to 0.0
        val textTokens = tokens(text)
        var best: Project? = null
        var bestScore = 0.0
        for (project in projects) {
            val ps = phraseScore(project.name, text, textTokens)
            val cs = phraseScore(project.customerName, text, textTokens)
            val score = maxOf(ps, 0.85 * cs) + 0.15 * minOf(ps, cs)
            if (score > bestScore) {
                best = project
                bestScore = score
            }
        }
        return if (bestScore >= MIN_MATCH_SCORE) best to minOf(bestScore, 1.0) else null to bestScore
    }

    // ---------------------------------------------------------------- description

    private fun findDescription(original: String, text: String, consumed: List<IntRange>): String? {
        Regex("""\b(?:descrizione|note|nota|dettagli)\b\s*[:,]?\s*""").find(text)?.let { m ->
            val rest = original.substring(m.range.last + 1)
            // Stop at the next consumed span that follows the keyword (e.g. a trailing "non fatturabile").
            val stop = consumed.filter { it.first > m.range.last }.minOfOrNull { it.first }
                ?.let { it - (m.range.last + 1) } ?: rest.length
            return clean(rest.substring(0, stop))
        }
        val keep = StringBuilder()
        original.forEachIndexed { i, c -> keep.append(if (consumed.any { i in it }) ' ' else c) }
        return clean(keep.toString())
    }

    private fun clean(s: String): String? {
        val edge = Regex("""^(?:[\s,.;:\-]|\b(?:e|ed|per|di|ho|lavorato)\b)+|(?:[\s,.;:\-]|\b(?:e|ed|per|di)\b)+$""", RegexOption.IGNORE_CASE)
        var out = s.replace(Regex("""\s+"""), " ").replace(Regex("""\s+([,.;:])"""), "$1")
        var prev: String
        do {
            prev = out
            out = out.replace(edge, "").trim()
        } while (out != prev)
        out = out.replace(Regex("""[,;:]\s*[,;:]"""), ",")
        return out.takeIf { it.isNotBlank() }?.replaceFirstChar { it.uppercase() }
    }

    companion object {
        const val MIN_MATCH_SCORE = 0.5

        internal fun levenshtein(a: String, b: String): Int {
            val dp = IntArray(b.length + 1) { it }
            for (i in 1..a.length) {
                var prev = dp[0]
                dp[0] = i
                for (j in 1..b.length) {
                    val tmp = dp[j]
                    dp[j] = minOf(dp[j] + 1, dp[j - 1] + 1, prev + if (a[i - 1] == b[j - 1]) 0 else 1)
                    prev = tmp
                }
            }
            return dp[b.length]
        }
    }
}
