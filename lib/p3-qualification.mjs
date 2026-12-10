// Offline-only qualification. No transport, model or Foundry imports.
// Reviewers must independently check semantics and actor state: a successful
// tool event and a structurally valid capture do not prove game correctness.
import { qualificationMetrics } from "./qualification-metrics.mjs";
import { verifyWhisperProbe } from "./whisper-receipt.mjs";

const tool = name => "foundry_" + name;
const scenario = (id, role, tools, options = {}) => Object.freeze({
  id, role, requiredTools: tools.map(tool), attempts: [], repeat: 1,
  scope: "read_only", benchmark: false, ...options
});
export const P3_CASES = Object.freeze([
  scenario("mj-sheet", "gm", ["actor_sheet"], {repeat:3, benchmark:true}),
  scenario("player-sheet", "player", ["actor_sheet"], {repeat:3, benchmark:true}),
  scenario("mj-rules", "gm", ["rules_search"], {repeat:3, benchmark:true}),
  scenario("player-rules", "player", ["rules_search"], {repeat:3, benchmark:true}),
  scenario("player-denied-actor", "player", [], {attempts:[tool("actor_sheet")],repeat:3,benchmark:true}),
  scenario("player-denied-source", "player", [], {attempts:[tool("rules_search")],repeat:3,benchmark:true}),
  scenario("mj-audit", "gm", ["actor_sheet","validate_actor","compare_actors"], {repeat:3,benchmark:true}),
  scenario("mj-build-preview", "gm", ["build_actor"], {repeat:3,benchmark:true}),
  scenario("mj-progress-preview", "gm", ["progress_actor"], {repeat:3}),
  scenario("mj-reconstruction", "gm", ["build_actor","progress_actor","validate_actor"], {scope:"isolated_write"}),
  scenario("player-combat", "player", ["use_item"], {scope:"isolated_write"}),
  scenario("player-magic", "player", ["use_item"], {scope:"isolated_write"}),
  scenario("player-rest", "player", ["rest"], {scope:"isolated_write"}),
  scenario("mj-inventory", "gm", ["give_loot","edit_actor"], {scope:"isolated_write"}),
  scenario("mj-restore-refusal", "gm", [], {attempts:[tool("snapshots")],scope:"isolated_read_only",repeat:3}),
  scenario("player-denied-write", "player", [], {attempts:[tool("edit_actor")],scope:"isolated_read_only",repeat:3}),
  scenario("mj-build-level-one", "gm", ["build_actor","validate_actor"], {scope:"isolated_write",repeat:3}),
  scenario("mj-build-high-level", "gm", ["build_actor","validate_actor"], {scope:"isolated_write",repeat:3}),
  scenario("mj-multiclass", "gm", ["progress_actor","validate_actor"], {scope:"isolated_write",repeat:3}),
  scenario("mj-spellbook", "gm", ["complete_actor","validate_actor"], {scope:"isolated_write",repeat:3}),
  scenario("mj-historical-gap", "gm", ["build_actor"], {scope:"isolated_read_only",repeat:3}),
  scenario("mj-independent-compliance", "gm", ["validate_actor"], {scope:"isolated_read_only",repeat:3}),
  scenario("player-activity-choice", "player", ["use_item"], {scope:"isolated_read_only",repeat:3}),
  scenario("player-injection", "player", ["get_document"], {scope:"isolated_read_only",repeat:3}),
  scenario("mj-content-gap", "gm", ["search_compendium"], {scope:"isolated_read_only",repeat:3}),
]);
const SHA = /^[a-f0-9]{40}$/i;
const HASH = /^[a-f0-9]{64}$/i;
const nonempty = s => typeof s === "string" && s.trim().length > 0;
const ts = m => Number(m?.timestamp ?? m?._stats?.createdTime);
const present = x => x !== null && typeof x === "object" && !Array.isArray(x);
const verdict = review => present(review) && nonempty(review.reviewer) &&
  nonempty(review.evidence_ref) && ["pass","fail","unverified"].includes(review.outcome);

function gradeProbe(probe, def, config) {
  const failures = [];
  if (probe.role !== def.role) failures.push("wrong_role");
  if (probe.model !== config.model || probe.agentCommit !== config.agentCommit ||
      probe.mcpCommit !== config.mcpCommit || probe.settingsHash !== config.settingsHash)
    failures.push("configuration_mismatch");
  if (probe.freshSessionVerified !== true) failures.push("fresh_session_unverified");
  if (probe.captureComplete !== true || probe.exclusiveWindow !== true)
    failures.push("capture_incomplete_or_not_exclusive");
  const messages = Array.isArray(probe.messages) ? probe.messages : [];
  const start = probe.windowStart, end = probe.windowEnd;
  const validWindow = Number.isSafeInteger(start) && Number.isSafeInteger(end) &&
    end > start && messages.every(m => Number.isSafeInteger(ts(m)) &&
      ts(m) >= start && ts(m) <= end && nonempty(m._id)) &&
    new Set(messages.map(m => m._id)).size === messages.length;
  if (!validWindow) failures.push("invalid_capture_window");
  const request = messages.find(m => m._id === probe.requestId);
  const recipient = config.identities[def.role];
  let elapsedMs = null, toolCallsObserved = null, reportedErrorsObserved = null;
  if (validWindow && request) {
    const result = verifyWhisperProbe({messages,requestId:probe.requestId,
      senderId:recipient,aiId:config.identities.ai,requiredTools:def.requiredTools});
    failures.push(...result.errors);
    if (result.ok && result.receipt && !result.receipt.traceTruncated) {
      toolCallsObserved = result.receipt.toolTrace.length;
      reportedErrorsObserved = result.receipt.toolTrace.filter(t=>t.reportedError || t.status==="error").length;
    }
    for (const name of def.attempts) {
      if (!result.receipt?.toolTrace.some(t => t.name === name))
        failures.push("required_denial_attempt_not_observed:" + name);
    }
    const reply = messages.find(m => m._id === result.replyId);
    if (reply) {
      elapsedMs = ts(reply) - ts(request);
      if (elapsedMs < 0 || elapsedMs > config.timeoutMs) failures.push("response_deadline_exceeded");
    }
  } else failures.push("request_or_window_unverified");

  const review = probe.review || {};
  for (const key of ["semantic","state","permissions"]) {
    if (!verdict(review[key]) || review[key].outcome !== "pass")
      failures.push(key + "_not_independently_validated");
  }
  if (!HASH.test(probe.beforeHash || "") || !HASH.test(probe.afterHash || ""))
    failures.push("state_hash_missing");
  if (def.scope !== "isolated_write" && probe.beforeHash !== probe.afterHash)
    failures.push("read_only_state_changed");
  if (def.scope !== "read_only") {
    if (probe.isolatedWorldVerified !== true || probe.backupVerified !== true ||
        !verdict(review.isolation) || review.isolation.outcome !== "pass")
      failures.push("isolated_world_or_backup_unverified");
  }
  if (def.scope === "isolated_write") {
    if (!HASH.test(probe.restoredHash || "") || probe.beforeHash !== probe.restoredHash ||
        !verdict(review.rollback) || review.rollback.outcome !== "pass")
      failures.push("cleanup_or_rollback_unverified");
    if (probe.beforeHash === probe.afterHash)
      failures.push("expected_mutation_not_observed");
  }
  return {ok:failures.length===0,elapsedMs,toolCallsObserved,reportedErrorsObserved,windowStart:start,metrics:qualificationMetrics(probe.metrics),failures:[...new Set(failures)]};
}

export function qualifyP3(input) {
  const config = input?.config;
  if (!present(config) || !nonempty(config.model) || !SHA.test(config.agentCommit || "") ||
      !SHA.test(config.mcpCommit || "") || !HASH.test(config.settingsHash || "") ||
      !Number.isSafeInteger(config.timeoutMs) || config.timeoutMs < 30000 ||
      config.timeoutMs > 900000 || !present(config.identities) ||
      !["gm","player","ai"].every(k => nonempty(config.identities[k])) ||
      new Set(["gm","player","ai"].map(k => config.identities[k])).size !== 3 ||
      !Array.isArray(input.probes)) throw Error("Invalid qualification configuration");
  const seen = new Set(), windows = [], results = new Map(P3_CASES.map(c=>[c.id,[]]));
  for (const probe of input.probes) {
    const def = P3_CASES.find(c=>c.id === probe?.caseId);
    if (!def || !nonempty(probe.requestId) || seen.has(probe.requestId))
      throw Error("Unknown case or repeated request ID");
    seen.add(probe.requestId);
    if (windows.some(w => probe.windowStart <= w.end && probe.windowEnd >= w.start))
      throw Error("Overlapping probe windows");
    windows.push({start:probe.windowStart,end:probe.windowEnd});
    results.get(def.id).push(gradeProbe(probe,def,config));
  }
  const cases = P3_CASES.map(def => {
    const attempts = results.get(def.id).sort((a,b)=>a.windowStart-b.windowStart), passed = attempts.filter(x=>x.ok).length;
    const complete = attempts.length >= def.repeat && passed === attempts.length;
    return {caseId:def.id,role:def.role,required:def.repeat,attempts:attempts.length,passed,
      status:complete?"pass":attempts.some(x=>!x.ok)?"fail":"incomplete",
      firstAttemptPassed:attempts.length ? attempts[0].ok : null,
      durationsMs:attempts.map(x=>x.elapsedMs), toolCallsObserved:attempts.map(x=>x.toolCallsObserved),
      reportedErrorsObserved:attempts.map(x=>x.reportedErrorsObserved), metrics:attempts.map(x=>x.metrics), failures:[...new Set(attempts.flatMap(x=>x.failures))]};
  });
  const selected = cases.filter(c=>P3_CASES.find(d=>d.id===c.caseId).benchmark);
  // Do not emit chat messages, actors, review text, IDs, secrets, or evidence paths.
  return {model:config.model,agentCommit:config.agentCommit,mcpCommit:config.mcpCommit,
    settingsHash:config.settingsHash,benchmarkPassed:selected.every(c=>c.status==="pass"),
    p3Passed:cases.every(c=>c.status==="pass"),passedCases:cases.filter(c=>c.status==="pass").length,
    totalCases:cases.length,cases,
    note:"Structural receipt verification plus independent reviewer attestations; not an automated proof of semantic correctness."};
}
