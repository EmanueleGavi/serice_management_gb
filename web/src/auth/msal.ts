import {
  BrowserAuthError,
  InteractionRequiredAuthError,
  PublicClientApplication,
  type AccountInfo,
} from "@azure/msal-browser";
import type { PublicConfig } from "../api/types";
import type { AuthService, AuthUser } from "./types";

/**
 * Microsoft Entra ID login with MSAL.js.
 * Redirect flow (not popups): popups are unreliable in an iOS home-screen PWA.
 * Tokens are cached in localStorage so the installed PWA stays signed in across launches.
 */
export class MsalAuth implements AuthService {
  private readonly pca: PublicClientApplication;
  private readonly scopes: string[];

  constructor(cfg: PublicConfig) {
    this.scopes = [cfg.apiScope];
    this.pca = new PublicClientApplication({
      auth: {
        clientId: cfg.msalClientId,
        authority: `https://login.microsoftonline.com/${cfg.tenantId}`,
        redirectUri: `${window.location.origin}/`,
        postLogoutRedirectUri: `${window.location.origin}/`,
        navigateToLoginRequestUrl: true,
      },
      cache: { cacheLocation: "localStorage" },
    });
  }

  private account(): AccountInfo | null {
    return this.pca.getActiveAccount() ?? this.pca.getAllAccounts()[0] ?? null;
  }

  private static toUser(a: AccountInfo): AuthUser {
    return { email: a.username.toLowerCase(), name: a.name ?? null };
  }

  async init(): Promise<AuthUser | null> {
    await this.pca.initialize();
    const result = await this.pca.handleRedirectPromise();
    if (result?.account) this.pca.setActiveAccount(result.account);
    const account = this.account();
    if (account) this.pca.setActiveAccount(account);
    return account ? MsalAuth.toUser(account) : null;
  }

  async login(): Promise<void> {
    await this.pca.loginRedirect({ scopes: this.scopes, prompt: "select_account" });
  }

  async logout(): Promise<void> {
    await this.pca.logoutRedirect({ account: this.account() ?? undefined });
  }

  async getToken(): Promise<string> {
    const account = this.account();
    if (!account) throw new Error("Accesso Microsoft richiesto");
    try {
      return (await this.pca.acquireTokenSilent({ scopes: this.scopes, account })).accessToken;
    } catch (e) {
      if (e instanceof InteractionRequiredAuthError || e instanceof BrowserAuthError) {
        // Session expired, MFA or consent required: back to Microsoft, then the app reloads.
        await this.pca.acquireTokenRedirect({ scopes: this.scopes, account });
        return new Promise<string>(() => {});
      }
      throw e;
    }
  }
}
