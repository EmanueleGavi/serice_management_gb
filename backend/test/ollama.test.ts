import assert from "node:assert/strict";
import { test } from "node:test";
import { buildPrompt, OllamaClient, OllamaError } from "../src/ollama.js";

test("OllamaClient calls /api/chat with model, schema and no streaming", async () => {
  let seen: { url: string; body: any } | undefined;
  const fetchImpl = (async (url: string, init: RequestInit) => {
    seen = { url, body: JSON.parse(String(init.body)) };
    return new Response(JSON.stringify({ message: { content: '{"description":"ok","isTrip":false,"participantIds":[]}' } }));
  }) as unknown as typeof fetch;
  const client = new OllamaClient("http://ollama.local:11434/", "llama3.1:8b", 5000, fetchImpl);
  const out = await client.chatJson("sys", "user", { type: "object" });
  assert.deepEqual(out, { description: "ok", isTrip: false, participantIds: [] });
  assert.equal(seen!.url, "http://ollama.local:11434/api/chat");
  assert.equal(seen!.body.model, "llama3.1:8b");
  assert.equal(seen!.body.stream, false);
  assert.deepEqual(seen!.body.format, { type: "object" });
  assert.deepEqual(seen!.body.messages.map((m: any) => m.role), ["system", "user"]);
});

test("OllamaClient errors", async () => {
  const down = new OllamaClient("http://x", "m", 1000, (async () => {
    throw new Error("ECONNREFUSED");
  }) as unknown as typeof fetch);
  await assert.rejects(down.chatJson("s", "u", {}), OllamaError);
  const notJson = new OllamaClient("http://x", "m", 1000, (async () =>
    new Response(JSON.stringify({ message: { content: "ciao" } }))) as unknown as typeof fetch);
  await assert.rejects(notJson.chatJson("s", "u", {}), /JSON/);
});

test("prompt contains today's date and the catalog ids", () => {
  const p = buildPrompt({
    today: "2026-11-10",
    customers: [{ id: 7, name: "Acme" }],
    projects: [{ id: 3, name: "Impianto", customerName: "Acme" }],
    activityTypes: [{ id: 1, name: "Manutenzione" }],
    colleagues: [{ id: 9, name: "Luigi Verdi", email: "l@gb.it" }],
  });
  assert.match(p, /martedì 2026-11-10/);
  assert.match(p, /7: Acme/);
  assert.match(p, /3: Impianto - Acme/);
  assert.match(p, /9: Luigi Verdi/);
});
