import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import {
  FoundryConnection, FoundryIdentityError, FoundryUnavailableError, runPollCycle
} from "../lib/foundry-connection.mjs";

const SECRET = "fictional-secret";
const quiet = { error() {} };

function fakeSession({ userId = "AI", worldId = "world" } = {}) {
  return {
    userId, user: { name: "AI" }, world: { id: worldId }, alive: true, closed: false, calls: 0, error: null,
    async doc() {
      this.calls++;
      if (this.error) throw this.error;
      return [];
    },
    close() { this.closed = true; this.alive = false; }
  };
}

test("concurrent requests after a socket closes share one new login", async () => {
  const first = fakeSession();
  const second = fakeSession();
  let logins = 0;
  const connection = new FoundryConnection({ session: first, logger: quiet,
    login: async () => { logins++; await delay(5); return second; } });
  await connection.doc("get", "User", {});
  first.alive = false;
  await Promise.all([connection.doc("get", "User", {}), connection.doc("get", "ChatMessage", {}),
    connection.ensureConnected()]);
  assert.equal(logins, 1);
  assert.equal(first.closed, true);
  assert.equal(first.calls, 1); // nothing was sent on the closed socket
  assert.equal(second.calls, 2);
  assert.equal(connection.world.id, "world");
});

test("one failed request does not drop a working session", async () => {
  const session = fakeSession();
  const connection = new FoundryConnection({ session, logger: quiet, login: async () => assert.fail("no login") });
  session.error = new Error("Timeout modifyDocument");
  await assert.rejects(connection.doc("get", "ChatMessage", {}), /Timeout/);
  session.error = null;
  await connection.doc("get", "ChatMessage", {});
  session.error = new Error("Timeout modifyDocument");
  await assert.rejects(connection.doc("get", "ChatMessage", {}), /Timeout/);
  assert.equal(session.closed, false);
  assert.equal(await connection.ensureConnected(), session);
});

test("failed logins back off up to the cap without logging credentials", async () => {
  const logs = [];
  let now = 0, logins = 0;
  const connection = new FoundryConnection({
    logger: { error: line => logs.push(line) }, clock: () => now, secrets: [SECRET, ""], maxDelayMs: 4000,
    login: async () => {
      logins++;
      if (logins === 1) throw new Error(`login refused for ${SECRET}`);
      return null;
    }
  });
  const waits = [];
  for (let attempt = 1; attempt <= 5; attempt++) {
    await assert.rejects(connection.ensureConnected(), FoundryUnavailableError);
    assert.equal(logins, attempt);
    const wait = connection.nextAttemptAt - now;
    waits.push(wait);
    now += wait - 1;
    await assert.rejects(connection.doc("get", "User", {}), /next login attempt in 1 s/);
    assert.equal(logins, attempt);
    now += 1;
  }
  assert.deepEqual(waits, [1000, 2000, 4000, 4000, 4000]);
  const log = logs.join("\n");
  assert.ok(!log.includes(SECRET));
  assert.match(log, /attempt 1 failed: login refused for \[redacted\]; next attempt in 1 s/);
  assert.match(log, /attempt 2 failed: login rejected; next attempt in 2 s/);
});

test("a session rejected after login keeps backing off instead of looping", async () => {
  let now = 0, logins = 0;
  const connection = new FoundryConnection({ logger: quiet, clock: () => now, login: async () => {
    logins++;
    const session = fakeSession();
    session.error = new Error("Foundry rejected the request");
    return session;
  } });
  for (let i = 0; i < 2; i++) await assert.rejects(connection.doc("get", "User", {}), /rejected the request/);
  await assert.rejects(connection.doc("get", "User", {}), FoundryUnavailableError);
  assert.equal(logins, 1);
  now += 1000;
  for (let i = 0; i < 2; i++) await assert.rejects(connection.doc("get", "User", {}), /rejected the request/);
  assert.equal(logins, 2);
  assert.equal(connection.nextAttemptAt - now, 2000);
});

test("a new login into another world or account is refused for good", async () => {
  for (const other of [fakeSession({ userId: "another-user" }), fakeSession({ worldId: "another-world" })]) {
    const first = fakeSession();
    let logins = 0;
    const connection = new FoundryConnection({ session: first, logger: quiet,
      login: async () => { logins++; return other; } });
    first.alive = false;
    await assert.rejects(connection.ensureConnected(), FoundryIdentityError);
    assert.equal(other.closed, true);
    await assert.rejects(connection.doc("get", "User", {}), FoundryIdentityError);
    await assert.rejects(runPollCycle({ connection, logger: quiet,
      bridge: { poll: async () => assert.fail("must not poll") } }), FoundryIdentityError);
    assert.equal(logins, 1);
  }
});

test("a hung login is abandoned and its late session closed", async () => {
  const late = fakeSession();
  let finish;
  const connection = new FoundryConnection({ logger: quiet, loginTimeoutMs: 20,
    login: () => new Promise(resolve => { finish = resolve; }) });
  await assert.rejects(connection.ensureConnected(), /login timed out/);
  finish(late);
  await delay(0);
  assert.equal(late.closed, true);
});

test("closing the connection closes the session and stops new logins", async () => {
  const session = fakeSession();
  let logins = 0;
  const connection = new FoundryConnection({ session, logger: quiet,
    login: async () => { logins++; return fakeSession(); } });
  await connection.close();
  assert.equal(session.closed, true);
  await assert.rejects(connection.doc("get", "User", {}), FoundryUnavailableError);
  assert.equal(logins, 0);
});

test("a poll cycle logs ordinary failures but not known outages", async () => {
  const logs = [];
  const logger = { error: (...parts) => logs.push(parts) };
  const connection = { ensureConnected: async () => {} };
  await runPollCycle({ connection, logger,
    bridge: { poll: async () => { throw new FoundryUnavailableError("Foundry unavailable"); } } });
  assert.deepEqual(logs, []);
  await runPollCycle({ connection, logger, bridge: { poll: async () => { throw new Error("Unexpected chat data"); } } });
  assert.equal(logs.length, 1);
  assert.equal(logs[0][0], "[agent] polling failed; retrying next cycle");
});

test("the listener sends every request after startup through the reconnecting connection", () => {
  const listener = readFileSync(new URL("../listen.mjs", import.meta.url), "utf8");
  const after = listener.slice(listener.indexOf("new FoundryConnection("));
  assert.match(after, /login: \(\) => FoundrySession\.login\(AI_USER, AI_PASS, \{ adminPassword: ADMIN_PASS \}\)/);
  assert.match(after, /secrets: \[AI_PASS, ADMIN_PASS\]/);
  assert.match(after, /onReconnect: \(\) => chatReader\.reset\(\)/);
  assert.match(after, /runPollCycle\(\{ connection: foundry, bridge \}\)/);
  assert.doesNotMatch(after, /\bsession\.(?:doc|close)\b|sendIdempotentReply\(session\b/);
});
