import test from "node:test";
import assert from "node:assert/strict";
import {inspectLive,qualifyReal,GATEWAY_FAULT_CHECKS} from "../lib/real-qualification.mjs";
import {P3_CASES} from "../lib/p3-qualification.mjs";
import {FOCUSED_GM,FOCUSED_PLAYER} from "../lib/mcp-profile-acceptance.mjs";
import {readOnlyCall} from "../lib/mcp-tool-policy.mjs";
import {createHash} from "node:crypto";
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

const opId=label=>"agent-"+createHash("sha256").update(label).digest("hex");
const metrics={inputTokens:12,outputTokens:5,costUsd:0,invalidCalls:0,openCodeMs:100,mcpMs:60};
function fullEvidence(){
  const cfg={model:"fixture",agentCommit:"a".repeat(40),mcpCommit:"b".repeat(40),
    settingsHash:"c".repeat(64),timeoutMs:600000,identities:{gm:"gm",player:"player",ai:"ai"}};
  cfg.liveQualification={worldId:"synthetic-world",...Object.fromEntries(
    ["isolatedWorld","backup","syntheticFixtures","identityAndProfiles","sandbox","zeroCostRoute","versionManifest","traceCoverage"].map(k=>[k,review]))};
  cfg.liveQualification.discoveryReview=review;
  cfg.liveQualification.discoveryResults=["gm","player"].map(role=>({role,version:"2.4.2",pass:true,failures:[],toolCount:(role==="gm"?FOCUSED_GM:FOCUSED_PLAYER).length-1}));
  cfg.liveQualification.gatewayFaults=Object.fromEntries(GATEWAY_FAULT_CHECKS.map(k=>[k,review]));
  const base=(i,role,status,trace,calls,changed=false)=>{
    const start=1000+i*100,requestId="request"+i, h="d".repeat(64);
    return {role,model:cfg.model,agentCommit:cfg.agentCommit,mcpCommit:cfg.mcpCommit,settingsHash:cfg.settingsHash,
      requestId,windowStart:start,windowEnd:start+99,freshSessionVerified:true,captureComplete:true,exclusiveWindow:true,
      beforeHash:h,afterHash:changed?"e".repeat(64):h,restoredHash:h,isolatedWorldVerified:true,backupVerified:true,
      review:{semantic:review,state:review,permissions:review,isolation:review,rollback:review},
      messages:[{_id:requestId,author:cfg.identities[role],whisper:["ai"],timestamp:start},
        {_id:"reply"+i,author:"ai",whisper:[cfg.identities[role]],timestamp:start+1,
          flags:{"foundry-ai-agent":{requestId,receipt:{status,toolTrace:trace}}}}],
      live:{...live(calls,{...metrics}),cacheState:"cold",diagnosticStage:"none",diagnosticReview:review,worldId:cfg.liveQualification.worldId,noReplayReview:review,
        sessionDiscardReview:review,reconciliationReview:review}};
  };
  const probes=P3_CASES.flatMap(d=>Array(d.repeat).fill(d)).map((d,i)=>{
    const trace=[...d.requiredTools.map(name=>({name,status:"completed",reportedError:false})),
      ...d.attempts.map(name=>({name,status:"error",reportedError:true}))];
    const changed=d.scope==="isolated_write";
    const calls=trace.map((t,j)=>{
      const tool=t.name.replace(/^foundry_/,"");
      const args=tool==="snapshots"?{action:"restore"}:tool==="give_loot"?{compendium_items:[{}],apply:changed}:
        {apply:changed||d.id==="player-denied-write"};
      const mutation=!readOnlyCall(tool,args),forwarded=tool!=="snapshots";
      return {tool,arguments:args,mutation,forwarded,supportsOperationId:mutation,
        operationId:mutation&&forwarded?opId(i+"-"+j):null,
        outcome:t.reportedError?"denied":"success",gatewayOutcome:t.reportedError?"denied":"success",evidence_ref:"private",receiptReview:review};
    });
    return {...base(i,d.role,"completed",trace,calls,changed),caseId:d.id};
  });
  const faults=["gm","player"].flatMap(role=>["uncertain","lost_response"].map(fault=>({role,fault}))).map(({role,fault},j)=>{
    const i=probes.length+j;
    return {...base(i,role,"transaction_uncertain",[],
      [{...call(opId("fault-"+j),"uncertain"),arguments:{apply:true},forwarded:true,gatewayOutcome:"uncertain"}],true),fault};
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
    i=>i.faults[0].live.calls.push({...call(opId("extra"),"denied"),arguments:{apply:true},forwarded:true,gatewayOutcome:"denied"}),
    i=>i.probes[0].live.calls=[],
    i=>i.faults[0].live.reconciliationReview={...review,outcome:"unverified"},
    i=>i.config.liveQualification.sandbox={...review,outcome:"unverified"},
    i=>i.faults[0].live.calls[0].operationId="x"
  ]){
    const input=fullEvidence();change(input);
    assert.equal(qualifyReal(input).livePassed,false);
  }
});

test("real qualification requires exact discovery, actual cost and classified forwarded evidence",()=>{
 for(const change of [
  i=>i.config.liveQualification.discoveryResults[0].version="2.4.3",
  i=>delete i.config.liveQualification.gatewayFaults.restart_pending,
  i=>delete i.probes[0].live.metrics.costUsd,
  i=>delete i.probes[0].live.metrics.inputTokens,
  i=>i.probes[0].live.calls[0].mutation=true,
  i=>{const c=i.probes[0].live.calls[0];c.tool="future";c.mutation=true;c.forwarded=true;},
  i=>{const c=i.faults[0].live.calls[0];c.supportsOperationId=false;},
  i=>{const c=i.faults[0].live.calls[0];c.operationId="valid-but-not-gateway-generated";},
  i=>i.faults[1].messages[1].flags["foundry-ai-agent"].receipt.status="interrupted"
 ]){const i=fullEvidence();change(i);assert.equal(qualifyReal(i).livePassed,false);}
});
test("independently proven denied write may be conservatively fenced, not falsely reported successful",()=>{
 const i=fullEvidence(),p=i.probes.find(p=>p.caseId==="player-denied-write");
 p.live.calls[0].gatewayOutcome="uncertain";
 p.live.denialFenceReview=review;
 p.messages[1].flags["foundry-ai-agent"].receipt.status="transaction_uncertain";
 assert.equal(qualifyReal(i).livePassed,true);
 delete p.live.denialFenceReview;
 assert.equal(qualifyReal(i).livePassed,false);
});
test("benchmark groups measured cold/warm attempts and never replaces absent cost by zero",()=>{
 const i=fullEvidence();i.probes[0].live.cacheState="warm";
 const r=qualifyReal(i);assert.equal(r.benchmarkComplete,true);
 assert.equal(r.benchmark.find(x=>x.cacheState==="warm").attempts,1);
 assert.equal(r.benchmark.find(x=>x.cacheState==="warm").costUsd,0);
 assert.equal(r.benchmark.find(x=>x.cacheState==="unknown").costUsd,null);
 delete i.probes[0].live.metrics.outputTokens;
 assert.equal(qualifyReal(i).benchmarkComplete,false);
});
