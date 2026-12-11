import test from "node:test";
import assert from "node:assert/strict";
import { classifyToolResult, requiresReconciliation } from "../lib/transaction-outcome.mjs";
import { parseOpencodeEvents } from "../lib/opencode-events.mjs";
import { knownTool,readOnlyCall } from "../lib/mcp-tool-policy.mjs";
const result=output=>({status:"completed",output});
test("generic timeout and lost response are ambiguous for writes, reported errors for reads",()=>{
 for(const text of ["Request timed out","MCP error -32001: Request timed out","Foundry error: native worker timeout","Erreur Foundry : délai dépassé","ETIMEDOUT","Transport closed","Mutation receipt cleanup failed; inspect Foundry and receipt: synthetic"]){
  const wrapped=result({isError:true,content:[{type:"text",text}]});
  assert.equal(requiresReconciliation(wrapped),true,text);
  if(!text.startsWith("Mutation receipt")) {
   const read=classifyToolResult(wrapped,{mayMutate:false});
   assert.equal(read.reportedError,true,text);assert.equal(read.requiresReconciliation,false,text);
  }
 }
 assert.equal(classifyToolResult({status:"error",error:{message:"Request timed out"}}).kind,"timeout");
 assert.equal(classifyToolResult(result("MCP transaction not started: timeout")).kind,"not_started");
 assert.equal(requiresReconciliation(result("MCP transaction not started: timeout")),false);
});
test("classification distinguishes decisions, native structured errors and document prose",()=>{
 assert.equal(classifyToolResult(result(JSON.stringify({status:"decision_required"}))).kind,"decision_required");
 assert.equal(classifyToolResult(result({content:[{type:"text",text:'{"status":"error","erreur":"timeout"}'}]})).requiresReconciliation,true);
 assert.equal(classifyToolResult(result({structuredContent:{native_completion:{requires_reconciliation:true}}})).requiresReconciliation,true);
 assert.equal(classifyToolResult(result({content:[{type:"text",text:'{"description":"Request timed out","notes":{"isError":true}}'}]})).reportedError,false);
});
test("NDJSON read timeout is error but write timeout sticks through later text and error",()=>{
 const event=(tool,input,output)=>({type:"tool_use",part:{type:"tool",tool,state:{status:"completed",input,output}}});
 const read=event("foundry_actor_sheet",{},"Request timed out"),write=event("foundry_progress_actor",{apply:true},"Request timed out");
 const parse=events=>parseOpencodeEvents(events.map(JSON.stringify).join("\n"));
 assert.equal(parse([read]).transactionUncertain,false);
 assert.equal(parse([read]).toolTrace[0].reportedError,true);
 assert.equal(parse([write,read,{type:"error"}]).transactionUncertain,true);
 assert.equal(parse([write,read,{type:"error"}]).text,"");
});
test("unknown/retired names cannot obtain read privilege, dry runs require explicit true",()=>{
 for(const name of ["future","gm_native_world","send_chat","rebuild_actor"])assert.equal(knownTool(name),false);
 for(const name of ["update_documents","delete_documents","localize_actor"]){
  assert.equal(readOnlyCall(name,{dry_run:true}),true);
  assert.equal(readOnlyCall(name,{}),false);
  assert.equal(readOnlyCall(name,{dry_run:"true"}),false);
 }
 for(const name of ["roll","check","gm_pause","gm_tile","upload_file","add_from_compendium"])assert.equal(readOnlyCall(name,{}),false);
 assert.equal(readOnlyCall("give_loot",{compendium_items:[{}],currency:{},apply:false}),false);
});

test("native unqualified lifecycle and mixed no-start plus transport evidence remain uncertain",()=>{
 assert.equal(requiresReconciliation(result("Foundry error: Native lifecycle unqualified; receipt retained; reconcile before retrying. Observed: synthetic")),true);
 assert.equal(requiresReconciliation(result({isError:true,content:[{type:"text",text:"MCP transaction not started: timeout"},{type:"text",text:"Request timed out"}]})),true);
 assert.equal(classifyToolResult(result("Online restoration prohibited; use offline operator reconciliation")).reportedError,true);
});
