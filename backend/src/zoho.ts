import type { Employee, Job, LeaveRecord, TimeLog, TimeLogRequest } from "./types.js";

export interface ZohoConfig {
  accountsUrl: string;
  peopleUrl: string;
  clientId: string;
  clientSecret: string;
  refreshToken: string;
}

export class ZohoError extends Error {
  constructor(
    message: string,
    readonly status = 502,
    readonly code?: string | number,
  ) {
    super(message);
  }
}

/** Operations used by the API; implemented by ZohoPeopleClient and mocked in tests. */
export interface ZohoPeople {
  findEmployee(email: string): Promise<Employee | null>;
  getJobs(email: string): Promise<Job[]>;
  addTimeLog(email: string, req: TimeLogRequest): Promise<string>;
  getTimeLogs(email: string, from: string, to: string): Promise<TimeLog[]>;
  getLeaves(email: string, from: string, to: string): Promise<LeaveRecord[]>;
}

type FetchLike = typeof fetch;
type Json = Record<string, unknown>;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** yyyy-MM-dd -> dd-MMM-yyyy (format used by several Zoho People endpoints). */
export function toZohoDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}-${MONTHS[Number(m) - 1]}-${y}`;
}

/** Accepts yyyy-MM-dd, dd-MMM-yyyy, dd/MM/yyyy and epoch millis; returns yyyy-MM-dd. */
export function toIsoDate(value: unknown): string {
  if (typeof value === "number") return new Date(value).toISOString().slice(0, 10);
  const s = String(value ?? "").trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/.exec(s);
  if (m) {
    const month = MONTHS.findIndex((x) => x.toLowerCase() === m![2].toLowerCase()) + 1;
    if (month > 0) return `${m[3]}-${String(month).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  }
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  if (/^\d{10,}$/.test(s)) return new Date(Number(s)).toISOString().slice(0, 10);
  return s;
}

function pick(obj: Json, ...keys: string[]): unknown {
  for (const k of keys) {
    const v = obj[k];
    if (v !== undefined && v !== null && v !== "") return v;
  }
  return undefined;
}

const str = (v: unknown): string | undefined => (v === undefined ? undefined : String(v));

function minutesToHHmm(min: number): string {
  return `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
}

export function normalizeTimeLog(raw: Json): TimeLog {
  let hours = str(pick(raw, "hours", "Hours", "totaltime"));
  const mins = pick(raw, "hoursInMins", "totalMinutes");
  if (mins !== undefined && (!hours || !hours.includes(":"))) hours = minutesToHHmm(Number(mins));
  const billing = String(pick(raw, "billingStatus", "billedStatus") ?? "Billable").toLowerCase();
  return {
    id: String(pick(raw, "timelogId", "timeLogId", "recordId", "erecno") ?? ""),
    workDate: toIsoDate(pick(raw, "workDate", "date")),
    jobName: str(pick(raw, "jobName", "JobName")),
    projectName: str(pick(raw, "projectName", "ProjectName")),
    hours: hours ?? "00:00",
    description: str(pick(raw, "description", "workItem")),
    billable: !billing.includes("non"),
    approvalStatus: str(pick(raw, "approvalStatus", "ApprovalStatus", "status")),
  };
}

export function normalizeJob(raw: Json): Job {
  return {
    jobId: String(pick(raw, "jobId", "JobId", "erecno") ?? ""),
    jobName: String(pick(raw, "jobName", "JobName") ?? ""),
    projectName: str(pick(raw, "projectName", "ProjectName")),
    clientName: str(pick(raw, "clientName", "ClientName")),
  };
}

export function normalizeLeave(id: string, raw: Json): LeaveRecord {
  const days = pick(raw, "Days", "days", "Daystaken", "DaysTaken", "totalDays");
  const unit = String(pick(raw, "Unit", "unit") ?? "").toLowerCase();
  return {
    id: String(pick(raw, "Zoho.ID", "Zoho_ID", "recordId", "id") ?? id),
    leaveType: String(pick(raw, "Leavetype", "LeaveType", "Leavetype.ID", "leaveType", "Type") ?? "Assenza"),
    from: toIsoDate(pick(raw, "From", "from", "fromDate")),
    to: toIsoDate(pick(raw, "To", "to", "toDate")),
    days: days !== undefined && unit !== "hour" ? Number(days) : undefined,
    hours: unit === "hour" ? str(pick(raw, "Hours", "hours", "Days")) : str(pick(raw, "Hours", "hours")),
    status: String(pick(raw, "ApprovalStatus", "Approval_Status", "approvalStatus", "Status", "status") ?? "Pending"),
    reason: str(pick(raw, "Reasonforleave", "Reason", "reason")),
  };
}

/**
 * Zoho People REST client authenticated with an organisation-level OAuth refresh token.
 * The employee is always identified by the email coming from the validated Microsoft token,
 * so a user can only read and write their own data.
 */
export class ZohoPeopleClient implements ZohoPeople {
  private token?: { value: string; expiresAt: number };
  private refreshing?: Promise<string>;

  constructor(
    private readonly cfg: ZohoConfig,
    private readonly fetchImpl: FetchLike = fetch,
  ) {}

  private async accessToken(): Promise<string> {
    if (this.token && this.token.expiresAt > Date.now() + 60_000) return this.token.value;
    this.refreshing ??= (async () => {
      try {
        const params = new URLSearchParams({
          refresh_token: this.cfg.refreshToken,
          client_id: this.cfg.clientId,
          client_secret: this.cfg.clientSecret,
          grant_type: "refresh_token",
        });
        const res = await this.fetchImpl(`${this.cfg.accountsUrl}/oauth/v2/token`, { method: "POST", body: params });
        const body = (await res.json()) as Json;
        if (!res.ok || !body.access_token) {
          throw new ZohoError(`Zoho OAuth: ${String(body.error ?? res.status)}`, 502);
        }
        this.token = {
          value: String(body.access_token),
          expiresAt: Date.now() + Number(body.expires_in ?? 3600) * 1000,
        };
        return this.token.value;
      } finally {
        this.refreshing = undefined;
      }
    })();
    return this.refreshing;
  }

  private async call(path: string, params: Record<string, string>, method: "GET" | "POST" = "GET"): Promise<Json> {
    const url = new URL(path, this.cfg.peopleUrl);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const res = await this.fetchImpl(url, {
      method,
      headers: { Authorization: `Zoho-oauthtoken ${await this.accessToken()}` },
    });
    const text = await res.text();
    let body: Json;
    try {
      body = JSON.parse(text) as Json;
    } catch {
      throw new ZohoError(`Zoho People: risposta non valida (${res.status})`);
    }
    if (res.status === 401) this.token = undefined;
    const response = body.response as Json | undefined;
    if (!res.ok || (response && Number(response.status) !== 0)) {
      const errors = (response?.errors ?? body.errors ?? {}) as Json | Json[];
      const err = Array.isArray(errors) ? errors[0] ?? {} : errors;
      const message = String(err.message ?? response?.message ?? body.message ?? `HTTP ${res.status}`);
      throw new ZohoError(`Zoho People: ${message}`, res.status >= 500 || res.ok ? 502 : 400, err.code as string);
    }
    return body;
  }

  private static result(body: Json): unknown[] {
    const response = body.response as Json | undefined;
    const result = response?.result ?? body.result ?? [];
    return Array.isArray(result) ? result : [result];
  }

  async findEmployee(email: string): Promise<Employee | null> {
    const body = await this.call("/people/api/forms/employee/getRecords", {
      searchParams: JSON.stringify({ searchField: "EmailID", searchOperator: "Is", searchText: email }),
    }).catch((e: unknown) => {
      // Zoho answers with an error code when the search has no results.
      if (e instanceof ZohoError && String(e.code) === "7024") return null;
      throw e;
    });
    if (!body) return null;
    for (const entry of ZohoPeopleClient.result(body) as Json[]) {
      for (const [recordId, rows] of Object.entries(entry)) {
        const row = (Array.isArray(rows) ? rows[0] : rows) as Json;
        if (!row) continue;
        const name = [row.FirstName, row.LastName].filter(Boolean).join(" ");
        return {
          recordId,
          employeeId: str(pick(row, "EmployeeID", "Employee_ID")),
          name: name || undefined,
          email: String(pick(row, "EmailID", "Email") ?? email),
        };
      }
    }
    return null;
  }

  async getJobs(email: string): Promise<Job[]> {
    const body = await this.call("/people/api/timetracker/getjobs", {
      assignedTo: email,
      jobStatus: "in-progress",
      sIndex: "0",
      limit: "200",
    });
    return (ZohoPeopleClient.result(body) as Json[]).map(normalizeJob).filter((j) => j.jobId);
  }

  async addTimeLog(email: string, req: TimeLogRequest): Promise<string> {
    const body = await this.call(
      "/people/api/timetracker/addtimelog",
      {
        user: email,
        jobId: req.jobId,
        workDate: req.workDate,
        dateFormat: "yyyy-MM-dd",
        hours: req.hours,
        billingStatus: req.billable ? "Billable" : "Non Billable",
        description: req.description,
      },
      "POST",
    );
    const first = (ZohoPeopleClient.result(body)[0] ?? {}) as Json;
    return String(pick(first, "timeLogId", "timelogId", "recordId") ?? "");
  }

  async getTimeLogs(email: string, from: string, to: string): Promise<TimeLog[]> {
    const body = await this.call("/people/api/timetracker/gettimelogs", {
      user: email,
      fromDate: from,
      toDate: to,
      dateFormat: "yyyy-MM-dd",
      billingStatus: "all",
      jobId: "all",
      sIndex: "0",
      limit: "200",
    }).catch((e: unknown) => {
      // "No records found" is returned as an error by Zoho.
      if (e instanceof ZohoError && /no (records|data)/i.test(e.message)) return null;
      throw e;
    });
    if (!body) return [];
    return (ZohoPeopleClient.result(body) as Json[]).map(normalizeTimeLog);
  }

  async getLeaves(email: string, from: string, to: string): Promise<LeaveRecord[]> {
    const body = await this.call("/people/api/v2/leavetracker/leaves/records", {
      from: toZohoDate(from),
      to: toZohoDate(to),
      dateFormat: "dd-MMM-yyyy",
      employee: email,
    }).catch((e: unknown) => {
      if (e instanceof ZohoError && /no (records|data)/i.test(e.message)) return null;
      throw e;
    });
    if (!body) return [];
    const records = (body.records ?? (body.data as Json | undefined)?.records ?? ZohoPeopleClient.result(body)) as
      | Json
      | Json[];
    const entries: [string, Json][] = Array.isArray(records)
      ? records.map((r, i) => [String(i), r])
      : Object.entries(records).map(([k, v]) => [k, v as Json]);
    return entries.map(([id, raw]) => normalizeLeave(id, raw));
  }
}
