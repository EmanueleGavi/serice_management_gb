export interface AuthUser {
  email: string;
  name: string | null;
}

/** Abstraction over Microsoft SSO (MSAL). A fake implementation exists only for UI screenshots. */
export interface AuthService {
  /** Completes a pending redirect login and returns the signed-in user, if any. */
  init(): Promise<AuthUser | null>;
  login(): Promise<void>;
  logout(): Promise<void>;
  getToken(): Promise<string>;
}
