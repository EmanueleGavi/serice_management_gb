package it.gb.attivita

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.lifecycle.viewmodel.compose.viewModel
import it.gb.attivita.ui.AppRoot
import it.gb.attivita.ui.theme.GbTheme
import kotlinx.coroutines.flow.MutableStateFlow

/** Requests coming from the reminder notification. */
data class LaunchRequest(val openEntry: Boolean, val startVoice: Boolean, val id: Long = System.nanoTime())

class MainActivity : ComponentActivity() {

    private val launchRequests = MutableStateFlow<LaunchRequest?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        if (savedInstanceState == null) handle(intent)
        val container = (application as GbApp).container
        setContent {
            GbTheme {
                val main = viewModel { MainViewModel(container) }
                AppRoot(
                    container = container,
                    mainViewModel = main,
                    launchRequests = launchRequests,
                    onLaunchRequestConsumed = { launchRequests.value = null },
                )
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handle(intent)
    }

    private fun handle(intent: Intent?) {
        if (intent?.getBooleanExtra(EXTRA_OPEN_ENTRY, false) == true) {
            launchRequests.value = LaunchRequest(
                openEntry = true,
                startVoice = intent.getBooleanExtra(EXTRA_START_VOICE, false),
            )
        }
    }

    companion object {
        const val EXTRA_OPEN_ENTRY = "open_entry"
        const val EXTRA_START_VOICE = "start_voice"
    }
}
