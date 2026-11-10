import type {
  Activity,
  ActivityRequest,
  Catalog,
  Colleague,
  LeaveRecord,
  LeaveRequest,
  Preferences,
  Profile,
  ReportDraft,
  Trip,
} from "./types";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export type TokenProvider = () => Promise<string>;

/** Typed client of the GB Attività backend. Every call carries the Microsoft access token. */
export function createApi(getToken: TokenProvider, baseUrl = "") {
  async function request<T>(method: string, path: string, body?: unknown, query?: Record<string, string>): Promise<T> {
    const url = new URL(baseUrl + path, window.location.origin);
    Object.entries(query ?? {}).forEach(([k, v]) => url.searchParams.set(k, v));
    let res: Response;
    try {
      res = await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${await getToken()}`,
          Accept: "application/json",
          ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new ApiError(0, "Server non raggiungibile. Controlla la connessione.");
    }
    const text = await res.text();
    const data = text ? JSON.parse(text) : null;
    if (!res.ok) throw new ApiError(res.status, data?.error ?? `Errore del server (${res.status})`);
    return data as T;
  }

  return {
    profile: () => request<Profile>("GET", "/api/me"),
    savePreferences: (p: Preferences) => request<Preferences>("PUT", "/api/me/preferences", p),
    catalog: () => request<Catalog>("GET", "/api/catalog"),
    colleagues: (q?: string) => request<Colleague[]>("GET", "/api/users", undefined, q ? { q } : undefined),
    draftReport: (transcript: string) => request<ReportDraft>("POST", "/api/reports/draft", { transcript }),
    createActivity: (a: ActivityRequest) =>
      request<{ activity: Activity; emailSent: boolean; tripId: number | null }>("POST", "/api/activities", a),
    activities: (from: string, to: string) => request<Activity[]>("GET", "/api/activities", undefined, { from, to }),
    trips: (pendingOnly = false) =>
      request<Trip[]>("GET", "/api/trips", undefined, { scope: pendingOnly ? "pending" : "all" }),
    respondToTrip: (id: number, response: "confirm" | "reject", note: string | null, createActivity: boolean) =>
      request<Trip>("POST", `/api/trips/${id}/respond`, { response, note, createActivity }),
    leaves: (from: string, to: string) => request<LeaveRecord[]>("GET", "/api/leaves", undefined, { from, to }),
    createLeave: (l: LeaveRequest) => request<{ id: number }>("POST", "/api/leaves", l),
    subscribePush: (sub: PushSubscriptionJSON) => request<{ ok: true }>("POST", "/api/push/subscriptions", sub),
    unsubscribePush: (endpoint: string) => request<{ ok: true }>("DELETE", "/api/push/subscriptions", { endpoint }),
  };
}

export type Api = ReturnType<typeof createApi>;
