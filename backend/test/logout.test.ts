// Logout: a session that cannot be revoked must not look signed out. Redis failure is simulated on redis.set.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { buildApp } from "../src/core/app.js";
import { redis } from "../src/core/db.js";
import { env } from "../src/core/env.js";

env.DEMO_CROWD = "false";
const app = await buildApp();
after(() => app.close());

test("if the session cannot be revoked, logout fails and the session still works; a later logout signs out", async () => {
  const login = await app.inject({ method: "POST", url: "/api/auth/mock-sso", payload: { persona: "student" } });
  const cookie = login.cookies.map((c) => `${c.name}=${c.value}`).join("; ");
  const target = redis as unknown as { set: unknown };
  const realSet = target.set;
  target.set = async () => {
    throw new Error("redis down");
  };
  try {
    const failed = await app.inject({ method: "POST", url: "/api/auth/logout", headers: { cookie } });
    assert.equal(failed.statusCode, 500);
    assert.equal(failed.headers["set-cookie"], undefined, "the cookie is not cleared");
  } finally {
    target.set = realSet;
  }
  assert.equal((await app.inject({ method: "GET", url: "/api/auth/me", headers: { cookie } })).statusCode, 200, "still signed in");
  assert.equal((await app.inject({ method: "POST", url: "/api/auth/logout", headers: { cookie } })).statusCode, 200);
  assert.equal((await app.inject({ method: "GET", url: "/api/auth/me", headers: { cookie } })).statusCode, 401);
});
