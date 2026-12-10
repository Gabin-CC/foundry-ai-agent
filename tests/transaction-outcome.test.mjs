import test from "node:test";
import assert from "node:assert/strict";
import { requiresReconciliation } from "../lib/transaction-outcome.mjs";
import { parseOpencodeEvents } from "../lib/opencode-events.mjs";
import { safeWhisperReceipt } from "../lib/whisper-receipt.mjs";
import { FoundryMessageBridge } from "../lib/bridge.mjs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
const warning = "Mutation outcome requires reconciliation; write receipt retained: private-id. No further MCP mutations for this world until operator review.";
const result = output => ({status:"completed",output});
test("recognizes #178 warning in the second MCP content block", () => {
  assert.equal(requiresReconciliation(result(JSON.stringify({isError:true,content:[{type:"text",text:"Error"},{type:"text",text:warning}]}))),true);
  assert.equal(requiresReconciliation(result(JSON.stringify({outcome:"uncertain",mutation_receipt:"private-id"}))),true);
  assert.equal(requiresReconciliation({status:"error",error:"Unresolved MCP mutation receipt for this world. Operator reconciliation required before any further mutation."}),true);
});
test("does not interpret nested document prose or ordinary decisions as reconciliation", () => {
  assert.equal(requiresReconciliation(result(JSON.stringify({description:warning}))),false);
  assert.equal(requiresReconciliation(result(JSON.stringify({status:"decision_required",step:{key:"x"}}))),false);
  assert.equal(requiresReconciliation({status:"error",error:"Permission denied"}),false);
});
test("uncertain evidence is sticky, marked as error and never stores receipt identifiers", () => {
  const event=(tool,output)=>({type:"tool_use",part:{type:"tool",tool,state:result(output)}});
  const parsed=parseOpencodeEvents([event("foundry_progress_actor",warning),event("foundry_actor_sheet","{}"),{type:"text",part:{text:"<p>Success</p>"}}].map(JSON.stringify).join("\n"));
  assert.equal(parsed.transactionUncertain,true);
  assert.equal(parsed.toolTrace[0].reportedError,true);
  assert.equal(JSON.stringify(parsed.toolTrace).includes("private-id"),false);
  assert.equal(safeWhisperReceipt({status:"transaction_uncertain",toolTrace:parsed.toolTrace}).status,"transaction_uncertain");
});
test("bridge overrides success prose, discards uncertain session and retries delivery only", async t => {
  const dir=await mkdtemp(join(tmpdir(),"agent-tx-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const messages=[], replies=[], sessions=[];
  let attempts=0;
  const bridge=new FoundryMessageBridge({
    stateFile:join(dir,"state.json"),aiId:"ai",usersById:{p:{name:"Player",role:2}},
    fetchMessages:async()=>messages,logger:{error(){}},
    ask:async (_prompt,session)=>{sessions.push(session);return {sessionID:"ses_test",text:"<p>Success</p>",transactionUncertain:sessions.length===1};},
    sendReply:async (_sender,html,_id,receipt)=>{if(++attempts===1)throw Error("lost reply");replies.push({html,receipt});}
  });
  await bridge.initialize();
  messages.push({_id:"one",timestamp:1,user:"p",content:"advance",whisper:["ai"]});
  await bridge.poll();await bridge.waitForIdle();
  await bridge.poll();await bridge.waitForIdle();
  assert.equal(sessions.length,1);
  assert.equal(replies[0].receipt.status,"transaction_uncertain");
  assert.doesNotMatch(replies[0].html,/Success/);
  messages.push({_id:"two",timestamp:2,user:"p",content:"inspect",whisper:["ai"]});
  await bridge.poll();await bridge.waitForIdle();
  assert.deepEqual(sessions,[undefined,undefined]);
});

test("candidate metadata and replay guard stop writes without trusting nested prose",()=>{
 const wrapped={status:"completed",output:JSON.stringify({_meta:{"foundry/operation":{id:"request-123",status:"uncertain"}},content:[]})};
 assert.equal(requiresReconciliation(wrapped),true);
 assert.equal(requiresReconciliation({status:"completed",output:JSON.stringify({native_completion:{requires_reconciliation:true}})}),true);
 assert.equal(requiresReconciliation({status:"error",error:"Operation ID already recorded (acknowledged); no replay. Inspect current Foundry state."}),true);
 assert.equal(requiresReconciliation({status:"completed",output:JSON.stringify({_meta:{"foundry/operation":{status:"acknowledged"}},content:[]})}),false);
 assert.equal(requiresReconciliation({status:"completed",output:JSON.stringify({description:"Operation ID already recorded (uncertain); no replay"})}),false);
});

 test("error events cannot erase reconciliation evidence or accept success prose", () => {
  const uncertain={type:"tool_use",sessionID:"ses_test",part:{type:"tool",tool:"foundry_progress_actor",state:result(warning)}};
  const error={type:"error",sessionID:"ses_test"};
  for(const stream of [[uncertain,error],[error,uncertain],[uncertain,{type:"text",sessionID:"ses_other",part:{text:"private"}}]]) {
    const parsed=parseOpencodeEvents(stream.map(JSON.stringify).join("\n"),"ses_test");
    assert.equal(parsed.transactionUncertain,true);assert.equal(parsed.text,"");assert.deepEqual(parsed.ruleCalls,[]);
  }
  assert.throws(()=>parseOpencodeEvents(JSON.stringify(error),"ses_test"),/error event/);
 });
