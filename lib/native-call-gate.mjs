// Experimental OpenCode v2.4.2 hook policy. NOT enabled in production config.
// MCP remains the authorization and transaction boundary. No game mechanics.
import { createHash } from "node:crypto";
import { nativePayload } from "./native-result-evidence.mjs";
import { requiresReconciliation } from "./transaction-outcome.mjs";

const READS=new Set(["world_info","list_documents","next_page","get_document","actor_sheet","list_packs",
  "search_compendium","rules_list_sources","rules_search","rules_read_page","validate_actor","compare_actors",
  "search_text","find_references","get_compendium_entry","audit_translation"]);
const NO_WRITE_TOOLS=new Set(["build_actor","progress_actor","complete_actor","advance","edit_actor","rest","use_item"]);
const commits={
  build_actor:["committed"],progress_actor:["committed"],complete_actor:["committed"],advance:["committed"],
  edit_actor:["committed"],rest:["rested"],use_item:["used","card"],apply_damage:["applied"]
};
export const RECONCILE_NOTICE="Agent guard: reconciliation required before further mutations.";
export function isFoundryTool(name){return /^foundry_[a-z0-9_]{1,60}$/.test(name||"");}
export function potentiallyMutating(name,input){
  if(!isFoundryTool(name))return false;
  const tool=name.slice(8);
  if(tool==="snapshots")return ![undefined,"list","show"].includes(input?.action);
  return !READS.has(tool);
}
function canonical(value,depth=0){
  if(depth>32)throw Error("Input nesting exceeds bound");
  if(Array.isArray(value))return value.map(v=>canonical(v,depth+1));
  if(value!==null&&typeof value==="object")return Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k],depth+1)]));
  return value;
}
function fingerprint(name,input){
  const value=JSON.stringify([name,canonical(input)]);
  if(value.length>1024*1024)throw Error("Input exceeds guard bound");
  return createHash("sha256").update(value).digest("hex");
}
export function classifyHookResult(name,event){
  if(event?.status!=="completed")return "uncertain";
  const result=event.result;
  if(!result||result.metadata?.isError===true||result.isError===true)return "uncertain";
  const all=[result.output,result.content].filter(x=>x!==undefined);
  if(all.some(output=>requiresReconciliation({status:"completed",output,metadata:result.metadata})))return "uncertain";
  const out=nativePayload(result.output??result.content);
  if(!out)return "uncertain";
  const tool=name.slice(8);
  if(NO_WRITE_TOOLS.has(tool)&&["decision_required","invalid_decision","preview","no_change"].includes(out.status))return "no_write_reported";
  if(commits[tool]?.includes(out.status))return "committed_reported";
  if(["roll","check"].includes(tool)&&Number.isFinite(out.total)&&
      (typeof out.formula==="string"||out.kind==="initiative"))return "committed_reported";
  // Raw/world tool acknowledgements are deliberately not inferred from arbitrary JSON.
  return "uncertain";
}
export class NativeCallGate{
  constructor(){this.session=null;this.active=null;this.held=false;this.seen=new Set();}
  before(event){
    if(!isFoundryTool(event?.tool))return {allow:true};
    if(event.codemode===true)return {allow:false,reason:"Code Mode is not qualified for this guard."};
    if(typeof event.sessionID!=="string"||!event.sessionID||typeof event.id!=="string"||!event.id)
      return {allow:false,reason:"Unrecognized tool hook identity."};
    if(this.session&&event.sessionID!==this.session)return {allow:false,reason:"Standalone guard session mismatch."};
    this.session=event.sessionID;
    if(!potentiallyMutating(event.tool,event.input))return {allow:true};
    if(this.held)return {allow:false,reason:RECONCILE_NOTICE};
    if(this.active)return {allow:false,reason:"Another potentially mutating call is still in flight; do not dispatch concurrently."};
    let digest;
    try{digest=fingerprint(event.tool,event.input);}catch{return {allow:false,reason:"Input cannot be bounded and correlated."};}
    if(this.seen.has(digest))return {allow:false,reason:"Identical previously committed mutation refused within this request."};
    if(this.seen.size>=200)return {allow:false,reason:"Mutation evidence budget exhausted."};
    this.active={sessionID:event.sessionID,id:event.id,tool:event.tool,digest};
    return {allow:true};
  }
  after(event){
    if(!this.active||event?.sessionID!==this.active.sessionID||event.id!==this.active.id||event.tool!==this.active.tool)
      return {observed:false,held:this.held};
    const active=this.active;this.active=null;
    const outcome=classifyHookResult(active.tool,event);
    if(outcome==="uncertain")this.held=true;
    if(outcome==="committed_reported")this.seen.add(active.digest);
    return {observed:true,outcome,held:this.held};
  }
}
