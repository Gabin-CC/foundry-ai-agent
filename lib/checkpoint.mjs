import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, unlink, open } from "node:fs/promises";
import { dirname } from "node:path";

const STATE_VERSION = 1;

export function messageTimestamp(message) {
  const value = message?.timestamp ?? message?._stats?.createdTime;
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

export function orderedMessages(messages) {
  if (!Array.isArray(messages)) throw new TypeError("Expected an array of Foundry chat messages");
  return messages
    .filter(message => typeof message?._id === "string" && messageTimestamp(message) !== null)
    .sort((a, b) => messageTimestamp(a) - messageTimestamp(b) || a._id.localeCompare(b._id));
}

export function emptyState() {
  return { version: STATE_VERSION, opencodeSessionFormat: "v2", lastTimestamp: 0,
    seenAtTimestamp: [], threads: {}, senderCursors: {}, requestJournal: {}, reconciliationHolds: {}, lastEvidence: {} };
}

// Older checkpoints may contain V1 OpenCode session IDs. Do not try to
// migrate or reuse them. Retain Foundry cursors to avoid replaying history.
export function discardV1Sessions(state) {
  if (state.opencodeSessionFormat === "v2") return state;
  return { ...state, opencodeSessionFormat: "v2", threads: {} };
}

export function isUnprocessed(state, message) {
  const timestamp = messageTimestamp(message);
  if (timestamp === null || typeof message?._id !== "string") return false;
  return timestamp > state.lastTimestamp ||
    (timestamp === state.lastTimestamp && !state.seenAtTimestamp.includes(message._id));
}

export function advanceState(state, message) {
  const timestamp = messageTimestamp(message);
  if (timestamp === null || !message?._id) throw new TypeError("Message needs an ID and timestamp");
  if (timestamp > state.lastTimestamp) {
    return { ...state, lastTimestamp: timestamp, seenAtTimestamp: [message._id] };
  }
  if (timestamp === state.lastTimestamp && !state.seenAtTimestamp.includes(message._id)) {
    return { ...state, seenAtTimestamp: [...state.seenAtTimestamp, message._id] };
  }
  return state;
}

export function bootstrapState(messages) {
  return orderedMessages(messages).reduce(advanceState, emptyState());
}

// The original global checkpoint becomes the baseline for senders that have
// not yet received a separate cursor. This preserves v1 state after upgrades.
export function cursorForSender(state, sender) {
  return state.senderCursors?.[sender] || {
    lastTimestamp: state.lastTimestamp,
    seenAtTimestamp: state.seenAtTimestamp
  };
}

export function isUnprocessedForSender(state, sender, message) {
  return isUnprocessed(cursorForSender(state, sender), message);
}

export function advanceSenderState(state, sender, message, thread) {
  const nextCursor = advanceState(cursorForSender(state, sender), message);
  const threads = { ...state.threads };
  if (thread) threads[sender] = thread; else delete threads[sender];
  return {
    ...state,
    senderCursors: {
      ...state.senderCursors,
      [sender]: { lastTimestamp: nextCursor.lastTimestamp, seenAtTimestamp: nextCursor.seenAtTimestamp }
    },
    threads
  };
}

const validIdentity = value => value && typeof value.worldId === "string" && value.worldId.trim() &&
  typeof value.aiId === "string" && value.aiId.trim() &&
  (value.deploymentScope === undefined || /^[a-f0-9]{64}$/.test(value.deploymentScope));

// Binding a pre-existing, unbound file is an explicit operator migration,
// not evidence of its provenance. Never discard an unresolved request.
export function bindCheckpointIdentity(state, identity, { adoptLegacy = false } = {}) {
  if (!validIdentity(identity)) throw Error("Missing verified checkpoint identity");
  if (state.identity) {
    if (!validIdentity(state.identity) || state.identity.worldId !== identity.worldId || state.identity.aiId !== identity.aiId)
      throw Error("Checkpoint belongs to another Foundry world or assistant account");
    if (state.identity.deploymentScope === identity.deploymentScope) return state;
    if (state.identity.deploymentScope !== undefined || identity.deploymentScope === undefined)
      throw Error("Checkpoint belongs to another deployment scope");
    // Previously world-bound but not deployment-bound: same explicit migration
    // requirements as an older unbound checkpoint, including no pending holds.
  }
  if (!adoptLegacy) throw Error("Unbound checkpoint: verify provenance before explicit legacy adoption");
  if (Object.keys(state.requestJournal || {}).length || Object.keys(state.reconciliationHolds || {}).length)
    throw Error("Unbound checkpoint has unresolved requests; operator reconciliation required");
  return { ...state, identity: { worldId: identity.worldId, aiId: identity.aiId,
    ...(identity.deploymentScope === undefined ? {} : {deploymentScope:identity.deploymentScope}) }, threads: {}, lastEvidence: {} };
}

function validateState(state) {
  if (state?.version !== STATE_VERSION || !Number.isFinite(state.lastTimestamp) ||
      state.lastTimestamp < 0 || !Array.isArray(state.seenAtTimestamp) ||
      !state.seenAtTimestamp.every(id => typeof id === "string") ||
      !state.threads || typeof state.threads !== "object" || Array.isArray(state.threads)) {
    throw new Error("Invalid bridge state file (unsupported or corrupted format)");
  }
  if (state.identity !== undefined && !validIdentity(state.identity))
    throw new Error("Invalid bridge checkpoint identity");
  if (state.opencodeSessionFormat !== undefined && state.opencodeSessionFormat !== "v2") {
    throw new Error("Invalid bridge state file (unsupported OpenCode session format)");
  }
  if (state.senderCursors !== undefined &&
      (!state.senderCursors || typeof state.senderCursors !== "object" || Array.isArray(state.senderCursors))) {
    throw new Error("Invalid bridge sender cursors");
  }
  for (const cursor of Object.values(state.senderCursors || {})) {
    if (!cursor || !Number.isFinite(cursor.lastTimestamp) || cursor.lastTimestamp < 0 ||
        !Array.isArray(cursor.seenAtTimestamp) ||
        !cursor.seenAtTimestamp.every(id => typeof id === "string")) {
      throw new Error("Invalid bridge sender cursor");
    }
  }
  const journal = state.requestJournal || {};
  if (typeof journal !== "object" || Array.isArray(journal) ||
      Object.values(journal).some(e => !e || typeof e.id !== "string" ||
        !["started", "reply"].includes(e.phase) || !["gm", "player"].includes(e.role) ||
        (e.phase === "reply" && typeof e.reply !== "string"))) throw new Error("Invalid request journal");
  const holds = state.reconciliationHolds ?? {};
  if (!holds || typeof holds !== "object" || Array.isArray(holds) ||
      Object.values(holds).some(h => !h || typeof h.requestId !== "string" ||
        !h.requestId || !["interrupted","transaction_uncertain","access_changed"].includes(h.reason) ||
        !Number.isSafeInteger(h.recordedAt) || h.recordedAt < 0))
    throw Error("Invalid reconciliation holds");
  const lastEvidence=state.lastEvidence??{};
  if(!lastEvidence||typeof lastEvidence!=="object"||Array.isArray(lastEvidence)||
      Object.values(lastEvidence).some(e=>!e||typeof e.requestId!=="string"||
        !Array.isArray(e.events)||e.events.length>100||typeof e.requestHash!=="string"))
    throw Error("Invalid private operation evidence");
  return { ...state, senderCursors: state.senderCursors || {}, requestJournal: journal, reconciliationHolds: holds,lastEvidence };
}

export async function loadState(filePath) {
  let content;
  try {
    content = await readFile(filePath, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
  return validateState(JSON.parse(content));
}

export async function saveState(filePath, state) {
  state = validateState(state);
  await mkdir(dirname(filePath), { recursive: true, mode: 0o700 });
  const temporaryFile = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
  try {
    const handle = await open(temporaryFile, "wx", 0o600);
    try { await handle.writeFile(JSON.stringify(state) + "\n"); await handle.sync(); }
    finally { await handle.close(); }
    await rename(temporaryFile, filePath);
    const directory = await open(dirname(filePath), "r");
    try { await directory.sync(); } finally { await directory.close(); }
  } finally {
    await unlink(temporaryFile).catch(error => {
      if (error.code !== "ENOENT") throw error;
    });
  }
}
