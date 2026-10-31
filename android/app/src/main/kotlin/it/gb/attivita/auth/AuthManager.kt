package it.gb.attivita.auth

import android.app.Activity
import android.content.Context
import com.microsoft.identity.client.AcquireTokenParameters
import com.microsoft.identity.client.AcquireTokenSilentParameters
import com.microsoft.identity.client.AuthenticationCallback
import com.microsoft.identity.client.IAccount
import com.microsoft.identity.client.IAuthenticationResult
import com.microsoft.identity.client.IPublicClientApplication
import com.microsoft.identity.client.ISingleAccountPublicClientApplication
import com.microsoft.identity.client.PublicClientApplication
import com.microsoft.identity.client.SignInParameters
import com.microsoft.identity.client.SilentAuthenticationCallback
import com.microsoft.identity.client.exception.MsalException
import com.microsoft.identity.client.exception.MsalUiRequiredException
import it.gb.attivita.R
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/** Signed-in Microsoft (Entra ID) user. The email is the corporate one, used to match the Zoho People employee. */
data class SignedInUser(val email: String, val name: String?)

class AuthRequiredException(cause: Throwable? = null) : Exception("Accesso Microsoft richiesto", cause)
class AuthCancelledException : Exception("Accesso annullato")

/**
 * Thin coroutine wrapper around MSAL in single-account mode: Microsoft SSO is the only login of the app.
 * The access token obtained here is for the backend API scope; the backend uses it to identify the employee.
 */
class AuthManager(
    private val context: Context,
    private val scopes: List<String>,
) {
    private val mutex = Mutex()
    private var app: ISingleAccountPublicClientApplication? = null

    private suspend fun client(): ISingleAccountPublicClientApplication = mutex.withLock {
        app ?: suspendCancellableCoroutine<ISingleAccountPublicClientApplication> { cont ->
            PublicClientApplication.createSingleAccountPublicClientApplication(
                context.applicationContext,
                R.raw.auth_config_single_account,
                object : IPublicClientApplication.ISingleAccountApplicationCreatedListener {
                    override fun onCreated(application: ISingleAccountPublicClientApplication) = cont.resume(application)
                    override fun onError(exception: MsalException) = cont.resumeWithException(exception)
                },
            )
        }.also { app = it }
    }

    suspend fun currentUser(): SignedInUser? = currentAccount()?.toUser()

    private suspend fun currentAccount(): IAccount? {
        val client = client()
        return suspendCancellableCoroutine { cont ->
            client.getCurrentAccountAsync(object : ISingleAccountPublicClientApplication.CurrentAccountCallback {
                override fun onAccountLoaded(activeAccount: IAccount?) {
                    if (cont.isActive) cont.resume(activeAccount)
                }

                override fun onAccountChanged(priorAccount: IAccount?, currentAccount: IAccount?) = Unit

                override fun onError(exception: MsalException) {
                    if (cont.isActive) cont.resumeWithException(exception)
                }
            })
        }
    }

    /** Interactive Microsoft login (SSO: reuses the Authenticator / Company Portal session when available). */
    suspend fun signIn(activity: Activity): SignedInUser {
        val client = client()
        currentAccount()?.let { return it.toUser() }
        val result = suspendCancellableCoroutine<IAuthenticationResult> { cont ->
            client.signIn(
                SignInParameters.builder()
                    .withActivity(activity)
                    .withScopes(scopes)
                    .withCallback(continuationCallback(cont))
                    .build(),
            )
        }
        return result.account.toUser()
    }

    suspend fun signOut() {
        val client = client()
        suspendCancellableCoroutine { cont ->
            client.signOut(object : ISingleAccountPublicClientApplication.SignOutCallback {
                override fun onSignOut() = cont.resume(Unit)
                override fun onError(exception: MsalException) = cont.resumeWithException(exception)
            })
        }
    }

    /** Returns a valid access token for the backend, refreshing it silently. */
    suspend fun accessToken(): String {
        val client = client()
        val account = currentAccount() ?: throw AuthRequiredException()
        return try {
            suspendCancellableCoroutine<IAuthenticationResult> { cont ->
                client.acquireTokenSilentAsync(
                    AcquireTokenSilentParameters.Builder()
                        .forAccount(account)
                        .fromAuthority(account.authority)
                        .withScopes(scopes)
                        .withCallback(object : SilentAuthenticationCallback {
                            override fun onSuccess(authenticationResult: IAuthenticationResult) =
                                cont.resume(authenticationResult)

                            override fun onError(exception: MsalException) = cont.resumeWithException(exception)
                        })
                        .build(),
                )
            }.accessToken
        } catch (e: MsalUiRequiredException) {
            throw AuthRequiredException(e)
        }
    }

    /** Interactive token refresh, used when the silent one requires user interaction (e.g. MFA). */
    suspend fun accessTokenInteractive(activity: Activity): String {
        val client = client()
        val account = currentAccount() ?: throw AuthRequiredException()
        return suspendCancellableCoroutine<IAuthenticationResult> { cont ->
            client.acquireToken(
                AcquireTokenParameters.Builder()
                    .startAuthorizationFromActivity(activity)
                    .forAccount(account)
                    .withScopes(scopes)
                    .withCallback(continuationCallback(cont))
                    .build(),
            )
        }.accessToken
    }

    private fun continuationCallback(
        cont: kotlinx.coroutines.CancellableContinuation<IAuthenticationResult>,
    ) = object : AuthenticationCallback {
        override fun onSuccess(authenticationResult: IAuthenticationResult) = cont.resume(authenticationResult)
        override fun onError(exception: MsalException) = cont.resumeWithException(exception)
        override fun onCancel() = cont.resumeWithException(AuthCancelledException())
    }

    private fun IAccount.toUser() = SignedInUser(
        email = username,
        name = claims?.get("name") as? String,
    )
}
