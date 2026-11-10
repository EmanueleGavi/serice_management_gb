package it.gb.attivita.ui

import android.Manifest
import android.app.Activity
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.List
import androidx.compose.material.icons.filled.AddTask
import androidx.compose.material.icons.filled.DirectionsCar
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.TaskAlt
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import it.gb.attivita.AppContainer
import it.gb.attivita.LaunchRequest
import it.gb.attivita.MainViewModel
import it.gb.attivita.SessionState
import it.gb.attivita.ui.entry.EntryScreen
import it.gb.attivita.ui.history.HistoryScreen
import it.gb.attivita.ui.settings.SettingsScreen
import it.gb.attivita.ui.trips.TripsScreen
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch

private enum class Dest(val route: String, val label: String, val title: String, val icon: ImageVector) {
    Entry("entry", "Rapportino", "Nuovo rapportino", Icons.Filled.AddTask),
    Trips("trips", "Trasferte", "Trasferte", Icons.Filled.DirectionsCar),
    History("history", "Riepilogo", "Riepilogo", Icons.AutoMirrored.Filled.List),
    Settings("settings", "Impostazioni", "Impostazioni", Icons.Filled.Settings),
}

@Composable
fun AppRoot(
    container: AppContainer,
    mainViewModel: MainViewModel,
    launchRequests: StateFlow<LaunchRequest?>,
    onLaunchRequestConsumed: () -> Unit,
) {
    val state by mainViewModel.state.collectAsStateWithLifecycle()
    val activity = LocalContext.current as Activity
    when (val s = state) {
        SessionState.Loading -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            CircularProgressIndicator()
        }
        is SessionState.SignedOut -> LoginScreen(
            busy = s.busy,
            error = s.error,
            onSignIn = { mainViewModel.signIn(activity) },
        )
        is SessionState.SignedIn -> Home(
            container = container,
            session = s,
            launchRequests = launchRequests,
            onLaunchRequestConsumed = onLaunchRequestConsumed,
            onRetryProfile = mainViewModel::loadProfile,
            onSignOut = mainViewModel::signOut,
        )
    }
}

@Composable
private fun LoginScreen(busy: Boolean, error: String?, onSignIn: () -> Unit) {
    Scaffold { padding ->
        Column(
            modifier = Modifier.fillMaxSize().padding(padding).padding(32.dp),
            verticalArrangement = Arrangement.Center,
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Icon(
                Icons.Filled.TaskAlt,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.primary,
                modifier = Modifier.size(72.dp),
            )
            Spacer(Modifier.height(16.dp))
            Text("GB Attività", style = MaterialTheme.typography.headlineMedium)
            Spacer(Modifier.height(8.dp))
            Text(
                "Compila i rapportini tecnici anche a voce, conferma le trasferte con i colleghi e consulta lo storico di attività, ferie e permessi.",
                style = MaterialTheme.typography.bodyMedium,
                textAlign = TextAlign.Center,
            )
            Spacer(Modifier.height(32.dp))
            Button(onClick = onSignIn, enabled = !busy, modifier = Modifier.fillMaxWidth()) {
                if (busy) {
                    CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
                } else {
                    Text("Accedi con Microsoft")
                }
            }
            if (error != null) {
                Spacer(Modifier.height(16.dp))
                Text(error, color = MaterialTheme.colorScheme.error, textAlign = TextAlign.Center)
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun Home(
    container: AppContainer,
    session: SessionState.SignedIn,
    launchRequests: StateFlow<LaunchRequest?>,
    onLaunchRequestConsumed: () -> Unit,
    onRetryProfile: () -> Unit,
    onSignOut: () -> Unit,
) {
    val nav = rememberNavController()
    val backStack by nav.currentBackStackEntryAsState()
    val current = Dest.entries.firstOrNull { it.route == backStack?.destination?.route } ?: Dest.Entry
    val snackbar = remember { SnackbarHostState() }
    val scope = rememberCoroutineScope()
    val showMessage: (String) -> Unit = { msg -> scope.launch { snackbar.showSnackbar(msg) } }

    // Ask once for the notification permission (Android 13+), needed by the reminders.
    var askedPermission by rememberSaveable { mutableStateOf(false) }
    val permissionLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (!granted) showMessage("Senza il permesso per le notifiche non riceverai i promemoria")
    }
    LaunchedEffect(Unit) {
        if (!askedPermission && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            askedPermission = true
            permissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }

    // Trips waiting for my confirmation: shown as a badge on the Trasferte tab.
    var pendingTrips by remember { mutableIntStateOf(0) }
    LaunchedEffect(current) {
        runCatching { container.api.trips(pendingOnly = true).size }.onSuccess { pendingTrips = it }
    }

    val launchRequest by launchRequests.collectAsStateWithLifecycle()
    var voiceRequestId by remember { mutableStateOf<Long?>(null) }
    LaunchedEffect(launchRequest) {
        val req = launchRequest ?: return@LaunchedEffect
        if (req.openEntry) navigate(nav, Dest.Entry.route)
        if (req.startVoice) voiceRequestId = req.id
        onLaunchRequestConsumed()
    }

    Scaffold(
        topBar = { TopAppBar(title = { Text(current.title) }) },
        snackbarHost = { SnackbarHost(snackbar) },
        bottomBar = {
            NavigationBar {
                Dest.entries.forEach { dest ->
                    NavigationBarItem(
                        selected = dest == current,
                        onClick = { navigate(nav, dest.route) },
                        icon = {
                            if (dest == Dest.Trips && pendingTrips > 0) {
                                BadgedBox(badge = { Badge { Text("$pendingTrips") } }) {
                                    Icon(dest.icon, contentDescription = null)
                                }
                            } else {
                                Icon(dest.icon, contentDescription = null)
                            }
                        },
                        label = { Text(dest.label) },
                    )
                }
            }
        },
    ) { padding ->
        Column(Modifier.padding(padding)) {
            if (session.profileError != null) {
                ProfileErrorBanner(session.profileError, onRetryProfile)
            }
            NavHost(nav, startDestination = Dest.Entry.route, modifier = Modifier.fillMaxSize()) {
                composable(Dest.Entry.route) {
                    EntryScreen(
                        container = container,
                        voiceRequestId = voiceRequestId,
                        onVoiceRequestHandled = { voiceRequestId = null },
                        showMessage = showMessage,
                    )
                }
                composable(Dest.Trips.route) {
                    TripsScreen(container, showMessage, onPendingChanged = { pendingTrips = it })
                }
                composable(Dest.History.route) { HistoryScreen(container, showMessage) }
                composable(Dest.Settings.route) {
                    SettingsScreen(
                        container = container,
                        user = session.user,
                        profile = session.profile,
                        showMessage = showMessage,
                        onSignOut = onSignOut,
                    )
                }
            }
        }
    }
}

private fun navigate(nav: androidx.navigation.NavController, route: String) {
    nav.navigate(route) {
        popUpTo(nav.graph.findStartDestination().id) { saveState = true }
        launchSingleTop = true
        restoreState = true
    }
}

@Composable
private fun ProfileErrorBanner(message: String, onRetry: () -> Unit) {
    androidx.compose.material3.Surface(color = MaterialTheme.colorScheme.errorContainer) {
        androidx.compose.foundation.layout.Row(
            Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                message,
                modifier = Modifier.weight(1f),
                color = MaterialTheme.colorScheme.onErrorContainer,
                style = MaterialTheme.typography.bodySmall,
            )
            androidx.compose.material3.TextButton(onClick = onRetry) { Text("Riprova") }
        }
    }
}
