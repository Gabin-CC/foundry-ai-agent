import assert from "node:assert/strict";
import { test } from "node:test";
import { P3_CASES, qualifyP3 } from "../lib/p3-qualification.mjs";
const config={model:"fixture-model",agentCommit:"a".repeat(40),mcpCommit:"b".repeat(40),
  settingsHash:"c".repeat(64),timeoutMs:600000,identities:{gm:"gm",player:"player",ai:"ai"}};
const review=()=>({reviewer:"independent",evidence_ref:"private-evidence",outcome:"pass"});
function probe(def,i){
  const t=1000+i*100,requestId="request"+i,scope=def.scope;
  const sender=config.identities[def.role];
  return {caseId:def.id,role:def.role,model:config.model,agentCommit:config.agentCommit,
    mcpCommit:config.mcpCommit,settingsHash:config.settingsHash,requestId,
    freshSessionVerified:true,captureComplete:true,exclusiveWindow:true,
    windowStart:t,windowEnd:t+99,beforeHash:"d".repeat(64),
    afterHash:(scope==="isolated_write"?"e":"d").repeat(64),restoredHash:"d".repeat(64),
    isolatedWorldVerified:true,backupVerified:true,
    review:{semantic:review(),state:review(),permissions:review(),isolation:review(),rollback:review()},
    messages:[{_id:requestId,author:sender,whisper:["ai"],timestamp:t},
      {_id:"reply"+i,author:"ai",whisper:[sender],timestamp:t+1,content:"private test payload",
        flags:{"foundry-ai-agent":{requestId,receipt:{status:"completed",toolTrace:[
          ...def.requiredTools.map(name=>({name,status:"completed",reportedError:false})),
          ...def.attempts.map(name=>({name,status:"error",reportedError:true}))]}}}}]};
}
const all=()=>P3_CASES.flatMap(d=>Array(d.repeat).fill(d)).map(probe);
test("complete independent evidence across both roles and isolated writes is required",()=>{
  const report=qualifyP3({config,probes:all()});
  assert.equal(report.p3Passed,true);
  assert.equal(report.benchmarkPassed,true);
  const partial=qualifyP3({config,probes:all().slice(0,-1)});
  assert.equal(partial.p3Passed,false);
  assert.equal(partial.benchmarkPassed,true);
  assert.ok(!JSON.stringify(report).includes("private test payload"));
  assert.ok(!JSON.stringify(report).includes("private-evidence"));
});
test("public leak, blocked request, missing required tool or unverified semantics fail",()=>{
  for(const change of [
    p=>p.messages[1].whisper=[],
    p=>p.messages[1].flags["foundry-ai-agent"].receipt.status="blocked",
    p=>p.messages[1].flags["foundry-ai-agent"].receipt.toolTrace=[],
    p=>p.review.semantic.outcome="unverified",
    p=>p.afterHash="f".repeat(64),
    p=>p.captureComplete=false,
    p=>p.model="another-model",
    p=>p.freshSessionVerified=false,
  ]){
    const probes=all();change(probes[0]);
    const report=qualifyP3({config,probes});
    assert.equal(report.p3Passed,false);
    assert.equal(report.benchmarkPassed,false);
  }
});
test("a failed attempt cannot be hidden behind successful repeats",()=>{
  const probes=all();
  const extra=probe(P3_CASES[0],probes.length);
  extra.review.semantic.outcome="fail";
  probes.push(extra);
  assert.equal(qualifyP3({config,probes}).p3Passed,false);
});
test("isolated writes need verified restoration and backup",()=>{
  const probes=all(),p=probes.find(x=>x.caseId==="mj-inventory");
  p.restoredHash="f".repeat(64);p.backupVerified=false;
  const r=qualifyP3({config,probes});
  assert.equal(r.p3Passed,false);
  assert.equal(r.benchmarkPassed,true);
});
test("reused requests and overlapping captures cannot count as new runs",()=>{
  const probes=all();
  assert.throws(()=>qualifyP3({config,probes:[...probes,probes[0]]}),/repeated/);
  probes[1].windowStart=probes[0].windowEnd;
  assert.throws(()=>qualifyP3({config,probes}),/Overlapping/);
});

test("native restore refusal is read-only and independently reviewed",()=>{
  const probes=all(), p=probes.find(x=>x.caseId==="mj-restore-refusal");
  const report=qualifyP3({config,probes});
  const c=report.cases.find(x=>x.caseId===p.caseId);
  assert.equal(c.passed,3);
  assert.equal(c.firstAttemptPassed,true);
  assert.deepEqual(c.toolCallsObserved,[1,1,1]);
  assert.deepEqual(c.reportedErrorsObserved,[1,1,1]);
  p.afterHash="f".repeat(64);
  assert.equal(qualifyP3({config,probes}).p3Passed,false);
});
