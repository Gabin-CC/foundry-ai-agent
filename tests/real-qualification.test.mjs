import test from "node:test";
import assert from "node:assert/strict";
import {inspectLive,qualifyReal} from "../lib/real-qualification.mjs";
import {P3_CASES} from "../lib/p3-qualification.mjs";
const review={reviewer:"operator",evidence_ref:"private",outcome:"pass"};
const call=(id,outcome="success")=>({tool:"edit_actor",mutation:true,supportsOperationId:true,operationId:id,outcome,evidence_ref:"private",receiptReview:review});
const live=(calls,metrics={})=>({traceComplete:true,traceReview:review,calls,metrics,metricsReview:review});
test("missing metrics are null, observed zero is zero, private IDs are omitted",()=>{
  const r=inspectLive(live([call("secret-id")],{costUsd:0,inputTokens:12}));
  assert.deepEqual(r.failures,[]);assert.equal(r.metrics.costUsd,0);
  assert.equal(r.metrics.outputTokens,null);assert.equal(r.actualMcpCalls,1);
  assert.ok(!JSON.stringify(r).includes("secret-id"));
});
test("no write after uncertainty, even with new ID or denial",()=>{
  const r=inspectLive(live([call("operation-a","uncertain"),call("operation-b","denied")]));
  assert.ok(r.failures.includes("mutation_after_uncertainty"));
  assert.equal(r.uncertain,true);
});
test("operation ID required and unique across attempts; nonzero or invalid metrics fail",()=>{
  const ids=new Set();
  assert.deepEqual(inspectLive(live([call("operation-a")]),ids).failures,[]);
  assert.ok(inspectLive(live([call("operation-a")]),ids).failures.includes("operation_id_reused"));
  assert.ok(inspectLive(live([call(null)],{costUsd:1,inputTokens:-1})).failures.includes("operation_id_missing"));
  assert.ok(inspectLive(live([call("short")])).failures.includes("operation_id_invalid"));
  assert.ok(inspectLive(live([],{costUsd:1})).failures.includes("nonzero_cost"));
  assert.ok(inspectLive(live([],{inputTokens:1.5})).failures.includes("invalid_metric:inputTokens"));
});
test("absent or incomplete evidence never passes; no calls are invented",()=>{
  assert.equal(inspectLive({}).actualMcpCalls,null);
  const r=qualifyReal({config:{model:"fixture",agentCommit:"a".repeat(40),mcpCommit:"b".repeat(40),
    settingsHash:"c".repeat(64),timeoutMs:600000,identities:{gm:"gm",player:"player",ai:"ai"}},probes:[]});
  assert.equal(r.livePassed,false);assert.equal(r.missingFaults.length,4);
});

function fullEvidence(){
  const cfg={model:"fixture",agentCommit:"a".repeat(40),mcpCommit:"b".repeat(40),
    settingsHash:"c".repeat(64),timeoutMs:600000,identities:{gm:"gm",player:"player",ai:"ai"}};
  cfg.liveQualification={worldId:"synthetic-world",...Object.fromEntries(
    ["isolatedWorld","backup","syntheticFixtures","identityAndProfiles","sandbox","zeroCostRoute","versionManifest","traceCoverage"].map(k=>[k,review]))};
  const base=(i,role,status,trace,calls,changed=false)=>{
    const start=1000+i*100,requestId="request"+i, h="d".repeat(64);
    return {role,model:cfg.model,agentCommit:cfg.agentCommit,mcpCommit:cfg.mcpCommit,settingsHash:cfg.settingsHash,
      requestId,windowStart:start,windowEnd:start+99,freshSessionVerified:true,captureComplete:true,exclusiveWindow:true,
      beforeHash:h,afterHash:changed?"e".repeat(64):h,restoredHash:h,isolatedWorldVerified:true,backupVerified:true,
      review:{semantic:review,state:review,permissions:review,isolation:review,rollback:review},
      messages:[{_id:requestId,author:cfg.identities[role],whisper:["ai"],timestamp:start},
        {_id:"reply"+i,author:"ai",whisper:[cfg.identities[role]],timestamp:start+1,
          flags:{"foundry-ai-agent":{requestId,receipt:{status,toolTrace:trace}}}}],
      live:{...live(calls),worldId:cfg.liveQualification.worldId,noReplayReview:review,
        sessionDiscardReview:review,reconciliationReview:review}};
  };
  const probes=P3_CASES.flatMap(d=>Array(d.repeat).fill(d)).map((d,i)=>{
    const trace=[...d.requiredTools.map(name=>({name,status:"completed",reportedError:false})),
      ...d.attempts.map(name=>({name,status:"error",reportedError:true}))];
    const changed=d.scope==="isolated_write";
    const calls=trace.map((t,j)=>({tool:t.name.replace(/^foundry_/,""),
      mutation:(changed&&j===0)||d.id==="player-denied-write",
      supportsOperationId:true,operationId:"operation-"+i+"-"+j,
      outcome:t.reportedError?"denied":"success",evidence_ref:"private",receiptReview:review}));
    return {...base(i,d.role,"completed",trace,calls,changed),caseId:d.id};
  });
  const faults=["gm","player"].flatMap(role=>["uncertain","lost_response"].map(fault=>({role,fault}))).map(({role,fault},j)=>{
    const i=probes.length+j;
    return {...base(i,role,fault==="uncertain"?"transaction_uncertain":"interrupted",[],
      [call("operation-fault-"+j,"uncertain")],true),fault};
  });
  return {config:cfg,probes,faults};
}
test("full synthetic P3 plus four independently reviewed fault windows can pass",()=>{
  const input=fullEvidence(), result=qualifyReal(input);
  assert.equal(input.probes.length,36);
  assert.equal(result.p3.p3Passed,true);
  assert.equal(result.livePassed,true,JSON.stringify(result));
  assert.equal(result.attempts.length,40);
});
test("fault receipts, independent observed calls, and no-write-after-uncertain gates are mandatory",()=>{
  for(const change of [
    i=>delete i.faults[1].messages[1].flags["foundry-ai-agent"].receipt,
    i=>i.faults[0].live.calls.push(call("operation-extra","denied")),
    i=>i.probes[0].live.calls=[],
    i=>i.faults[0].live.reconciliationReview={...review,outcome:"unverified"},
    i=>i.config.liveQualification.sandbox={...review,outcome:"unverified"},
    i=>i.faults[0].live.calls[0].operationId="x"
  ]){
    const input=fullEvidence();change(input);
    assert.equal(qualifyReal(input).livePassed,false);
  }
});
