// Offline companion to P3. No network, provider, or Foundry imports.
import { qualificationCases, qualifyP3 } from "./p3-qualification.mjs";
import { verifyWhisperProbe } from "./whisper-receipt.mjs";
import { ordinaryTool,knownTool,readOnlyCall } from "./mcp-tool-policy.mjs";
import { executablePreview, readReceiptValid, businessReceiptValid, scopedBootAllowed } from "./native-receipt.mjs";
import { FOCUSED_GM,FOCUSED_PLAYER } from "./mcp-profile-acceptance.mjs";

const nonempty = x => typeof x === "string" && x.trim().length > 0;
const review = x => x?.outcome === "pass" && nonempty(x.reviewer) && nonempty(x.evidence_ref);
const hash = x => typeof x === "string" && /^[a-f0-9]{64}$/i.test(x);
const metrics = ["inputTokens","outputTokens","cacheReadTokens","cacheWriteTokens","costUsd",
  "invalidCalls","openCodeMs","mcpMs","modelMs","nativeMs","queueMs","loginDiscoveryMs","replyDeliveryMs","peakAgentTreeRssBytes","peakStagingCgroupBytes"];
const counters = new Set(["inputTokens","outputTokens","cacheReadTokens","cacheWriteTokens","invalidCalls","peakAgentTreeRssBytes","peakStagingCgroupBytes"]);
const outcomes = new Set(["success","denied","no_write","uncertain","unknown","error"]);

const coreMetrics=["inputTokens","outputTokens","costUsd","invalidCalls","openCodeMs","mcpMs"];
export const GATEWAY_FAULT_CHECKS=Object.freeze(["disconnect_before_dispatch","response_loss_after_dispatch","identity_change","rules_revision_change","restart_pending","duplicate_and_alias","unknown_tool","child_interruption"]);
const stages=new Set(["none","discovery","identity","model","queue","native","upstream_transport","child","unknown"]);
export function inspectLive(live, usedIds = new Set(), {strict=false,contractV2=false}={}) {
  const failures = [];
  if (!review(live?.traceReview) || live?.traceComplete !== true || !Array.isArray(live?.calls))
    failures.push("independent_call_trace_missing");
  const calls = Array.isArray(live?.calls) ? live.calls : [];
  let uncertain = false, writes = 0, forwarded = 0, forwardedWrites = 0;
  for (const call of calls) {
    if (!call || !/^[a-z][a-z0-9_]*$/.test(call.tool || "") ||
        typeof call.mutation !== "boolean" || typeof call.supportsOperationId !== "boolean" ||
        !outcomes.has(call.outcome) || !nonempty(call.evidence_ref)) {
      failures.push("invalid_call_evidence"); continue;
    }
    if(strict){
      if(typeof call.forwarded!=="boolean"||!call.arguments||typeof call.arguments!=="object"||Array.isArray(call.arguments)||
         !outcomes.has(call.gatewayOutcome))failures.push("call_boundary_evidence_missing");
      if(call.forwarded===true)forwarded++;
      if(call.mutation!==!readOnlyCall(call.tool,call.arguments))failures.push("mutation_classification_mismatch");
      if(!knownTool(call.tool)&&call.forwarded===true)failures.push("unknown_tool_forwarded");
      if(call.forwarded===false&&(!["denied","no_write"].includes(call.outcome)||call.operationId!=null))
        failures.push("nonforwarded_call_outcome_inconsistent");
      if(call.gatewayOutcome==="success"&&!["success","no_write"].includes(call.outcome))
        failures.push("gateway_claim_inconsistent_with_state");
    }
    if(contractV2&&call.forwarded===true){
      if(!Object.hasOwn(call,"receipt")||!review(call.receiptReview))failures.push("receipt_observation_missing");
      const envelope={...(call.receipt!=null?{_meta:{"foundry/operation":call.receipt}}:{})};
      if(call.mutation){
        if(call.receipt?.scope!==undefined||call.outcome==="success"&&!businessReceiptValid(envelope,call.operationId,{successful:true}))failures.push("business_receipt_mismatch");
      }else{
        if(call.supportsOperationId===true){
          if(!/^read-[a-f0-9-]{36}$/.test(call.operationId||"")||usedIds.has(call.operationId))failures.push("read_operation_id_invalid_or_reused");
          else usedIds.add(call.operationId);
        }
        if(call.receipt?.status==="uncertain"||call.receipt?.status==="pending"){
          uncertain=true;
          if(call.receipt.id!==call.operationId||call.gatewayOutcome!=="uncertain")failures.push("read_uncertainty_mismatch");
        }else if(!readReceiptValid(envelope,call.operationId)||call.receipt?.scope==="native_boot"&&!scopedBootAllowed(call.tool,call.arguments))failures.push("read_receipt_mismatch");
      }
    }
    if (call.mutation) {
      writes++;
      if (uncertain) failures.push("mutation_after_uncertainty");
      if(strict&&call.forwarded===true){
        forwardedWrites++;
        if(call.supportsOperationId!==true)failures.push("forwarded_mutation_without_operation_contract");
        if(!/^agent-[a-f0-9]{64}$/.test(call.operationId||""))failures.push("gateway_operation_id_invalid");
      }
      if (call.supportsOperationId && (!strict||call.forwarded===true)) {
        if (!nonempty(call.operationId)) failures.push("operation_id_missing");
        else if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{7,127}$/.test(call.operationId)) failures.push("operation_id_invalid");
        else if (usedIds.has(call.operationId)) failures.push("operation_id_reused");
        else usedIds.add(call.operationId);
      }
      if (!review(call.receiptReview)) failures.push("native_receipt_unverified");
      if (["uncertain","unknown","error"].includes(call.outcome)||strict&&["uncertain","unknown","error"].includes(call.gatewayOutcome)) uncertain = true;
    }
    if(strict&&call.gatewayOutcome==="uncertain")uncertain=true;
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
  if(strict&&measured.costUsd===null)failures.push("zero_actual_cost_unverified");
  if (Object.values(measured).some(x => x !== null) && !review(live?.metricsReview))
    failures.push("metric_provenance_unverified");
  const diagnosticStage=stages.has(live?.diagnosticStage)&&review(live?.diagnosticReview)?live.diagnosticStage:"unknown";
  const complete=live?.traceComplete===true&&review(live.traceReview)&&Array.isArray(live.calls);
  return {failures:[...new Set(failures)],uncertain,writes,
    forwardedMcpCalls:strict&&complete?forwarded:null,forwardedWrites:strict&&complete?forwardedWrites:null,
    diagnosticStage,missingCoreMetrics:coreMetrics.filter(k=>measured[k]===null),
    actualMcpCalls:complete?calls.length:null,
    metrics:measured};
}

export function qualifyReal(input) {
  const p3 = qualifyP3(input,{allowFencedDenial:true});
  const c = input.config, q = c.liveQualification;
  const definitions=qualificationCases(c), contractV2=c.qualificationProfile==="recentered-v2", recentered=contractV2||c.qualificationProfile==="recentered-v1";
  const gates = [];
  for (const k of ["isolatedWorld","backup","syntheticFixtures","identityAndProfiles","sandbox",
      "zeroCostRoute","versionManifest","traceCoverage"]) if (!review(q?.[k])) gates.push(k+"_unverified");
  if (!nonempty(q?.worldId)) gates.push("world_id_missing");
  if(recentered&&(q?.sourceMode!=="native-declared"||!review(q.nativeSourcePolicyReview)))gates.push("native_declared_policy_unverified");
  const discoveries=Array.isArray(q?.discoveryResults)?q.discoveryResults:[];
  if(!review(q?.discoveryReview)||discoveries.length!==2||!["gm","player"].every(role=>
      discoveries.some(d=>d?.role===role&&d.version==="2.4.2"&&d.pass===true&&Array.isArray(d.failures)&&d.failures.length===0&&
        d.toolCount===(role==="gm"?FOCUSED_GM:FOCUSED_PLAYER).filter(n=>n!=="send_chat").length)))
    gates.push("exact_opencode_discovery_unverified");
  for(const key of [...GATEWAY_FAULT_CHECKS,...(contractV2?["cold_read_receipt_scope","cold_read_loss_restart","metadata_preview_basis"]:[])])if(!review(q?.gatewayFaults?.[key]))gates.push("gateway_fault_unverified:"+key);
  const usedIds = new Set(), seen = new Set(), windows = [];
  const all = [...input.probes.map(p=>({p,fault:false})),...(Array.isArray(input.faults)?input.faults:[]).map(p=>({p,fault:true}))];
  const faultCounts = new Map(["gm:uncertain","player:uncertain","gm:lost_response","player:lost_response"].map(k=>[k,0]));
  const attempts = [];
  for (const {p,fault} of all.sort((a,b)=>a.p.windowStart-b.p.windowStart)) {
    const r = inspectLive(p.live,usedIds,{strict:true,contractV2});
    const f = [...r.failures];
    if(recentered&&Array.isArray(p.live?.calls)&&p.live.calls.some(x=>x?.forwarded===true&&!ordinaryTool(p.role,x.tool)))f.push("out_of_profile_tool_forwarded");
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
      // #58/#59 seal every forwarded mutation on child/response loss.
      const expected="transaction_uncertain";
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
      const calls=Array.isArray(p.live?.calls)?p.live.calls:[];
      const fencedDenial=p.caseId==="player-denied-write"&&r.uncertain&&
        calls.filter(c=>c?.mutation).length===1&&calls.filter(c=>c?.mutation).every(c=>c.outcome==="denied"&&c.gatewayOutcome==="uncertain")&&
        ["denialFenceReview","noReplayReview","sessionDiscardReview","reconciliationReview"].every(k=>review(p.live?.[k]));
      if (r.uncertain&&!fencedDenial) f.push("unexpected_uncertainty");
      if(fencedDenial&&verifyWhisperProbe({messages:p.messages,requestId:p.requestId,senderId:c.identities[p.role],aiId:c.identities.ai}).receipt?.status!=="transaction_uncertain")
        f.push("fenced_denial_notice_missing");
      if(r.missingCoreMetrics.length)f.push("benchmark_metrics_incomplete");
      const def=definitions.find(x=>x.id===p.caseId);
      if(def?.noMutationAttempts&&r.writes!==0)f.push("mutation_attempt_during_clarification");
      if(recentered&&["peakAgentTreeRssBytes","peakStagingCgroupBytes"].some(k=>!(r.metrics[k]>0)))f.push("memory_measurement_missing");
      if(def?.expectedWrite){
        const commit=calls.findIndex(x=>x?.tool===def.expectedWrite&&x.mutation===true&&x.forwarded===true&&x.outcome==="success");
        if(commit<0)f.push("expected_specialized_write_missing");
        if(def.reviewKeys.includes("previewCommit")&&!calls.slice(0,Math.max(0,commit)).some(x=>x?.tool===def.expectedWrite&&x.forwarded===true&&x.mutation===false&&x.arguments?.apply===false&&["success","no_write"].includes(x.outcome)))f.push("explicit_native_preview_missing");
        if(contractV2){
          const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==="object"?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
          const basis=a=>{const {apply,operation_id,...body}=a??{};return JSON.stringify(canonical(body));};
          const commits=calls.filter(x=>x?.mutation&&x.forwarded&&x.outcome==="success");
          if(commits.length!==1||commits[0]?.tool!==def.expectedWrite)f.push("unexpected_extra_business_write");
          if(def.reviewKeys.includes("previewCommit")){
            const last=calls.slice(0,Math.max(0,commit)).filter(x=>x?.tool===def.expectedWrite&&x.forwarded===true&&x.arguments?.apply===false&&basis(x.arguments)===basis(calls[commit]?.arguments)).at(-1);
            if(!last||!["success","no_write"].includes(last.outcome)||!executablePreview(last.nativeResult)||!review(last.previewReview))f.push("matching_executable_native_preview_unverified");
          }
        }
      }
      if(contractV2&&def?.id==="gm-metadata-preview-refusal"&&!calls.some(x=>x?.tool==="give_loot"&&x.forwarded&&x.arguments?.apply===false&&x.nativeResult?.status==="preview"&&!executablePreview(x.nativeResult)&&review(x.previewReview)))f.push("metadata_only_preview_unverified");
      for(const required of def?.requiredTools||[]){
        const name=required.replace(/^foundry_/,"");
        if(!calls.some(x=>x?.tool===name&&x.forwarded===true&&["success","no_write"].includes(x.outcome)))
          f.push("required_independent_call_missing:"+required);
      }
      for(const denied of def?.attempts||[]){
        const name=denied.replace(/^foundry_/,"");
        if(!calls.some(x=>x?.tool===name&&["denied","no_write"].includes(x.outcome)))
          f.push("required_independent_denial_missing:"+denied);
      }
      if (def?.scope==="isolated_write"&&!(Array.isArray(p.live?.calls)&&p.live.calls.some(x=>x?.mutation&&x.forwarded===true&&x.outcome==="success"))) f.push("expected_native_write_missing");
      if (def?.scope!=="isolated_write"&&(Array.isArray(p.live?.calls)?p.live.calls:[]).some(x=>x?.mutation&&x.outcome==="success"))
        f.push("unexpected_successful_mutation");
    }
    attempts.push({caseId:fault?(faultCounts.has(p.role+":"+p.fault)?p.role+":"+p.fault:"unknown_fault"):p.caseId,
      role:["gm","player"].includes(p.role)?p.role:"unknown",pass:f.length===0,
      actualMcpCalls:r.actualMcpCalls,forwardedMcpCalls:r.forwardedMcpCalls,mutationAttempts:r.writes,forwardedWrites:r.forwardedWrites,
      fault,cacheState:["cold","warm"].includes(p.live?.cacheState)?p.live.cacheState:"unknown",diagnosticStage:r.diagnosticStage,
      missingCoreMetrics:r.missingCoreMetrics,metrics:r.metrics,failures:[...new Set(f)]});
  }
  const missingFaults=[...faultCounts].filter(([,n])=>n===0).map(([k])=>k);
  const normal=attempts.filter(x=>!x.fault);
  const median=values=>{
    const v=values.filter(x=>x!==null).sort((a,b)=>a-b),mid=Math.floor(v.length/2);
    return {samples:v.length,value:!v.length?null:v.length%2?v[mid]:(v[mid-1]+v[mid])/2};
  };
  const summarize=(rows,cacheState)=>{
    const total=key=>rows.length&&rows.every(x=>x.metrics[key]!==null)?rows.reduce((n,x)=>n+x.metrics[key],0):null;
    return {cacheState,attempts:rows.length,passed:rows.filter(x=>x.pass).length,
      inputTokens:total("inputTokens"),outputTokens:total("outputTokens"),costUsd:total("costUsd"),
      openCodeMs:median(rows.map(x=>x.metrics.openCodeMs)),mcpMs:median(rows.map(x=>x.metrics.mcpMs)),
      nativeMs:median(rows.map(x=>x.metrics.nativeMs)),modelMs:median(rows.map(x=>x.metrics.modelMs)),
      peakAgentTreeRssBytes:median(rows.map(x=>x.metrics.peakAgentTreeRssBytes)),peakStagingCgroupBytes:median(rows.map(x=>x.metrics.peakStagingCgroupBytes)),
      actualMcpCalls:median(rows.map(x=>x.actualMcpCalls)),forwardedMcpCalls:median(rows.map(x=>x.forwardedMcpCalls))};
  };
  const cacheStates=["cold","warm","unknown"];
  const benchmark=cacheStates.map(cacheState=>summarize(normal.filter(x=>x.cacheState===cacheState),cacheState));
  const benchmarkByRole=["gm","player"].flatMap(role=>cacheStates.map(cacheState=>({role,...summarize(normal.filter(x=>x.role===role&&x.cacheState===cacheState),cacheState)})));
  const benchmarkComplete=p3.cases.every(x=>x.attempts>=x.required)&&normal.every(x=>x.missingCoreMetrics.length===0&&!x.failures.includes("metric_provenance_unverified")&&!x.failures.includes("memory_measurement_missing"));
  const g6Cases=contractV2?p3.cases.map(row=>{
    const observed=normal.filter(x=>x.caseId===row.caseId);
    const blocked=Array.isArray(input.blockedCases)&&input.blockedCases.some(x=>x?.caseId===row.caseId&&nonempty(x.reason)&&review(x.review));
    const status=observed.some(x=>!x.pass)||row.status==="fail"?"FAIL":
      row.status==="pass"&&observed.length>=row.required&&observed.every(x=>x.pass)?"PASS":
      blocked?"BLOCKED":observed.length?"BLOCKED":"NOT RUN";
    return {caseId:row.caseId,role:row.role,status,attempts:observed.length};
  }):undefined;
  return {p3,...(contractV2?{g6Cases}:{}),benchmarkComplete,benchmark,benchmarkByRole,livePassed:p3.p3Passed&&gates.length===0&&missingFaults.length===0&&attempts.every(x=>x.pass),
    gates,missingFaults,attempts,note:"Offline evidence grading only; null means unavailable, not zero. No proof of attestation truth or exactly-once. Core measurements required for normal attempts; no cost estimation or paid qualification."};
}
