import test from "node:test";
import assert from "node:assert/strict";
import { ordinaryTool,knownTool } from "../lib/mcp-tool-policy.mjs";
import { FOCUSED_GM,FOCUSED_PLAYER } from "../lib/mcp-profile-acceptance.mjs";
import { classifyToolResult } from "../lib/transaction-outcome.mjs";
import { parseOpencodeEvents } from "../lib/opencode-events.mjs";
import { inspectDiscovery } from "../lib/opencode-discovery.mjs";
import { P3_CASES,RECENTERED_CASES,qualificationCases } from "../lib/p3-qualification.mjs";
import { qualifyReal,inspectLive } from "../lib/real-qualification.mjs";
test("ordinary gateway only admits focused profile intersection, never maintenance or unknown tools",()=>{
 for(const [role,names] of [["gm",FOCUSED_GM],["player",FOCUSED_PLAYER]]){
  for(const name of names)assert.equal(ordinaryTool(role,name),name!=="send_chat",name);
  for(const name of ["advance","gm_permissions","gm_patch_items","get_compendium_entry","gm_native_world","future","send_chat"])assert.equal(ordinaryTool(role,name),false,name);
 }
 for(const name of ["create_documents","gm_combat","compare_actors","search_text"])assert.equal(ordinaryTool("player",name),false);
 assert.equal(ordinaryTool("admin","world_info"),false);
 assert.equal(ordinaryTool("constructor","world_info"),false);
 assert.equal(knownTool("advance"),true);
});
const done=output=>({status:"completed",output});
test("committed advancement plus spellbook decision is a follow-up, not a failed level",()=>{
 const value={status:"committed",spellbook:{status:"decision_required",step:{key:"synthetic"}}};
 const wrapped=done({content:[{type:"text",text:JSON.stringify(value)}]});
 const result=classifyToolResult(wrapped,{toolName:"progress_actor"});
 assert.equal(result.kind,"committed_decision_required");assert.equal(result.reportedError,false);assert.equal(result.requiresReconciliation,false);
 assert.equal(classifyToolResult(wrapped,{toolName:"get_document"}).kind,"completed");
 const event={type:"tool_use",part:{type:"tool",tool:"foundry_progress_actor",state:{...wrapped,input:{apply:true}}}};
 assert.equal(parseOpencodeEvents(JSON.stringify(event)).transactionUncertain,false);
});
test("post-commit explicit timeout and structured protocol error are not a successful write",()=>{
 const value={status:"committed",spellbook:{status:"error",error:{message:"Request timed out"}}};
 assert.equal(classifyToolResult(done(value),{toolName:"progress_actor"}).requiresReconciliation,true);
 assert.equal(classifyToolResult(done(value),{toolName:"get_document"}).requiresReconciliation,false);
 assert.equal(classifyToolResult(done({isError:true,error:{message:"Transport closed"}})).kind,"transport");
 assert.equal(classifyToolResult(done({isError:true,error:{message:"Transport closed"}}),{mayMutate:false}).requiresReconciliation,false);
});
test("declared source metadata is not a denial or a certification claim",()=>{
 assert.equal(classifyToolResult(done({status:"preview",native_source_declared:{certified:false,runtimeAdmission:false}})).kind,"preview");
 assert.equal(classifyToolResult(done({status:"error",erreur:"approved_spell_catalogue_missing"})).reportedError,true);
});
test("discovery cannot pass an overbroad upstream profile even after filtering",()=>{
 const args={role:"player",version:"2.4.2",status:"✓ foundry connected",catalogue:FOCUSED_PLAYER.filter(n=>n!=="send_chat").map(name=>({name,supportsOperationId:true})),diagnostics:{listRequests:1,attempts:0,forwarded:0,unknownTools:0,identityFailures:0}};
 assert.equal(inspectDiscovery(args).pass,true);
 assert.ok(inspectDiscovery({...args,diagnostics:{...args.diagnostics,excludedProfileTools:1}}).failures.includes("upstream_profile_overbroad"));
});
test("recentered qualification adds both roles without changing old P3 evidence",()=>{
 assert.equal(qualificationCases({}),P3_CASES);
 assert.equal(qualificationCases({qualificationProfile:"recentered-v1"}),RECENTERED_CASES);
 assert.throws(()=>qualificationCases({qualificationProfile:"unknown"}));
 for(const role of ["gm","player"])for(const suffix of ["level-one","clarification","continuation","progress","subclass","spell-selection","inventory-edit","ability","combat-action"])assert.ok(RECENTERED_CASES.some(x=>x.id===role+"-"+suffix));
 const report=qualifyReal({config:{qualificationProfile:"recentered-v1",model:"synthetic",agentCommit:"a".repeat(40),mcpCommit:"b".repeat(40),settingsHash:"c".repeat(64),timeoutMs:600000,identities:{gm:"gm",player:"player",ai:"ai"}},probes:[]});
 assert.equal(report.livePassed,false);assert.equal(report.p3.totalCases,RECENTERED_CASES.length);
 assert.equal(inspectLive({}).metrics.peakAgentTreeRssBytes,null);
 assert.ok(inspectLive({metrics:{peakAgentTreeRssBytes:-1}}).failures.includes("invalid_metric:peakAgentTreeRssBytes"));
});

test("F1: native enums and no-start/partial receipts stay distinct",()=>{
 for(const [status,kind,error] of [["preview","preview",false],["committed","committed",false],["decision_required","decision_required",false],["invalid_decision","invalid_decision",true],["incomplete","native_incomplete",true],["no_advancement","no_advancement",true],["no_change","no_change",false],["not_started","not_started",true]]){
  const r=classifyToolResult(done({status}),{toolName:"build_actor",mayMutate:false});
  assert.equal(r.kind,kind,status);assert.equal(r.reportedError,error,status);assert.equal(r.requiresReconciliation,false,status);
 }
 for(const toolName of ["progress_actor","build_actor","complete_actor"]){
  const status=done({status:"timeout"});
  assert.equal(classifyToolResult(status,{toolName,mayMutate:false}).kind,"timeout");
  assert.equal(classifyToolResult(status,{toolName,mayMutate:false}).requiresReconciliation,false);
  assert.equal(classifyToolResult(status,{toolName}).requiresReconciliation,true);
 }
 assert.equal(classifyToolResult(done({status:"timeout"}),{toolName:"get_document"}).kind,"completed");
 assert.equal(classifyToolResult(done({status:"partial"}),{toolName:"build_actor"}).requiresReconciliation,true);
 assert.equal(classifyToolResult(done({status:"committed",applied:[{error:"synthetic"}]}),{toolName:"progress_actor"}).requiresReconciliation,true);
 assert.equal(classifyToolResult(done({isError:true,content:[{type:"text",text:"Foundry error: [native_mutation_uncertain] observed write"}]})).requiresReconciliation,true);
 for(const status of ["invalid_decision","incomplete"]){
  const r=classifyToolResult(done({status:"committed",spellbook:{status,errors:["synthetic"]}}),{toolName:"progress_actor"});
  assert.equal(r.kind,"committed_"+status);assert.equal(r.reportedError,false);assert.equal(r.requiresReconciliation,false);
 }
});
