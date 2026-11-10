package it.gb.attivita.core

import java.time.LocalDate
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class VoiceActivityParserTest {

    // Saturday 31 October 2026
    private val today = LocalDate.of(2026, 10, 31)
    private val parser = VoiceActivityParser { today }

    private val jobs = listOf(
        Project(1, "Sviluppo", customerName = "Portale Clienti"),
        Project(2, "Analisi requisiti", customerName = "Portale Clienti"),
        Project(3, "Assistenza", customerName = "Gestionale Magazzino"),
        Project(4, "Riunioni interne", customerName = "Attività interne"),
    )

    @Test
    fun `full sentence with yesterday, half hours, job and non billable`() {
        val r = parser.parse(
            "Ieri 3 ore e mezza sul portale clienti, sviluppo della pagina di login, non fatturabile",
            jobs,
        )
        assertEquals(today.minusDays(1), r.date)
        assertEquals(210, r.minutes)
        assertEquals("03:30", r.hours)
        assertEquals(1L, r.project?.id)
        assertEquals(false, r.billable)
        assertEquals("Sul portale clienti, sviluppo della pagina di login", r.description)
    }

    @Test
    fun `hours written as words and explicit description keyword`() {
        val r = parser.parse("Oggi due ore assistenza gestionale magazzino descrizione: risolto problema stampe", jobs)
        assertEquals(today, r.date)
        assertEquals(120, r.minutes)
        assertEquals(3L, r.project?.id)
        assertEquals("Risolto problema stampe", r.description)
        assertNull(r.billable)
    }

    @Test
    fun `apostrophes and quarters`() {
        assertEquals(75, parser.parse("un’ora e un quarto di riunioni interne", jobs).minutes)
        assertEquals(30, parser.parse("mezz'ora di assistenza", jobs).minutes)
        assertEquals(45, parser.parse("tre quarti d'ora di assistenza", jobs).minutes)
        assertEquals(165, parser.parse("2 ore e 45 minuti", jobs).minutes)
        assertEquals(90, parser.parse("1,5 ore di analisi", jobs).minutes)
        assertEquals(40, parser.parse("quaranta minuti di analisi", jobs).minutes)
        assertEquals(150, parser.parse("due ore e trenta", jobs).minutes)
    }

    @Test
    fun `time range`() {
        val r = parser.parse("dalle 9 alle 12:30 analisi requisiti portale", jobs)
        assertEquals(210, r.minutes)
        assertEquals(2L, r.project?.id)
    }

    @Test
    fun `explicit dates and weekdays`() {
        assertEquals(LocalDate.of(2026, 10, 15), parser.parse("il 15 ottobre 4 ore sviluppo").date)
        assertEquals(LocalDate.of(2026, 10, 1), parser.parse("il primo ottobre 4 ore sviluppo").date)
        // A date in the future without a year refers to last year.
        assertEquals(LocalDate.of(2025, 12, 3), parser.parse("3 dicembre 2 ore").date)
        assertEquals(LocalDate.of(2026, 10, 20), parser.parse("20/10 2 ore").date)
        assertEquals(LocalDate.of(2026, 10, 26), parser.parse("lunedì scorso 8 ore").date)
        assertEquals(LocalDate.of(2026, 10, 29), parser.parse("l'altro ieri 8 ore").date)
        assertEquals(LocalDate.of(2026, 10, 31), parser.parse("sabato 1 ora").date)
    }

    @Test
    fun `fuzzy job matching tolerates recognition errors`() {
        val (job, _) = parser.matchProject(parser.normalize("riunione interna di team"), jobs)
        assertEquals(4L, job?.id)
        val (none, _) = parser.matchProject(parser.normalize("pranzo con il cliente"), jobs)
        assertNull(none)
    }

    @Test
    fun `missing fields are reported`() {
        val r = parser.parse("ho fatto delle cose", jobs)
        assertNull(r.minutes)
        assertNull(r.project)
        assertTrue("ore" in r.missingFields)
        assertTrue("commessa" in r.missingFields)
    }

    @Test
    fun `durations helper`() {
        assertEquals("07:05", Durations.format(425))
        assertEquals(90, Durations.parse("1:30"))
        assertEquals(90, Durations.parse("1,5"))
        assertEquals(480, Durations.parse("8"))
        assertNull(Durations.parse("1:75"))
        assertEquals("09:30", Durations.clock("9.30"))
        assertEquals("14:00", Durations.clock("14"))
        assertNull(Durations.clock("25:00"))
        assertEquals(210, Durations.between("9", "12:30"))
        assertNull(Durations.between("12:00", "11:00"))
    }
}
