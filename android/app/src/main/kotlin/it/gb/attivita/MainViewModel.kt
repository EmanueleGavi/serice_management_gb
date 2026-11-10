package it.gb.attivita

import android.app.Activity
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import it.gb.attivita.auth.AuthCancelledException
import it.gb.attivita.auth.AuthRequiredException
import it.gb.attivita.auth.SignedInUser
import it.gb.attivita.core.Profile
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

sealed interface SessionState {
    data object Loading : SessionState
    data class SignedOut(val error: String? = null, val busy: Boolean = false) : SessionState
    data class SignedIn(
        val user: SignedInUser,
        val profile: Profile? = null,
        val profileError: String? = null,
    ) : SessionState
}

class MainViewModel(private val container: AppContainer) : ViewModel() {
    private val _state = MutableStateFlow<SessionState>(SessionState.Loading)
    val state: StateFlow<SessionState> = _state.asStateFlow()

    init {
        viewModelScope.launch {
            val user = runCatching { container.auth.currentUser() }.getOrNull()
            if (user == null) {
                _state.value = SessionState.SignedOut()
            } else {
                _state.value = SessionState.SignedIn(user)
                loadProfile()
            }
        }
    }

    fun signIn(activity: Activity) {
        _state.value = SessionState.SignedOut(busy = true)
        viewModelScope.launch {
            try {
                val user = container.auth.signIn(activity)
                _state.value = SessionState.SignedIn(user)
                loadProfile()
            } catch (e: AuthCancelledException) {
                _state.value = SessionState.SignedOut()
            } catch (e: Exception) {
                _state.value = SessionState.SignedOut(error = e.message ?: "Accesso non riuscito")
            }
        }
    }

    fun signOut() {
        viewModelScope.launch {
            runCatching { container.auth.signOut() }
            container.reminders.cancel()
            _state.value = SessionState.SignedOut()
        }
    }

    /**
     * Loads the employee profile from the backend (user record + preferences saved in the database)
     * and aligns the local reminders with it.
     */
    fun loadProfile() {
        viewModelScope.launch {
            try {
                val profile = container.api.profile()
                container.settings.save(profile.preferences)
                container.reminders.schedule(profile.preferences)
                _state.update { (it as? SessionState.SignedIn)?.copy(profile = profile, profileError = null) ?: it }
            } catch (e: AuthRequiredException) {
                // Session expired or MFA required: ask for a new Microsoft login.
                runCatching { container.auth.signOut() }
                _state.value = SessionState.SignedOut(error = "Sessione scaduta, accedi di nuovo")
            } catch (e: Exception) {
                _state.update {
                    (it as? SessionState.SignedIn)?.copy(profileError = e.message ?: "Profilo non disponibile") ?: it
                }
            }
        }
    }
}
