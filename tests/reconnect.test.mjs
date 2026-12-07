import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { FoundryMessageBridge } from "../lib/bridge.mjs";
import { ChatHistoryReader } from "../lib/chat-reader.mjs";
import { loadState } from "../lib/checkpoint.mjs";
import { FoundryConnection, runPollCycle } from "../lib/foundry-connection.mjs";
import { sendIdempotentReply } from "../lib/reply-delivery.mjs";

const PASSWORD = "fictional-test-password";

// Synthetic Foundry server. A restart closes every socket opened before it. As
// with foundry.mjs, a request on a closed or silent socket is never
// acknowledged and fails with "Timeout modifyDocument".
class FakeFoundry {
  constructor() {
    Object.assign(this, { up: true, generation: 0, timestamp: 1_000_000, logins: 0, sessions: [],
      messages: [], loseNextReplyAck: false, world: { id: "test-world" },
      users: [{ _id: "AI", name: "AI", role: 3 }, { _id: "p1", name: "Player One", role: 1 },
        { _id: "p2", name: "Player Two", role: 1 }] });
  }
  whisper(id, author) {
    this.messages.push({ _id: id, author, content: id, whisper: ["AI"], timestamp: this.timestamp += 100 });
  }
  restart() { this.generation++; this.up = false; }
  start() { this.up = true; }
  async login(username, password) {
    this.logins++;
    if (!this.up) throw new Error("fetch failed", { cause: { code: "ECONNREFUSED" } });
    if (username !== "AI" || password !== PASSWORD) return null;
    const session = new FakeSession(this);
    this.sessions.push(session);
    return session;
  }
  replies() { return this.messages.filter(message => message.author === "AI"); }
  timestampOf(id) { return this.messages.find(message => message._id === id).timestamp; }
}

class FakeSession {
  constructor(server) {
    Object.assign(this, { server, generation: server.generation, closed: false, silent: false,
      chatQueries: [], userId: "AI", user: { id: "AI", name: "AI", role: 3 }, world: server.world });
  }
  get alive() { return !this.closed && this.server.up && this.generation === this.server.generation; }
  close() { this.closed = true; }
  async doc(action, type, operation = {}) {
    const server = this.server;
    if (!this.alive || this.silent) throw new Error("Timeout modifyDocument");
    if (action === "get" && type === "User") {
      const id = operation.query?._id;
      return server.users.filter(user => !id || user._id === id).map(user => ({ ...user }));
    }
    if (action === "get" && type === "ChatMessage") {
      this.chatQueries.push(operation.query);
      const since = operation.query?.timestamp?.$gte ?? 0;
      return structuredClone(server.messages.filter(message => message.timestamp >= since));
    }
    if (action === "create" && type === "ChatMessage") {
      const created = operation.data.map(data => ({ ...structuredClone(data), timestamp: server.timestamp += 100 }));
      if (created.some(doc => server.messages.some(message => message._id === doc._id))) {
        throw new Error("Duplicate ChatMessage ID");
      }
      server.messages.push(...created);
      if (server.loseNextReplyAck) {
        // The write lands, then Foundry restarts before acknowledging it.
        server.loseNextReplyAck = false;
        server.restart();
        server.start();
        throw new Error("Timeout modifyDocument");
      }
      return structuredClone(created);
    }
    throw new Error(`Unsupported ${action} ${type}`);
  }
}

// Same wiring as listen.mjs, with a fake clock and model.
async function startListener(t, server) {
  const directory = await mkdtemp(join(tmpdir(), "foundry-reconnect-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const stateFile = join(directory, "state.json");
  const logs = [];
  const logger = { error: (...parts) => logs.push(parts.map(part => part?.message ?? String(part)).join(" ")) };
  const clock = { now: 0 };
  const asked = [];
  const connection = new FoundryConnection({
    session: await server.login("AI", PASSWORD),
    login: () => server.login("AI", PASSWORD),
    secrets: [PASSWORD], logger, clock: () => clock.now, maxDelayMs: 4000,
    onReconnect: () => reader.reset()
  });
  const reader = new ChatHistoryReader({
    read: query => connection.doc("get", "ChatMessage", { query }), logger, clock: () => clock.now
  });
  const bridge = new FoundryMessageBridge({
    aiId: "AI", stateFile, logger, clock: () => clock.now,
    getSenderInfo: async id => {
      const user = (await connection.doc("get", "User", { query: { _id: id } })).find(u => u._id === id);
      if (!user) throw new Error("Sender permissions unavailable");
      return { name: user.name, role: user.role };
    },
    ask: async prompt => {
      const text = prompt.split("\n")[1];
      asked.push(text);
      return { text: `<p>answer: ${text}</p>`, sessionID: "ses_test" };
    },
    fetchMessages: failedSince => reader.fetch(failedSince),
    sendReply: (toId, html, requestId, receipt) => sendIdempotentReply(connection, "AI", toId, html, requestId, receipt)
  });
  await bridge.initialize();
  const cycle = async () => {
    await runPollCycle({ connection, bridge, logger });
    await bridge.waitForIdle();
  };
  return { clock, logs, asked, stateFile, cycle };
}

function assertOneReplyEach(server, recipients) {
  const replies = server.replies();
  const requestIds = replies.map(reply => reply.flags["foundry-ai-agent"].requestId);
  assert.deepEqual([...requestIds].sort(), Object.keys(recipients).sort());
  for (const reply of replies) {
    assert.deepEqual(reply.whisper, [recipients[reply.flags["foundry-ai-agent"].requestId]]);
  }
}

test("after a Foundry restart the listener logs in again and answers every whisper once", async t => {
  const server = new FakeFoundry();
  server.whisper("history", "p1");
  const listener = await startListener(t, server);
  server.whisper("w1", "p1");
  await listener.cycle();
  assertOneReplyEach(server, { w1: "p1" });

  server.restart();
  await listener.cycle(); // closed socket detected at once; the first login fails
  assert.equal(server.logins, 2);
  listener.clock.now += 999;
  await listener.cycle(); // still within the 1 s backoff
  assert.equal(server.logins, 2);
  listener.clock.now += 1;
  await listener.cycle(); // second failure; the next attempt waits 2 s
  assert.equal(server.logins, 3);

  // Players whisper once Foundry is back, before the bridge logs in again.
  server.start();
  server.whisper("w2", "p1");
  server.whisper("w3", "p2");
  server.whisper("w4", "p1");
  listener.clock.now += 1999;
  await listener.cycle();
  assert.equal(server.logins, 3);
  listener.clock.now += 1;
  await listener.cycle();
  assert.equal(server.logins, 4);
  await listener.cycle(); // nothing left to answer

  assertOneReplyEach(server, { w1: "p1", w2: "p1", w3: "p2", w4: "p1" });
  assert.deepEqual([...listener.asked].sort(), ["w1", "w2", "w3", "w4"]);
  assert.deepEqual(listener.asked.filter(text => text !== "w3"), ["w1", "w2", "w4"]);
  const state = await loadState(listener.stateFile);
  assert.equal(state.senderCursors.p1.lastTimestamp, server.timestampOf("w4"));
  assert.equal(state.senderCursors.p2.lastTimestamp, server.timestampOf("w3"));
  assert.deepEqual(state.requestJournal, {});

  const [first, second] = server.sessions;
  assert.equal(server.sessions.length, 2);
  assert.equal(first.closed, true);
  assert.deepEqual(second.chatQueries[0], {}); // full reread, as on startup
  const log = listener.logs.join("\n");
  assert.match(log, /Foundry connection lost \(socket disconnected\); logging in again/);
  assert.match(log, /Foundry login attempt 1 failed: fetch failed \(ECONNREFUSED\); next attempt in 1 s/);
  assert.match(log, /reconnected to Foundry as AI \(AI\) after 3 login attempt\(s\) and 3 s/);
  assert.equal(listener.logs.filter(line => /verified server-side chat timestamp filtering/.test(line)).length, 2);
  assert.doesNotMatch(log, /polling failed/);
  assert.ok(!log.includes(PASSWORD));
});

test("repeated timeouts on a socket that still looks connected lead to a new login", async t => {
  const server = new FakeFoundry();
  server.whisper("history", "p1");
  const listener = await startListener(t, server);
  server.whisper("w1", "p1");
  await listener.cycle();

  const [stale] = server.sessions;
  stale.silent = true; // half-open connection: nothing is acknowledged any more
  server.whisper("w2", "p2");
  await listener.cycle(); // the filtered read and the full read both time out
  assert.equal(stale.closed, true);
  assert.equal(server.logins, 1);
  await listener.cycle();
  assert.equal(server.logins, 2);

  assertOneReplyEach(server, { w1: "p1", w2: "p2" });
  assert.deepEqual(listener.asked, ["w1", "w2"]);
  assert.equal((await loadState(listener.stateFile)).senderCursors.p2.lastTimestamp, server.timestampOf("w2"));
  const log = listener.logs.join("\n");
  assert.match(log, /Foundry connection lost \(2 consecutive failed requests, last: Timeout modifyDocument\)/);
  assert.match(log, /reconnected to Foundry as AI \(AI\) after 1 login attempt\(s\)/);
  assert.equal(listener.logs.filter(line => /polling failed; retrying next cycle/.test(line)).length, 1);
});

test("a reply written just before a restart is not whispered twice after the new login", async t => {
  const server = new FakeFoundry();
  server.whisper("history", "p1");
  const listener = await startListener(t, server);
  server.loseNextReplyAck = true;
  server.whisper("w1", "p1");
  await listener.cycle();
  assert.equal(server.replies().length, 1);
  assert.equal((await loadState(listener.stateFile)).requestJournal.p1.phase, "reply");

  await listener.cycle(); // new login; the journaled reply is found, not created again
  await listener.cycle();
  assertOneReplyEach(server, { w1: "p1" });
  assert.deepEqual(listener.asked, ["w1"]);
  const state = await loadState(listener.stateFile);
  assert.deepEqual(state.requestJournal, {});
  assert.equal(state.senderCursors.p1.lastTimestamp, server.timestampOf("w1"));
  assert.equal(server.logins, 2);
});
