import test from "node:test";
import assert from "node:assert/strict";
import {summarizeNativeEvent,complianceNotice} from "../lib/native-result-evidence.mjs";
import {parseOpencodeEvents} from "../lib/opencode-events.mjs";
const event=(tool,value,input={})=>({type:"tool_use",part:{type:"tool",tool,state:{status:"completed",input,output:JSON.stringify({content:[{type:"text",text:JSON.stringify(value)}]})}}});
test("native decision evidence is bounded and retains IDs without names or raw inputs",()=>{
  const e=event("foundry_use_item",{status:"decision_required",step:{key:"activity:item",type:"activity",
    options:[{id:"attack",name:"private name"},{id:"bad",unavailable:true}],decision:{activity:"id"}}},{actor:"private actor"});
  const parsed=parseOpencodeEvents(JSON.stringify(e));
  assert.equal(parsed.evidence[0].outcome,"decision_required");
  assert.deepEqual(parsed.evidence[0].decision.offeredIds,["attack"]);
  assert.equal(parsed.evidence[0].decision.completeOptions,false);
  assert.doesNotMatch(JSON.stringify(parsed.evidence),/private name|private actor/);
});
test("independent non-pass status cannot be equated to native mechanical pass",()=>{
  const r=summarizeNativeEvent("foundry_validate_actor",{status:"completed",output:JSON.stringify({
    status:"passed_native_checks",compliance:{status:"NON_VERIFIABLE",blocking:true,diagnostics:[{code:"source_unknown",status:"NON_VERIFIABLE",blocking:true,evidence:"private"}]}})});
  assert.equal(r.outcome,"passed_native_checks");assert.equal(r.compliance.status,"NON_VERIFIABLE");
  assert.match(complianceNotice([r]),/non vérifiables/);
  assert.doesNotMatch(JSON.stringify(r),/private/);
});
test("recovered does not prove history and partial build takes precedence",()=>{
  const r=summarizeNativeEvent("foundry_build_actor",{status:"completed",output:JSON.stringify({status:"error",actor:{id:"actor",partial:true},
    recovered:[{key:"choice@1",value:{secret:"private"}}]})});
  assert.equal(r.outcome,"uncertain");assert.equal(r.recovered[0].provenance,"UNVERIFIED");
  assert.doesNotMatch(JSON.stringify(r),/private/);
});
