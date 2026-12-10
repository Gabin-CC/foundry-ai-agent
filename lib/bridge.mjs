import {
  advanceSenderState, bootstrapState, bindCheckpointIdentity, discardV1Sessions, isUnprocessedForSender, loadState,
  messageTimestamp, orderedMessages, saveState
} from "./checkpoint.mjs";
import { accessRole } from "./rules-access.mjs";
import { evidenceHash, complianceNotice } from "./native-result-evidence.mjs";
import { safeWhisperReceipt } from "./whisper-receipt.mjs";

const roleLabel = role => role === 4 ? "GM (owner)" : role === 3 ? "Assistant GM" : "player";
const RECONCILIATION = "<p>Résultat d’une opération Foundry incertain ou mutations bloquées par le MCP. Aucun succès global ne peut être confirmé. Ne relance pas l’action : le MJ ou l’opérateur doit vérifier l’état réel et effectuer le rapprochement avant toute nouvelle écriture.</p>";
const HELD = "<p>Une demande précédente nécessite un rapprochement opérateur. Aucun nouvel appel IA ne sera exécuté pour cette conversation avant vérification. Les consultations manuelles autorisées restent possibles ; demande au MJ de vérifier le résultat. Cette demande ne sera pas rejouée automatiquement.</p>";
const UNCERTAIN = "<p>Exécution interrompue : une action Foundry a pu être appliquée. Vérifie la fiche ou le journal avant de reformuler. Aucun rejeu automatique.</p>";
const stripHtml = text => String(text || "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();

function senderId(message) {
  const author = message.author;
  if (typeof author === "string") return author;
  if (typeof author?._id === "string") return author._id;
  if (typeof message.user === "string") return message.user;
  return message.user?._id;
}

export class FoundryMessageBridge {
  constructor({ fetchMessages, sendReply, ask, aiId, usersById = {},
    allowedSenders = [], stateFile, resetMs = 86400000, resetMsgs = 1000,
    maxReply = 4000, maxConcurrent = 3, clock = Date.now, logger = console,
    replyGuard = null, getAccessRevision = async () => null, getSenderInfo = null,
    worldId = null, deploymentScope, adoptLegacyCheckpoint = false }) {
    if (!Number.isInteger(maxConcurrent) || maxConcurrent < 1 || maxConcurrent > 16) {
      throw new RangeError("MAX_CONCURRENT must be an integer between 1 and 16");
    }
    this.fetchMessages = fetchMessages;
    this.sendReply = sendReply;
    this.ask = ask;
    this.replyGuard = replyGuard;
    this.getAccessRevision = getAccessRevision;
    this.aiId = aiId;
    this.identity = worldId === null ? null : { worldId, aiId, ...(deploymentScope === undefined ? {} : {deploymentScope}) };
    this.adoptLegacyCheckpoint = adoptLegacyCheckpoint;
    this.usersById = usersById;
    this.getSenderInfo = getSenderInfo || (async id => this.usersById[id] || { name: "?", role: 2 });
    this.allowedSenders = new Set(allowedSenders);
    this.stateFile = stateFile;
    this.resetMs = resetMs;
    this.resetMsgs = resetMsgs;
    this.maxReply = maxReply;
    this.maxConcurrent = maxConcurrent;
    this.clock = clock;
    this.logger = logger;
    this.state = null;
    this.polling = false;
    this.queues = new Map();
    this.pendingIds = new Set();
    this.failedTimestamps = new Map();
    this.activeSenders = new Set();
    this.workers = new Set();
    this.persistChain = Promise.resolve();
  }

  async initialize() {
    const saved = await loadState(this.stateFile);
    if (saved) {
      this.state = discardV1Sessions(saved);
      if (this.identity) this.state = bindCheckpointIdentity(this.state, this.identity,
        { adoptLegacy: this.adoptLegacyCheckpoint });
      if (this.state !== saved) {
        await saveState(this.stateFile, this.state);
        this.logger.error("[agent] migrated checkpoint; discarded unverified sessions and preserved chat cursors");
      }
      this.logger.error(`[agent] resumed from chat baseline ${saved.lastTimestamp}`);
      return;
    }
    // First installation: existing messages are history, not new requests.
    const history = await this.fetchMessages();
    this.state = bootstrapState(history);
    if (this.identity) this.state = bindCheckpointIdentity(this.state, this.identity, { adoptLegacy: true });
    await saveState(this.stateFile, this.state);
    this.logger.error(`[agent] initialized checkpoint from ${history.length} existing messages`);
  }

  // Polling only discovers work. Long OpenCode calls run in background workers.
  async poll() {
    if (!this.state) throw new Error("Bridge must be initialized before polling");
    if (this.polling) return;
    this.polling = true;
    try {
      const failedSince = this.failedTimestamps.size
        ? Math.min(...this.failedTimestamps.values()) : null;
      const messages = await this.fetchMessages(failedSince);
      // Filter before sorting; the MCP API still fetches the full chat history.
      const addressed = messages.filter(message => message?.whisper?.includes(this.aiId));
      const missingTimestamps = addressed.filter(message =>
        message?._id && messageTimestamp(message) === null).length;
      if (missingTimestamps) {
        this.logger.error(`[agent] skipped ${missingTimestamps} whispers without timestamps`);
      }
      for (const message of orderedMessages(addressed)) {
        const sender = senderId(message);
        if (!sender || sender === this.aiId || (this.allowedSenders.size && !this.allowedSenders.has(sender))) continue;
        if (this.pendingIds.has(message._id) ||
            !isUnprocessedForSender(this.state, sender, message)) continue;
        let queue = this.queues.get(sender);
        if (!queue) {
          queue = [];
          this.queues.set(sender, queue);
        }
        if (queue.length >= 100 || this.pendingIds.size >= 1000) continue;
        queue.push(message);
        this.pendingIds.add(message._id);
      }
      this.schedule();
    } finally {
      this.polling = false;
    }
  }

  schedule() {
    for (const [sender, queue] of this.queues) {
      if (this.activeSenders.size >= this.maxConcurrent) break;
      if (!queue.length || this.activeSenders.has(sender)) continue;
      this.activeSenders.add(sender);
      const worker = this.drain(sender, queue);
      this.workers.add(worker);
      void worker.catch(() => this.logger.error("[agent] worker failed"))
        .finally(() => this.workers.delete(worker));
    }
  }

  async drain(sender, queue) {
    try {
      while (queue.length) {
        const message = queue[0];
        try {
          const thread = await this.handleMessage(sender, message);
          await this.persistProgress(sender, message, thread);
          queue.shift();
          this.pendingIds.delete(message._id);
          this.failedTimestamps.delete(message._id);
        } catch (error) {
          this.logger.error(`[agent] message ${message._id} failed; checkpoint/delivery recovery on next poll`);
          this.failedTimestamps.set(message._id, messageTimestamp(message));
          // Later requests from this sender must not overtake a failed request.
          for (const pending of queue) this.pendingIds.delete(pending._id);
          queue.length = 0;
          break;
        }
      }
    } finally {
      this.queues.delete(sender);
      this.activeSenders.delete(sender);
      this.schedule();
    }
  }

  // Each sender has an independent checkpoint; disk writes are serialized so
  // concurrent workers cannot overwrite each other's progress or sessions.
  persistState(transform) {
    const operation = this.persistChain.then(async () => {
      const nextState = transform(this.state);
      await saveState(this.stateFile, nextState);
      this.state = nextState;
    });
    this.persistChain = operation.catch(() => {});
    return operation;
  }

  persistProgress(sender, message, thread) {
    return this.persistState(state => {
      const requestJournal = { ...state.requestJournal };
      delete requestJournal[sender];
      return { ...advanceSenderState(state, sender, message, thread), requestJournal };
    });
  }

  journal(sender, entry) {
    return this.persistState(state => ({ ...state,
      requestJournal: { ...state.requestJournal, [sender]: entry } }));
  }

  hold(sender, requestId, reason) {
    return this.persistState(state => {
      if (Object.hasOwn(state.reconciliationHolds || {}, sender)) return state;
      const threads = { ...state.threads }; delete threads[sender];
      return { ...state, threads, reconciliationHolds: { ...state.reconciliationHolds,
        [sender]: { requestId, reason, recordedAt: this.clock() } } };
    });
  }

  async deliverJournal(sender, entry, info, accessRevision) {
    const current = await this.getSenderInfo(sender);
    const revision = accessRole(current.role) === "player" ? await this.getAccessRevision() : null;
    const allowed = entry.role === accessRole(current.role) && entry.foundryRole === current.role && entry.accessRevision === revision;
    const reply = entry.phase === "reply" && allowed ? entry.reply : UNCERTAIN;
    const receipt=entry.phase==="reply"&&allowed?entry.receipt:{status:"interrupted",toolTrace:[],traceTruncated:false};
    // Persist the hold BEFORE delivery or cursor advancement. A crash or
    // permission change must not erase the possibility of a prior write.
    if (entry.phase === "started" || (!allowed && entry.receipt?.status !== "reconciliation_required" && entry.receipt?.status !== "blocked") || ["transaction_uncertain","access_changed","interrupted"].includes(entry.receipt?.status)) {
      await this.hold(sender, entry.id, entry.phase === "started" ? "interrupted" : entry.receipt?.status === "transaction_uncertain" ? "transaction_uncertain" : !allowed ? "access_changed" : entry.receipt.status);
    }
    await this.sendReply(sender, reply, entry.id, receipt);
    return entry.phase === "reply" && allowed ? entry.thread : null;
  }

  async handleMessage(sender, message) {
    const text = stripHtml(message.content);
    if (!text) return this.state.threads[sender] || null;

    const info = await this.getSenderInfo(sender);
    this.logger.error(`[agent] message from ${info.name} (${roleLabel(info.role)}), ${text.length} characters`);

    let thread = this.state.threads[sender];
    const now = this.clock();
    const role = accessRole(info.role);
    const accessRevision = role === "player" ? await this.getAccessRevision() : null;
    const previous = this.state.requestJournal?.[sender];
    if (previous) {
      if (previous.id !== message._id) throw new Error("Previous request needs reconciliation before accepting a new one");
      return this.deliverJournal(sender, previous, info, accessRevision);
    }
    if (Object.hasOwn(this.state.reconciliationHolds || {}, sender)) {
      // Consume this new message with a bounded private refusal, not an
      // OpenCode prompt. Never defer it for automatic execution after release.
      const entry = { id: message._id, phase: "reply", role, foundryRole: info.role,
        accessRevision, reply: HELD, thread: null,
        receipt: { status:"reconciliation_required", toolTrace:[], traceTruncated:false } };
      await this.journal(sender, entry);
      return this.deliverJournal(sender, entry, info, accessRevision);
    }
    // A downgraded GM must never resume a conversation that has already seen
    // GM-only source passages. Pre-policy sessions also start fresh once.
    if (this.state.lastEvidence?.[sender] &&
        (this.state.lastEvidence[sender].foundryRole!==info.role || this.state.lastEvidence[sender].accessRevision!==accessRevision)) {
      await this.persistState(state=>{const lastEvidence={...state.lastEvidence};delete lastEvidence[sender];return {...state,lastEvidence};});
    }
    if (thread && (thread.accessRole !== role || thread.foundryRole !== info.role ||
        thread.identityVersion !== 3 || (role === "player" && thread.accessRevision !== accessRevision))) {
      this.logger.error(`[agent] reset conversation after role/policy change for ${info.name}`);
      thread = null;
    }
    if (thread && (now - thread.last > this.resetMs || thread.count >= this.resetMsgs)) {
      this.logger.error(`[agent] reset conversation for ${info.name}`);
      thread = null;
    }
    const prompt = `[Sender: ${info.name}]\n${text}`;
    const started = { id: message._id, phase: "started", role, foundryRole: info.role, accessRevision, requestHash:evidenceHash(text) };
    await this.journal(sender, started);
    let result;
    try {
      result = await this.ask(prompt, thread?.id, { role: info.role, sender, accessRevision });
      if (!result?.blocked && !result?.transactionUncertain && (!String(result?.text || "").trim() || !(result?.sessionID || thread?.id)))
        throw new Error("Incomplete OpenCode V2 response");
    } catch (error) {
      this.logger.error("[agent] uncertain OpenCode result; no automatic replay");
      return this.deliverJournal(sender, started, info, accessRevision);
    }
    // Persist bounded structured evidence before another permission read or
    // publication. Never feed these records into another user's model context.
    if (!result.blocked) await this.persistState(state=>({...state,lastEvidence:{...state.lastEvidence,
      [sender]:{requestId:message._id,requestHash:started.requestHash,foundryRole:info.role,
        accessRevision,recordedAt:this.clock(),traceTruncated:result.traceTruncated===true,
        events:Array.isArray(result.evidence)?result.evidence.slice(0,100):[], usage:result.usage??null, timings:result.timings??null}}}));
    if (result.transactionUncertain === true) await this.hold(sender, message._id, "transaction_uncertain");
    const latest = await this.getSenderInfo(sender);
    const latestRevision = accessRole(latest.role) === "player" ? await this.getAccessRevision() : null;
    let reply, nextThread = null;
    let receipt={status:"completed",toolTrace:result.toolTrace||[],traceTruncated:result.traceTruncated===true};
    if (latest.role !== info.role || latestRevision !== accessRevision) {
      // No previously authorized detail survives a role/policy downgrade.
      await this.persistState(state=>{const lastEvidence={...state.lastEvidence};delete lastEvidence[sender];return {...state,lastEvidence};});
      reply = "<p>Autorisations modifiées pendant la requête ; le résultat ne peut pas être confirmé. Demande une vérification opérateur avant toute nouvelle action.</p>";
      receipt={status:"access_changed",toolTrace:[],traceTruncated:false};
    } else if (result.transactionUncertain === true) {
      // Do not publish contradictory model prose or reuse its conversation.
      // The MCP owns mutation quarantine; this bridge cannot stop calls that
      // already happened inside a single OpenCode execution.
      reply = RECONCILIATION;
      receipt.status = "transaction_uncertain";
    } else if (result.blocked) {
      reply = role === "gm" ?
        "<p>Accès MJ indisponible : le compte assistant ou le monde MCP n’a pas pu être vérifié. Demande à l’opérateur de contrôler la configuration.</p>" :
        "<p>Accès joueur indisponible : demande au MJ de vérifier tes identifiants MCP et le service isolé.</p>";
      receipt={status:"blocked",toolTrace:[],traceTruncated:false};
    } else {
      const sessionId = result.sessionID || thread?.id;
      reply = String(result.text);
      if (this.replyGuard) {
        try { const initial=reply;reply = await this.replyGuard({ question: text, reply, toolCalls: result.ruleCalls || [], role: info.role });
          if(reply!==initial)receipt.status="guard_changed_reply"; }
        catch (error) {
          this.logger.error("[agent] rules citation guard failed");
          reply = "<p>Rules citation verification unavailable. Please check the indexed rulebooks.</p>";
          receipt.status="guard_failed";
        }
      }
      // A scoped native pass is not certification; preserve any observed
      // independent non-pass status even when the prose omits it.
      reply += complianceNotice(result.evidence || []);
      nextThread = { id: sessionId, last: now, count: thread ? thread.count + 1 : 1,
        accessRole: role, accessRevision, foundryRole: info.role, identityVersion: 3 };
    }
    // Do not truncate HTML or remove trailing citations after validation.
    if (reply.length > this.maxReply) {
      reply = "<p>Réponse trop longue pour le chat. Demande une réponse plus concise ou divise la question ; vérifie les actions éventuelles avant de relancer.</p>";
      nextThread = null;
      receipt.status="reply_too_long";
    }
    receipt = safeWhisperReceipt(receipt);
    const entry = { ...started, phase: "reply", role: accessRole(latest.role),
      foundryRole: latest.role, accessRevision: latestRevision, reply, thread: nextThread,receipt };
    await this.journal(sender, entry);
    return this.deliverJournal(sender, entry, latest, latestRevision);
  }

  async waitForIdle() {
    while (this.workers.size) await Promise.allSettled([...this.workers]);
  }
}
