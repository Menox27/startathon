// Session revocation: a logged-out cookie must stop working at once, not at token expiry.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { buildApp } from "../src/core/app.js";
import { env } from "../src/core/env.js";

env.DEMO_CROWD = "false";
const app = await buildApp();
after(() => app.close());

const login = async (persona: string) => {
  const res = await app.inject({ method: "POST", url: "/api/auth/mock-sso", payload: { persona } });
  assert.equal(res.statusCode, 200);
  return res.cookies.map((c) => `${c.name}=${c.value}`).join("; ");
};
const me = (cookie: string) => app.inject({ url: "/api/auth/me", headers: { cookie } });

test("logout revokes the session: the old cookie is rejected everywhere", async () => {
  const cookie = await login("prof");
  assert.equal((await me(cookie)).statusCode, 200);
  assert.equal((await app.inject({ method: "POST", url: "/api/auth/logout", headers: { cookie } })).statusCode, 200);
  assert.equal((await me(cookie)).statusCode, 401);
  const publish = await app.inject({
    method: "POST",
    url: "/api/presence/professor",
    headers: { cookie },
    payload: { buildingId: "rundbau", status: "BUSY", visibility: "ALL", ttlMinutes: 60 },
  });
  assert.equal(publish.statusCode, 401);
});

test("a new login after logout works, and logging out one session leaves another one valid", async () => {
  const first = await login("student");
  const second = await login("student");
  await app.inject({ method: "POST", url: "/api/auth/logout", headers: { cookie: first } });
  assert.equal((await me(first)).statusCode, 401);
  assert.equal((await me(second)).statusCode, 200);
});
