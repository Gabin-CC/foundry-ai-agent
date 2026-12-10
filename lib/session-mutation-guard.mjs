// Trusted bridge-side write fence. No model instructions or generated IDs are trusted.
import { createHash } from "node:crypto";
import { mkdir, lstat, realpath, open, readFile, unlink } from "node:fs/promises";
import { join, resolve } from "node:path";
import { requiresReconciliation } from "./transaction-outcome.mjs";

const hash = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const canonical = value => Array.isArray(value) ? value.map(canonical) :
  value && typeof value === "object" ? Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])])) : value;
const safeId = /^[A-Za-z0-9][A-Za-z0-9_.-]{7,127}$/;
const READ = new Set(["world_info","list_documents","next_page","get_document","actor_sheet","list_packs",
  "search_compendium","get_compendium_entry","rules_list_sources","rules_search","rules_read_page",
  "validate_actor","compare_actors","audit_translation","search_text","find_references","gm_permissions"]);
const PREVIEW = new Set(["advance","progress_actor","edit_actor","complete_actor","build_actor","gm_check_ids","gm_sync_items","gm_patch_items"]);
export function readOnlyCall(name,args) {
  return READ.has(name) || (PREVIEW.has(name) && (args.apply===false || args.apply===undefined)) ||
    (name==="rest" && args.apply===false) ||
    (["gm_scene","gm_music","gm_token","cards"].includes(name) && args.action==="list") ||
    (name==="gm_combat" && args.action==="status") ||
    (name==="roll_table" && args.action==="show") ||
    (name==="gm_show" && args.preview===true) ||
    (name==="give_loot" && Array.isArray(args.compendium_items) && args.compendium_items.length>0 && args.currency===undefined && args.items===undefined && (args.apply===false||args.apply===undefined)) ||
    (name==="snapshots" && ((args.action===undefined||["list","show"].includes(args.action)) || (args.action==="restore" && args.dry_run===true)));
}
export function guardError(message, uncertain=false, id) {
  return {isError:true,content:[{type:"text",text:message}],
    ...(uncertain?{_meta:{"foundry/operation":{status:"uncertain",...(id?{id}:{})}}}:{})};
}
const uncertainResult = id => guardError("Mutation outcome requires reconciliation; write receipt retained: agent session fence. Operator review required.",true,id);
async function syncDir(dir) {
  const h=await open(dir,"r");try{await h.sync();}finally{await h.close();}
}
async function privateDir(dir) {
  await mkdir(dir,{recursive:true,mode:0o700});
  const st=await lstat(dir);
  if(!st.isDirectory()||st.isSymbolicLink()||(st.mode&0o077)||await realpath(dir)!==dir||
      (process.getuid && st.uid!==process.getuid())) throw Error("Unsafe mutation guard storage");
}
async function put(file,value,dir) {
  const h=await open(file,"wx",0o600);
  try{await h.writeFile(JSON.stringify(value));await h.sync();}finally{await h.close();}
  await syncDir(dir);
}
async function exists(file) {
  try{await lstat(file);return true;}catch(e){if(e.code==="ENOENT")return false;throw e;}
}
async function read(file) {
  try{return JSON.parse(await readFile(file,"utf8"));}catch(e){if(e.code==="ENOENT")return null;throw e;}
}
export function operationIdentity(identity,name,args) {
  const {operation_id:ignored,...body}=args;
  return "agent-"+hash([identity.world,identity.sender,identity.principal,identity.role,identity.revision??null,identity.conversation,identity.request,name,canonical(body)]);
}
export async function createSessionMutationGuard({root,identity,verify,forward,catalog}) {
  for(const key of ["world","sender","principal","role","conversation","request"])
    if(typeof identity[key]!=="string"||!identity[key])throw Error("Missing verified mutation identity");
  const base=resolve(root),dir=join(base,hash([identity.world,identity.sender]));
  await privateDir(base);await privateDir(dir);
  const pending=join(dir,"pending.json"),sealed=join(dir,"sealed.json");
  let active=false, forwarded=false, awaitingDelivery=false, sticky=await exists(pending)||await exists(sealed);
  async function seal(){
    sticky=true;
    try{await put(sealed,{version:1,reason:"session_interrupted"},dir);}catch(e){if(e.code!=="EEXIST")throw e;}
  }
  async function uncertain(){return sticky||active||await exists(pending)||await exists(sealed);}
  async function finalize(retain){
    if(retain||sticky){sticky=true;await seal().catch(()=>{});}
    else{try{await unlink(pending);await syncDir(dir);}catch{await seal().catch(()=>{});}}
    active=false;awaitingDelivery=false;
  }
  async function finishDelivery(delivered){
    if(!delivered)await seal();
    if(awaitingDelivery){awaitingDelivery=false;await finalize(!delivered);}
  }
  async function call(name,args={}, {deferDelivery=false}={}) {
    if(!args||typeof args!=="object"||Array.isArray(args))return guardError("Invalid MCP arguments");
    const tool=catalog.get(name);
    if(!tool||name==="send_chat")return guardError("Tool not allowed by session catalogue");
    const {operation_id:alias,...body}=args;
    if(readOnlyCall(name,body)){
      if(!await verify())return guardError("Session identity changed");
      const response=await forward(name,body);
      if(requiresReconciliation({status:"completed",output:response})){
        await seal();
      }
      return response;
    }
    if(active)return guardError("Another mutation is in progress; no mutation sent");
    if(await uncertain()){await seal();return uncertainResult();}
    if(!tool.inputSchema?.properties?.operation_id)return guardError("Mutation blocked: upstream operation_id contract missing");
    if(alias!==undefined&&(typeof alias!=="string"||!safeId.test(alias)))return guardError("Invalid operation_id");
    const id=operationIdentity(identity,name,body),record=join(dir,id+".json");
    // O_EXCL serializes even separate bridge processes. Crash or ambiguous cleanup stays fenced.
    try{await put(pending,{version:1,id},dir);}catch(e){sticky=true;return uncertainResult(id);}
    active=true;
    let sent=false,retain=false;
    try{
      if(!await verify())return guardError("Session identity changed");
      if(alias!==undefined){
        const aliasFile=join(dir,"alias-"+hash([identity.conversation,identity.request,alias])+".json");
        const old=await read(aliasFile);
        if(old&&old.id!==id)return guardError("operation_id collision; no mutation sent");
        if(!old)await put(aliasFile,{id},dir);
      }
      if(await exists(record))return guardError("Duplicate operation refused; inspect Foundry state; no replay");
      await put(record,{version:1,id},dir);
      sent=true;forwarded=true;
      const response=await forward(name,{...body,operation_id:id});
      const meta=response?._meta?.["foundry/operation"];
      // An absent/mismatched receipt or any error is not proof of no write.
      retain=requiresReconciliation({status:"completed",output:response}) ||
        !response || response.isError===true || meta?.id!==id ||
        !["acknowledged","not_started"].includes(meta?.status);
      if(retain)return uncertainResult(id);
      if(deferDelivery)awaitingDelivery=true;
      return response;
    }catch{
      retain=sent;
      return retain?uncertainResult(id):guardError("Mutation guard failed before forwarding");
    }finally{
      if(!awaitingDelivery)await finalize(retain);
    }
  }
  return {call,uncertain,seal,finishDelivery,hasForwarded:()=>forwarded};
}
