package it.gb.attivita.ui.theme

import android.os.Build
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.dynamicDarkColorScheme
import androidx.compose.material3.dynamicLightColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext

private val Brand = Color(0xFF1F5FAD)

private val Light = lightColorScheme(primary = Brand, secondary = Color(0xFF3E7BC4), tertiary = Color(0xFF00897B))
private val Dark = darkColorScheme(primary = Color(0xFF9EC3FF), secondary = Color(0xFFB7CCF0), tertiary = Color(0xFF7DD3C6))

@Composable
fun GbTheme(content: @Composable () -> Unit) {
    val dark = isSystemInDarkTheme()
    val colors = when {
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.S -> {
            val ctx = LocalContext.current
            if (dark) dynamicDarkColorScheme(ctx) else dynamicLightColorScheme(ctx)
        }
        dark -> Dark
        else -> Light
    }
    MaterialTheme(colorScheme = colors, content = content)
}

/** Colors for approval / confirmation statuses (approved, confirmed, rejected, pending). */
object StatusColors {
    val approved = Color(0xFF2E7D32)
    val rejected = Color(0xFFC62828)
    val pending = Color(0xFFEF6C00)

    fun forStatus(status: String?): Color {
        val s = status?.lowercase().orEmpty()
        return when {
            "partial" in s -> pending
            "approv" in s || s == "confirmed" -> approved
            "reject" in s || "rifiut" in s || "cancel" in s || "annull" in s -> rejected
            else -> pending
        }
    }
}

/** Italian label for statuses stored in the database. */
fun statusLabel(status: String?): String = when (status?.lowercase()) {
    "pending" -> "In attesa"
    "approved" -> "Approvata"
    "rejected" -> "Rifiutata"
    "confirmed" -> "Confermata"
    "partially_confirmed" -> "Parzialmente confermata"
    "cancelled" -> "Annullata"
    null -> "—"
    else -> status
}
