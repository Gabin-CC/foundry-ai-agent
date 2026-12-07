// Keep the listener's Foundry session usable across Foundry restarts.
// The Foundry client (foundry-vtt-mcp-server/src/foundry.mjs) opens its socket
// with `reconnection: false`. After a restart, socket.io buffers every request
// on the closed socket and each one only fails with the client's 30 s
// "Timeout <event>", forever. Detect that state, log in again with bounded
// backoff and let the bridge resume from its saved chat checkpoints.

/** No usable Foundry session right now; the next cycle tries again. */
export class FoundryUnavailableError extends Error {
  constructor(message) {
    super(message);
    this.name = "FoundryUnavailableError";
  }
}

/** A new login reached another world or assistant account: never mix checkpoints. */
export class FoundryIdentityError extends Error {
  constructor(message) {
    super(message);
    this.name = "FoundryIdentityError";
  }
}

export function redactSecrets(text, secrets = []) {
  let result = String(text ?? "");
  for (const secret of secrets) {
    if (typeof secret === "string" && secret) result = result.split(secret).join("[redacted]");
  }
  return result;
}

// One short log line: no stack, request body or credential.
function summarize(error, secrets) {
  const code = error?.cause?.code ?? error?.code;
  let text = redactSecrets(error?.message || error || "unknown error", secrets)
    .replace(/\s+/g, " ").trim().slice(0, 200);
  if (typeof code === "string" && code && !text.includes(code)) text += ` (${redactSecrets(code, secrets)})`;
  return text || "unknown error";
}

// foundry.mjs exposes `alive` (socket.connected); other clients rely on failures only.
const disconnected = session => "alive" in session && !session.alive;
const identityOf = session => ({ userId: session.userId ?? null, worldId: session.world?.id ?? null });

function closeQuietly(session) {
  try {
    void Promise.resolve(session?.close?.()).catch(() => {});
  } catch {
    // Closing a dead socket must not mask the original failure.
  }
}

export class FoundryConnection {
  constructor({ login, session = null, logger = console, clock = Date.now, secrets = [],
    onReconnect = () => {}, minDelayMs = 1000, maxDelayMs = 30000, failureLimit = 2,
    loginTimeoutMs = 60000 }) {
    if (typeof login !== "function") throw new TypeError("FoundryConnection requires a login function");
    if (!(minDelayMs > 0 && maxDelayMs >= minDelayMs && loginTimeoutMs > 0 &&
        Number.isInteger(failureLimit) && failureLimit > 0)) {
      throw new RangeError("Invalid Foundry reconnection settings");
    }
    Object.assign(this, { login, logger, clock, secrets, onReconnect, minDelayMs, maxDelayMs,
      failureLimit, loginTimeoutMs });
    this.current = session;
    this.identity = session ? identityOf(session) : null;
    this.lastWorld = session?.world ?? null;
    this.failures = 0;      // consecutive failed requests on the current session
    this.attempts = 0;      // logins since a session last completed a request
    this.nextAttemptAt = 0;
    this.lostAt = null;
    this.connecting = null;
    this.fatal = null;
    this.closed = false;
  }

  // Reply IDs hash the world ID; it cannot change without a FoundryIdentityError.
  get world() {
    return this.current?.world ?? this.lastWorld;
  }

  backoffMs() {
    return Math.min(this.maxDelayMs, this.minDelayMs * 2 ** Math.min(Math.max(this.attempts - 1, 0), 20));
  }

  /** Return a live session, logging in again (single flight) once the backoff allows it. */
  async ensureConnected() {
    if (this.fatal) throw this.fatal;
    if (this.closed) throw new FoundryUnavailableError("Foundry connection closed");
    const session = this.current;
    if (session && !disconnected(session)) return session;
    if (session) this.markLost(session, "socket disconnected");
    if (!this.connecting) {
      const wait = this.nextAttemptAt - this.clock();
      if (wait > 0) throw new FoundryUnavailableError(`Foundry unavailable; next login attempt in ${Math.ceil(wait / 1000)} s`);
      this.connecting = this.reconnect().finally(() => { this.connecting = null; });
    }
    return this.connecting;
  }

  async doc(action, type, operation) {
    const session = await this.ensureConnected();
    try {
      const result = await session.doc(action, type, operation);
      if (session === this.current) this.failures = this.attempts = 0;
      return result;
    } catch (error) {
      this.recordFailure(session, error);
      throw error;
    }
  }

  // Requests are never retried here: callers already retry idempotently.
  recordFailure(session, error) {
    if (session !== this.current) return;
    if (disconnected(session)) return this.markLost(session, "socket disconnected");
    this.failures++;
    if (this.failures >= this.failureLimit) {
      this.markLost(session, `${this.failures} consecutive failed requests, last: ${summarize(error, this.secrets)}`);
    }
  }

  markLost(session, reason) {
    if (session !== this.current) return;
    this.current = null;
    this.failures = 0;
    this.lostAt ??= this.clock();
    // A session that never completed a request does not reset the backoff.
    const delay = this.attempts ? this.backoffMs() : 0;
    this.nextAttemptAt = this.clock() + delay;
    this.logger.error(`[agent] Foundry connection lost (${reason}); logging in again` +
      (delay ? ` in ${Math.ceil(delay / 1000)} s` : ""));
    closeQuietly(session);
  }

  async reconnect() {
    this.attempts++;
    let session;
    try {
      session = await this.timedLogin();
    } catch (error) {
      throw this.retryLater(summarize(error, this.secrets));
    }
    if (this.closed) {
      closeQuietly(session);
      throw new FoundryUnavailableError("Foundry connection closed");
    }
    if (!session) throw this.retryLater("login rejected");
    if (disconnected(session)) {
      closeQuietly(session);
      throw this.retryLater("socket closed during login");
    }
    const identity = identityOf(session);
    if (this.identity && (identity.userId !== this.identity.userId || identity.worldId !== this.identity.worldId)) {
      closeQuietly(session);
      this.fatal = new FoundryIdentityError("Foundry world or assistant account changed after logging in again");
      this.logger.error(`[agent] ${this.fatal.message}; this process will not use it`);
      throw this.fatal;
    }
    const downtime = this.lostAt === null ? "" : ` and ${Math.round((this.clock() - this.lostAt) / 1000)} s`;
    Object.assign(this, { current: session, identity, lastWorld: session.world ?? null, failures: 0,
      nextAttemptAt: 0, lostAt: null });
    this.logger.error(`[agent] reconnected to Foundry as ${session.user?.name ?? "?"} (${session.userId}) ` +
      `after ${this.attempts} login attempt(s)${downtime}; resuming from saved chat checkpoints`);
    try {
      this.onReconnect(session);
    } catch (error) {
      this.logger.error(`[agent] reconnection hook failed: ${summarize(error, this.secrets)}`);
    }
    return session;
  }

  retryLater(reason) {
    const delay = this.backoffMs();
    this.nextAttemptAt = this.clock() + delay;
    this.logger.error(`[agent] Foundry login attempt ${this.attempts} failed: ${reason}; ` +
      `next attempt in ${Math.ceil(delay / 1000)} s`);
    return new FoundryUnavailableError(`Foundry unavailable: ${reason}`);
  }

  // A hung HTTP or socket step must not stall the listener forever.
  timedLogin() {
    const attempt = Promise.resolve().then(() => this.login());
    let timer;
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`login timed out after ${Math.ceil(this.loginTimeoutMs / 1000)} s`)),
        this.loginTimeoutMs);
    });
    return Promise.race([attempt, deadline]).finally(() => clearTimeout(timer)).catch(error => {
      // A login completing after its deadline must not leave a socket open.
      attempt.then(closeQuietly, () => {});
      throw error;
    });
  }

  close() {
    this.closed = true;
    const session = this.current;
    this.current = null;
    return session?.close?.();
  }
}

/** One listener cycle: restore a lost Foundry session, then poll. Outages are
 * logged by the connection; only a changed Foundry identity is fatal. */
export async function runPollCycle({ connection, bridge, logger = console }) {
  try {
    await connection.ensureConnected();
    await bridge.poll();
  } catch (error) {
    if (error instanceof FoundryIdentityError) throw error;
    if (!(error instanceof FoundryUnavailableError)) logger.error("[agent] polling failed; retrying next cycle", error);
  }
}
