import type { AuthService, AuthUser } from "./types";

/**
 * Only for UI development and screenshots (VITE_FAKE_AUTH=true at build time, never in production
 * builds): the backend never accepts this token, so API calls must be mocked.
 */
export class FakeAuth implements AuthService {
  private user: AuthUser | null = { email: "mario.rossi@azienda.it", name: "Mario Rossi" };
  async init() {
    return this.user;
  }
  async login() {
    this.user = { email: "mario.rossi@azienda.it", name: "Mario Rossi" };
  }
  async logout() {
    this.user = null;
  }
  async getToken() {
    return "fake-token";
  }
}
