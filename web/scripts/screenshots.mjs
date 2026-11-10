// UI screenshots with mocked API and fake login (no backend needed):
//   VITE_FAKE_AUTH=true npx vite build --outDir dist-shots && npx vite preview --outDir dist-shots --port 4173 &
//   node scripts/screenshots.mjs [outDir]
import { mkdir } from "node:fs/promises";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE_URL ?? "http://localhost:4173";
const OUT = process.argv[2] ?? "screenshots";
await mkdir(OUT, { recursive: true });

const today = new Date();
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const day = (n) => iso(new Date(today.getFullYear(), today.getMonth(), today.getDate() - n));

const catalog = {
  customers: [
    { id: 1, name: "Acme Industrie S.p.A.", code: "ACM" },
    { id: 2, name: "Rossi Costruzioni", code: "RSC" },
    { id: 3, name: "Ospedale San Carlo", code: "OSC" },
  ],
  projects: [
    { id: 10, name: "Impianto antincendio stabilimento Nord", code: "P-001", customerId: 1, customerName: "Acme Industrie S.p.A." },
    { id: 11, name: "Manutenzione programmata 2026", code: "P-002", customerId: 3, customerName: "Ospedale San Carlo" },
  ],
  activityTypes: [
    { id: 1, name: "Intervento tecnico" },
    { id: 2, name: "Installazione" },
    { id: 3, name: "Manutenzione" },
  ],
  aiEnabled: true,
};
const act = (id, d, s, e, min, c, p, t, desc, extra = {}) => ({
  id, workDate: day(d), startTime: s, endTime: e, minutes: min,
  hours: `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`,
  customerName: c, projectName: p, activityTypeName: t, description: desc, billable: true, source: "manual",
  createdAt: new Date().toISOString(), ...extra,
});
const activities = [
  act(1, 0, "08:30", "12:00", 210, "Acme Industrie S.p.A.", "Impianto antincendio stabilimento Nord", "Manutenzione", "Sostituito sensore fumo zona B, verifica centralina e prova allarme.", { source: "voice", materials: "Sensore fumo SD-200" }),
  act(2, 0, "13:30", "17:00", 210, "Rossi Costruzioni", null, "Intervento tecnico", "Sopralluogo cantiere, rilievo misure per nuovo quadro elettrico.", { tripId: 5, tripStatus: "pending" }),
  act(3, 1, "09:00", "18:00", 480, "Ospedale San Carlo", "Manutenzione programmata 2026", "Manutenzione", "Manutenzione trimestrale gruppi di continuità, sostituzione batterie UPS piano 2."),
  act(4, 2, null, null, 240, null, null, "Formazione", "Corso aggiornamento sicurezza PES/PAV.", { billable: false }),
];
const trips = [
  { id: 7, tripDate: day(1), destination: "Bergamo, stabilimento Acme", customerName: "Acme Industrie S.p.A.", startTime: "07:30", endTime: "17:30",
    description: "Collaudo impianto antincendio", status: "pending", myStatus: "pending", myRole: "participant",
    organizer: { id: 2, name: "Luigi Verdi", email: "luigi.verdi@azienda.it" },
    participants: [
      { userId: 2, name: "Luigi Verdi", email: "l", role: "organizer", status: "confirmed" },
      { userId: 1, name: "Mario Rossi", email: "m", role: "participant", status: "pending" },
      { userId: 3, name: "Anna Bianchi", email: "a", role: "participant", status: "confirmed" },
    ] },
  { id: 5, tripDate: day(0), destination: "Torino, cantiere Rossi", customerName: "Rossi Costruzioni", startTime: "13:30", endTime: "17:00",
    status: "partially_confirmed", myStatus: "confirmed", myRole: "organizer",
    organizer: { id: 1, name: "Mario Rossi", email: "m" },
    participants: [
      { userId: 1, name: "Mario Rossi", email: "m", role: "organizer", status: "confirmed" },
      { userId: 2, name: "Luigi Verdi", email: "l", role: "participant", status: "confirmed" },
      { userId: 3, name: "Anna Bianchi", email: "a", role: "participant", status: "rejected", note: "Ero in ferie" },
    ] },
];
const draft = {
  workDate: day(0), startTime: "08:30", endTime: "12:00", minutes: 210, customerId: 1, projectId: 10, activityTypeId: 3,
  location: "Bergamo", description: "Manutenzione impianto antincendio: sostituito sensore fumo zona B e verificata la centralina.",
  materials: "Sensore fumo SD-200", billable: null, isTrip: true, tripDestination: "Bergamo",
  participants: [{ id: 2, name: "Luigi Verdi", email: "luigi.verdi@azienda.it" }],
};

async function mock(page) {
  await page.route("**/config.json", (r) => r.fulfill({ json: { msalClientId: "x", tenantId: "t", apiScope: "s", aiEnabled: true, pushPublicKey: "k" } }));
  await page.route("**/api/**", (route) => {
    const url = new URL(route.request().url());
    const p = url.pathname;
    const json = (body) => route.fulfill({ json: body });
    if (p === "/api/catalog") return json(catalog);
    if (p === "/api/activities") return json(url.searchParams.get("from") === url.searchParams.get("to") ? activities.filter((a) => a.workDate === url.searchParams.get("from")) : activities);
    if (p === "/api/trips") return json(url.searchParams.get("scope") === "pending" ? trips.slice(0, 1) : trips);
    if (p === "/api/reports/draft") return json(draft);
    if (p === "/api/me") return json({ id: 1, email: "mario.rossi@azienda.it", name: "Mario Rossi", preferences: { reminderTimes: ["12:30", "17:30"], weekdaysOnly: true, emailReminders: true, emailConfirmations: true, pushReminders: true, timeZone: "Europe/Rome" } });
    if (p === "/api/leaves") return json([
      { id: 1, leaveType: "Ferie", from: "2026-12-24", to: "2026-12-31", days: 4, status: "approved" },
      { id: 2, leaveType: "Permesso", from: day(-3), to: day(-3), hours: "02:00", status: "pending", reason: "Visita medica" },
    ]);
    if (p === "/api/users") return json([{ id: 2, name: "Luigi Verdi", email: "luigi.verdi@azienda.it" }, { id: 3, name: "Anna Bianchi", email: "anna.bianchi@azienda.it" }]);
    return json({});
  });
}

const browser = await chromium.launch();
const errors = [];
for (const [name, viewport, mobile] of [["desktop", { width: 1366, height: 900 }, false], ["iphone", { width: 390, height: 844 }, true]]) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile, locale: "it-IT", timezoneId: "Europe/Rome" });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(`${name}: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && errors.push(`${name} console: ${m.text()}`));
  await mock(page);

  await page.goto(`${BASE}/`);
  await page.getByText("Rapportini del giorno").waitFor();
  await page.screenshot({ path: `${OUT}/${name}-rapportino.png`, fullPage: !mobile });

  await page.getByPlaceholder(/Stamattina/).fill("Stamattina dalle 8:30 alle 12 da Acme a Bergamo, manutenzione antincendio, sostituito sensore fumo, ero con Luigi Verdi");
  await page.getByRole("button", { name: /Compila il rapportino/ }).click();
  await page.getByText(/Compilato dall'assistente/).waitFor();
  await page.screenshot({ path: `${OUT}/${name}-rapportino-compilato.png`, fullPage: true });

  for (const [path, file, wait] of [["/trasferte", "trasferte", "Da confermare"], ["/riepilogo", "riepilogo", "Totale"], ["/impostazioni", "impostazioni", "Promemoria"]]) {
    await page.goto(`${BASE}${path}`);
    await page.getByText(wait, { exact: false }).first().waitFor();
    await page.screenshot({ path: `${OUT}/${name}-${file}.png`, fullPage: !mobile });
  }
  await ctx.close();
}
await browser.close();
if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}
console.log("screenshots in", OUT);
