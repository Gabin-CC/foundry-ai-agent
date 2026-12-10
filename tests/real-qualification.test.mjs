import test from "node:test";
import assert from "node:assert/strict";
import {inspectLive,qualifyReal} from "../lib/real-qualification.mjs";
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
