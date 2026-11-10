import { describe, expect, test } from "vitest";
import type { Catalog, ReportDraft } from "../api/types";
import { applyDraft, emptyForm, toRequest, validate, withCustomer, withProject } from "./report";

const catalog: Catalog = {
  customers: [
    { id: 1, name: "Acme" },
    { id: 2, name: "Rossi" },
  ],
  projects: [{ id: 10, name: "Antincendio", customerId: 1, customerName: "Acme" }],
  activityTypes: [{ id: 3, name: "Manutenzione" }],
  aiEnabled: true,
};

const draft: ReportDraft = {
  workDate: "2026-11-09",
  startTime: "08:30",
  endTime: "12:00",
  minutes: 210,
  customerId: null,
  projectId: 10,
  activityTypeId: 3,
  location: "Milano",
  description: "Sostituito sensore",
  materials: "Sensore fumo",
  billable: null,
  isTrip: true,
  tripDestination: "Milano",
  participants: [{ id: 7, name: "Luigi", email: "l@x.it" }],
};

describe("report form", () => {
  test("applyDraft fills recognised fields and derives the customer from the project", () => {
    const { form, missing } = applyDraft(emptyForm("2026-11-10"), draft, catalog);
    expect(form.date).toBe("2026-11-09");
    expect(form.customer?.name).toBe("Acme");
    expect(form.project?.id).toBe(10);
    expect(form.activityType?.name).toBe("Manutenzione");
    expect(form.billable).toBe(true); // unchanged when the draft says nothing
    expect(form.participants.map((p) => p.id)).toEqual([7]);
    expect(missing).toEqual([]);
  });

  test("applyDraft reports what is missing", () => {
    const { missing } = applyDraft(
      emptyForm(),
      { ...draft, startTime: null, endTime: null, minutes: null, projectId: null, description: "" },
      catalog,
    );
    expect(missing).toEqual(["ore", "cliente", "descrizione"]);
  });

  test("validation", () => {
    const f = { ...emptyForm("2026-11-10"), description: "x" };
    expect(validate({ ...f, duration: "3:30" }, "2026-11-10")).toEqual({});
    expect(validate({ ...f, duration: "" }, "2026-11-10").time).toBeDefined();
    expect(validate({ ...f, startTime: "12:00", endTime: "11:00" }, "2026-11-10").time).toMatch(/fine/);
    expect(validate({ ...f, duration: "1", date: "2026-11-11" }, "2026-11-10").date).toBeDefined();
    expect(validate({ ...f, duration: "1", isTrip: true }, "2026-11-10").destination).toBeDefined();
  });

  test("toRequest: times win over duration; trip with participant ids", () => {
    const f = {
      ...applyDraft(emptyForm("2026-11-10"), draft, catalog).form,
      duration: "9:00",
    };
    const r = toRequest(f);
    expect(r).toMatchObject({
      workDate: "2026-11-09",
      startTime: "08:30",
      endTime: "12:00",
      minutes: 210,
      customerId: 1,
      projectId: 10,
      source: "voice",
      trip: { destination: "Milano", participantIds: [7] },
    });
  });

  test("customer/project consistency", () => {
    const withP = withProject(emptyForm(), catalog.projects[0], catalog);
    expect(withP.customer?.id).toBe(1);
    expect(withCustomer(withP, catalog.customers[1]).project).toBeNull();
    expect(withCustomer(withP, catalog.customers[0]).project?.id).toBe(10);
  });
});
