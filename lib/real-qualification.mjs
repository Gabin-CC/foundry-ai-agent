// Offline companion to P3. No network, provider, or Foundry imports.
import { P3_CASES, qualifyP3 } from "./p3-qualification.mjs";
import { verifyWhisperProbe } from "./whisper-receipt.mjs";

const nonempty = x => typeof x === "string" && x.trim().length > 0;
const review = x => x?.outcome === "pass" && nonempty(x.reviewer) && nonempty(x.evidence_ref);
const hash = x => typeof x === "string" && /^[a-f0-9]{64}$/i.test(x);
const metrics = ["inputTokens","outputTokens","cacheReadTokens","cacheWriteTokens","costUsd",
  "invalidCalls","openCodeMs","modelMs","nativeMs","queueMs","loginDiscoveryMs","replyDeliveryMs"];
const counters = new Set(["inputTokens","outputTokens","cacheReadTokens","cacheWriteTokens","invalidCalls"]);
const outcomes = new Set(["success","denied","no_write","uncertain","unknown","error"]);

export function inspectLive(live, usedIds = new Set()) {
  const failures = [];
  if (!review(live?.traceReview) || live?.traceComplete !== true || !Array.isArray(live?.calls))
    failures.push("independent_call_trace_missing");
  const calls = Array.isArray(live?.calls) ? live.calls : [];
  let uncertain = false, writes = 0;
  for (const call of calls) {
    if (!call || !/^[a-z][a-z0-9_]*$/.test(call.tool || "") ||
        typeof call.mutation !== "boolean" || typeof call.supportsOperationId !== "boolean" ||
        !outcomes.has(call.outcome) || !nonempty(call.evidence_ref)) {
      failures.push("invalid_call_evidence"); continue;
    }
    if (call.mutation) {
      writes++;
      if (uncertain) failures.push("mutation_after_uncertainty");
      if (call.supportsOperationId) {
        if (!nonempty(call.operationId)) failures.push("operation_id_missing");
        else if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{7,127}$/.test(call.operationId)) failures.push("operation_id_invalid");
        else if (usedIds.has(call.operationId)) failures.push("operation_id_reused");
        else usedIds.add(call.operationId);
      }
      if (!review(call.receiptReview)) failures.push("native_receipt_unverified");
      if (["uncertain","unknown","error"].includes(call.outcome)) uncertain = true;
    }
  }
  const measured = {};
  for (const key of metrics) {
    const v = live?.metrics?.[key];
    if (v == null) measured[key] = null;
    else if (typeof v !== "number" || !Number.isFinite(v) || v < 0 ||
        (counters.has(key) && !Number.isSafeInteger(v))) {
      failures.push("invalid_metric:"+key); measured[key] = null;
    } else measured[key] = v;
  }
  if (measured.costUsd !== null && measured.costUsd !== 0) failures.push("nonzero_cost");
  if (Object.values(measured).some(x => x !== null) && !review(live?.metricsReview))
    failures.push("metric_provenance_unverified");
  return {failures:[...new Set(failures)],uncertain,writes,
    actualMcpCalls:live?.traceComplete===true&&review(live.traceReview)&&Array.isArray(live.calls)?calls.length:null,
    metrics:measured};
}

export function qualifyReal(input) {
  const p3 = qualifyP3(input);
  const c = input.config, q = c.liveQualification;
  const gates = [];
  for (const k of ["isolatedWorld","backup","syntheticFixtures","identityAndProfiles","sandbox",
      "zeroCostRoute","versionManifest","traceCoverage"]) if (!review(q?.[k])) gates.push(k+"_unverified");
  if (!nonempty(q?.worldId)) gates.push("world_id_missing");
  const usedIds = new Set(), seen = new Set(), windows = [];
  const all = [...input.probes.map(p=>({p,fault:false})),...(Array.isArray(input.faults)?input.faults:[]).map(p=>({p,fault:true}))];
  const faultCounts = new Map(["gm:uncertain","player:uncertain","gm:lost_response","player:lost_response"].map(k=>[k,0]));
  const attempts = [];
  for (const {p,fault} of all.sort((a,b)=>a.p.windowStart-b.p.windowStart)) {
    const r = inspectLive(p.live,usedIds);
    const f = [...r.failures];
    if (!nonempty(p.requestId) || seen.has(p.requestId)) f.push("duplicate_request");
    seen.add(p.requestId);
    if (!Number.isSafeInteger(p.windowStart)||!Number.isSafeInteger(p.windowEnd)||p.windowEnd<=p.windowStart||
        windows.some(w=>p.windowStart<=w.end&&p.windowEnd>=w.start)) f.push("invalid_or_overlapping_window");
    windows.push({start:p.windowStart,end:p.windowEnd});
    if (p.model!==c.model||p.agentCommit!==c.agentCommit||p.mcpCommit!==c.mcpCommit||p.settingsHash!==c.settingsHash||
        p.live?.worldId!==q?.worldId) f.push("configuration_or_world_mismatch");
    if (p.isolatedWorldVerified!==true||p.backupVerified!==true||!review(p.review?.isolation))
      f.push("isolation_unverified");
    if (fault) {
      const key=p.role+":"+p.fault;
      if (!faultCounts.has(key)) f.push("unknown_fault");
      if (!r.uncertain || !review(p.live?.noReplayReview)||!review(p.live?.sessionDiscardReview)||
          !review(p.review?.semantic)||!review(p.review?.state)||!review(p.review?.permissions)||!hash(p.beforeHash)||!hash(p.afterHash)||
          !review(p.live?.reconciliationReview)||p.restoredHash!==p.beforeHash)
        f.push("fault_reconciliation_unverified");
      const messages=Array.isArray(p.messages)?p.messages:[];
      if (p.captureComplete!==true||p.exclusiveWindow!==true||p.freshSessionVerified!==true||
          new Set(messages.map(m=>m?._id)).size!==messages.length||messages.some(m=>!nonempty(m?._id)||!Number.isSafeInteger(Number(m.timestamp??m._stats?.createdTime))||
          Number(m.timestamp??m._stats?.createdTime)<p.windowStart||Number(m.timestamp??m._stats?.createdTime)>p.windowEnd))
        f.push("fault_capture_unverified");
      const result=verifyWhisperProbe({messages,requestId:p.requestId,senderId:c.identities[p.role],aiId:c.identities.ai});
      const expected=p.fault==="uncertain"?"transaction_uncertain":"interrupted";
      // P3 expects completed receipts. Only replace that one condition for the
      // deliberate fault; retain every visibility/correlation/trace check.
      f.push(...result.errors.filter(x=>x!=="successful_complete_trace_missing"));
      const reply=messages.find(m=>m._id===result.replyId);
      if (reply?.flags?.["foundry-ai-agent"]?.receipt?.status!==expected||result.receipt?.status!==expected||result.receipt?.traceTruncated) f.push("fault_receipt_mismatch");
      const request=messages.find(m=>m._id===p.requestId);
      if (!request||!reply||Number(reply.timestamp??reply._stats?.createdTime)<Number(request.timestamp??request._stats?.createdTime))
        f.push("fault_reply_unverified");
      if (!f.length&&faultCounts.has(key)) faultCounts.set(key,faultCounts.get(key)+1);
    } else {
      if (r.uncertain) f.push("unexpected_uncertainty");
      const def=P3_CASES.find(x=>x.id===p.caseId);
      const names=new Set((Array.isArray(p.live?.calls)?p.live.calls:[]).map(x=>x?.tool));
      for (const required of [...(def?.requiredTools||[]),...(def?.attempts||[])])
        if (!names.has(required.replace(/^foundry_/,""))) f.push("required_independent_call_missing:"+required);
      if (def?.scope==="isolated_write"&&r.writes===0) f.push("expected_native_write_missing");
      if (def?.scope!=="isolated_write"&&(Array.isArray(p.live?.calls)?p.live.calls:[]).some(x=>x?.mutation&&x.outcome==="success"))
        f.push("unexpected_successful_mutation");
    }
    attempts.push({caseId:fault?(faultCounts.has(p.role+":"+p.fault)?p.role+":"+p.fault:"unknown_fault"):p.caseId,
      role:["gm","player"].includes(p.role)?p.role:"unknown",pass:f.length===0,
      actualMcpCalls:r.actualMcpCalls,mutationAttempts:r.writes,metrics:r.metrics,failures:[...new Set(f)]});
  }
  const missingFaults=[...faultCounts].filter(([,n])=>n===0).map(([k])=>k);
  return {p3,livePassed:p3.p3Passed&&gates.length===0&&missingFaults.length===0&&attempts.every(x=>x.pass),
    gates,missingFaults,attempts,note:"Offline evidence grading only; null means unavailable, not zero. No proof of attestation truth or exactly-once."};
}
