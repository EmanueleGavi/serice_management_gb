import type { ActivityRequest, ActivityType, Catalog, Colleague, Customer, Project, ReportDraft } from "../api/types";
import { between, clock, formatMinutes, isoDate, parseDuration } from "./time";

export interface ReportForm {
  date: string;
  startTime: string;
  endTime: string;
  /** Used when start/end are not both given: "3:30" or "3,5". */
  duration: string;
  customer: Customer | null;
  project: Project | null;
  activityType: ActivityType | null;
  location: string;
  description: string;
  materials: string;
  billable: boolean;
  isTrip: boolean;
  tripDestination: string;
  participants: Colleague[];
  /** Dictated / typed text sent to Ollama. */
  transcript: string;
  fromVoice: boolean;
}

export const emptyForm = (date = isoDate()): ReportForm => ({
  date,
  startTime: "",
  endTime: "",
  duration: "",
  customer: null,
  project: null,
  activityType: null,
  location: "",
  description: "",
  materials: "",
  billable: true,
  isTrip: false,
  tripDestination: "",
  participants: [],
  transcript: "",
  fromVoice: false,
});

/** Minutes worked: from start/end when both present, otherwise from the duration field. */
export function formMinutes(f: ReportForm): number | null {
  if (f.startTime.trim() && f.endTime.trim()) return between(f.startTime, f.endTime);
  return f.duration.trim() ? parseDuration(f.duration) : null;
}

export type FormErrors = Partial<Record<"date" | "time" | "description" | "destination", string>>;

export function validate(f: ReportForm, today = isoDate()): FormErrors {
  const e: FormErrors = {};
  if (!f.date) e.date = "Indica la data";
  else if (f.date > today) e.date = "Non puoi inserire attività in date future";
  const start = f.startTime.trim();
  const end = f.endTime.trim();
  if (start && !clock(start)) e.time = "Ora di inizio non valida (es. 9:00)";
  else if (end && !clock(end)) e.time = "Ora di fine non valida (es. 17:30)";
  else if (start && end && between(start, end) === null) e.time = "L'ora di fine deve seguire quella di inizio";
  else {
    const m = formMinutes(f);
    if (m === null || m <= 0 || m > 24 * 60) e.time = "Indica inizio e fine oppure la durata (es. 3:30)";
  }
  if (!f.description.trim()) e.description = "Inserisci la descrizione dell'intervento";
  if (f.isTrip && !f.tripDestination.trim()) e.destination = "Indica la destinazione della trasferta";
  return e;
}

export function toRequest(f: ReportForm): ActivityRequest {
  const hasTimes = Boolean(f.startTime.trim() && f.endTime.trim());
  return {
    workDate: f.date,
    startTime: hasTimes ? clock(f.startTime) : null,
    endTime: hasTimes ? clock(f.endTime) : null,
    minutes: formMinutes(f),
    customerId: f.customer?.id ?? null,
    projectId: f.project?.id ?? null,
    activityTypeId: f.activityType?.id ?? null,
    location: f.location.trim() || null,
    description: f.description.trim(),
    materials: f.materials.trim() || null,
    billable: f.billable,
    source: f.fromVoice ? "voice" : "manual",
    trip: f.isTrip ? { destination: f.tripDestination.trim(), participantIds: f.participants.map((p) => p.id) } : null,
  };
}

/** Selecting a project also selects its customer. */
export function withProject(f: ReportForm, project: Project | null, catalog: Catalog): ReportForm {
  const customer = project?.customerId ? (catalog.customers.find((c) => c.id === project.customerId) ?? f.customer) : f.customer;
  return { ...f, project, customer };
}

/** Changing the customer drops a project that belongs to another customer. */
export function withCustomer(f: ReportForm, customer: Customer | null): ReportForm {
  const keep = f.project && (!customer || !f.project.customerId || f.project.customerId === customer.id);
  return { ...f, customer, project: keep ? f.project : null };
}

/** Merges the Ollama draft into the form: recognised values win, the rest is kept. */
export function applyDraft(f: ReportForm, d: ReportDraft, catalog: Catalog): { form: ReportForm; missing: string[] } {
  const project = (d.projectId && catalog.projects.find((p) => p.id === d.projectId)) || f.project;
  const customer =
    (d.customerId && catalog.customers.find((c) => c.id === d.customerId)) ||
    (project?.customerId && catalog.customers.find((c) => c.id === project.customerId)) ||
    f.customer;
  const hasTimes = Boolean(d.startTime && d.endTime);
  const form: ReportForm = {
    ...f,
    date: d.workDate ?? f.date,
    startTime: d.startTime ?? f.startTime,
    endTime: d.endTime ?? f.endTime,
    duration: !hasTimes && d.minutes ? formatMinutes(d.minutes) : f.duration,
    customer,
    project,
    activityType: (d.activityTypeId && catalog.activityTypes.find((t) => t.id === d.activityTypeId)) || f.activityType,
    location: d.location ?? f.location,
    description: d.description || f.description,
    materials: d.materials ?? f.materials,
    billable: d.billable ?? f.billable,
    isTrip: d.isTrip || f.isTrip,
    tripDestination: d.tripDestination ?? f.tripDestination,
    participants: [...f.participants, ...d.participants.filter((p) => !f.participants.some((q) => q.id === p.id))],
    fromVoice: true,
  };
  const missing: string[] = [];
  if (formMinutes(form) === null) missing.push("ore");
  if (!form.customer) missing.push("cliente");
  if (!form.description) missing.push("descrizione");
  return { form, missing };
}

/** After saving: keep date, customer and project (several reports are often logged for the same day/customer). */
export const afterSave = (f: ReportForm): ReportForm => ({
  ...emptyForm(f.date),
  customer: f.customer,
  project: f.project,
  activityType: f.activityType,
  location: f.location,
});
