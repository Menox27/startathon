// Tenant theme: WCAG AA contrast check, office-only writes, public read, and default fallback. Seeded database.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { buildApp } from "../src/core/app.js";
import { prisma } from "../src/core/db.js";
import { env } from "../src/core/env.js";
import { checkTheme, contrast, DEFAULT_THEME, type Theme } from "../src/domain/theme.js";

env.DEMO_CROWD = "false";
const app = await buildApp();
const cookies: Record<string, string> = {};

async function login(persona: string) {
  const res = await app.inject({ method: "POST", url: "/api/auth/mock-sso", payload: { persona } });
  cookies[persona] = res.cookies.map((c) => `${c.name}=${c.value}`).join("; ");
}
const put = (persona: string, payload: object) => app.inject({ method: "PUT", url: "/api/theme", payload, headers: { cookie: cookies[persona] } });
const body = (theme: Theme, name = "Test-Hochschule") => ({ name, theme });

before(async () => {
  for (const p of ["office", "student"]) await login(p);
  await prisma.tenant.deleteMany({ where: { id: "default" } });
});
after(async () => {
  await prisma.tenant.deleteMany({ where: { id: "default" } });
  await app.close();
});

test("the built-in default theme passes WCAG AA for every checked pair", () => {
  const r = checkTheme(DEFAULT_THEME as Theme);
  assert.deepEqual(r.failures, []);
});

test("contrast maths matches known WCAG values: black on white is 21:1, white on white is 1:1", () => {
  assert.ok(Math.abs(contrast("#000000", "#ffffff") - 21) < 0.01);
  assert.ok(Math.abs(contrast("#ffffff", "#ffffff") - 1) < 0.01);
});

test("a light grey text on white is refused, with the failing pair and its ratio", async () => {
  const bad = { ...DEFAULT_THEME, mutedForeground: "#a0a0a0", background: "#ffffff" };
  const res = await put("office", body(bad as Theme));
  assert.equal(res.statusCode, 422);
  const failures = res.json().details.failures as { pair: string; ratio: number; required: number }[];
  assert.ok(failures.some((f) => f.pair === "muted text on background" && f.ratio < 4.5 && f.required === 4.5));
  assert.equal(await prisma.tenant.count({ where: { id: "default" } }), 0, "nothing stored");
});

test("primary button text needs 4.5:1, a control against the background needs 3:1", () => {
  // white text on a mid blue passes 4.5 only if the blue is dark enough
  const lightBlue = { ...DEFAULT_THEME, primary: "#7aa2ff" } as Theme;
  assert.ok(checkTheme(lightBlue).failures.some((f) => f.pair === "text on primary buttons"));
  const paleButBold = { ...DEFAULT_THEME, primary: "#f2f2f2", primaryForeground: "#000000", background: "#ffffff" } as Theme;
  assert.ok(checkTheme(paleButBold).failures.some((f) => f.pair === "primary control against background"));
});

test("malformed colours are rejected by the schema", async () => {
  assert.equal((await put("office", body({ ...DEFAULT_THEME, primary: "blue" } as Theme))).statusCode, 400);
  assert.equal((await put("office", body({ ...DEFAULT_THEME, primary: "#123" } as Theme))).statusCode, 400);
  assert.equal((await put("office", { name: "x", theme: { ...DEFAULT_THEME, extra: "#000000" } })).statusCode, 400, "unknown keys");
});

test("only the office changes the theme; anyone can read it, without signing in", async () => {
  assert.equal((await put("student", body(DEFAULT_THEME as Theme))).statusCode, 403);
  const anon = await app.inject({ method: "GET", url: "/api/theme" });
  assert.equal(anon.statusCode, 200);
  assert.equal(anon.json().theme.primary, DEFAULT_THEME.primary, "default until the office saves one");
});

test("an accessible theme is saved and served to everyone", async () => {
  const good = { ...DEFAULT_THEME, primary: "#1d3fa8", primaryForeground: "#ffffff" } as Theme;
  const res = await put("office", body(good, "Hochschule Beispiel"));
  assert.equal(res.statusCode, 200);
  const read = await app.inject({ method: "GET", url: "/api/theme" });
  assert.equal(read.json().name, "Hochschule Beispiel");
  assert.equal(read.json().theme.primary, "#1d3fa8");
});

test("the browser may send PUT to the theme endpoint (CORS preflight allows it)", async () => {
  const res = await app.inject({
    method: "OPTIONS",
    url: "/api/theme",
    headers: { origin: env.FRONTEND_ORIGIN, "access-control-request-method": "PUT" },
  });
  assert.ok(String(res.headers["access-control-allow-methods"]).includes("PUT"));
});
