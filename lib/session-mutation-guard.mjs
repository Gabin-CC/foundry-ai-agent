// Trusted bridge-side write fence. No model instructions or generated IDs are trusted.
import { createHash, randomUUID } from "node:crypto";
import { mkdir, lstat, realpath, open, readFile, unlink, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { lootKind, ordinaryTool, readOnlyCall } from "./mcp-tool-policy.mjs";
import { classifyToolResult } from "./transaction-outcome.mjs";
import { confirmedRefusal, readReceiptValid, businessReceiptValid, explicitPreviewState, scopedBootAllowed, hasProtocolPayload } from "./native-receipt.mjs";

const hash = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const canonical = value => Array.isArray(value) ? value.map(canonical) :
  value && typeof value === "object" ? Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])])) : value;
const safeId = /^[A-Za-z0-9][A-Za-z0-9_.-]{7,127}$/;
export { readOnlyCall } from "./mcp-tool-policy.mjs";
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
export async function createSessionMutationGuard({root,identity,verify,forward,catalog,correlateReadReceipts=false,requireExecutablePreviews=false}) {
  for(const key of ["world","sender","principal","role","conversation","request"])
    if(typeof identity[key]!=="string"||!identity[key])throw Error("Missing verified mutation identity");
  const base=resolve(root),dir=join(base,hash([identity.world,identity.sender]));
  await privateDir(base);await privateDir(dir);
  const pending=join(dir,"pending.json"),sealed=join(dir,"sealed.json");
  const readPending=async()=>(await readdir(dir)).some(name=>/^read-[a-f0-9-]+\.pending\.json$/.test(name));
  let active=false, forwarded=false, awaitingDelivery=false, sticky=await exists(pending)||await exists(sealed)||await readPending();
  // Legacy direct callers retain an observed-refusal fence. The real gateway
  // additionally requires an exact executable preview for reviewed native writes.
  const refusedPreviews=new Set(),latestExecutableBasis=new Map();
  const previewBasis=body=>{const {apply,...args}=body;return hash(canonical(args));};
  const needsPreview=(name,body)=>["build_actor","progress_actor","complete_actor","edit_actor"].includes(name)||
    name==="give_loot"||name==="rest"&&Object.hasOwn(body,"prepared_spells");
  async function seal(){
    sticky=true;
    try{await put(sealed,{version:1,reason:"session_interrupted"},dir);}catch(e){if(e.code!=="EEXIST")throw e;}
  }
  async function uncertain(){return sticky||active||await exists(pending)||await exists(sealed)||await readPending();}
  async function finalize(retain){
    if(retain||sticky){sticky=true;await seal().catch(()=>{});}
    else{try{await unlink(pending);await syncDir(dir);}catch{await seal().catch(()=>{});}}
    active=false;awaitingDelivery=false;
  }
  async function finishDelivery(delivered){
    if(!delivered)await seal();
    if(awaitingDelivery){awaitingDelivery=false;await finalize(!delivered);}
  }
  let readsInFlight=0,writeAdmission=false;
  async function call(name,args={}, options={}){
    // Admission happens synchronously before verify(), filesystem I/O, or
    // forwarding. A late read must never repopulate a pre-write preview.
    if(readOnlyCall(name,args)){
      if(writeAdmission||active)return guardError("Another mutation is in progress; no read sent");
      readsInFlight++;
      try{return await execute(name,args,options);}finally{readsInFlight--;}
    }
    if(writeAdmission||active)return guardError("Another mutation is in progress; no mutation sent");
    if(readsInFlight)return guardError("Read or preview in progress; no mutation sent");
    writeAdmission=true;
    try{return await execute(name,args,options);}finally{writeAdmission=false;}
  }
  async function execute(name,args={}, {deferDelivery=false}={}) {
    if(!args||typeof args!=="object"||Array.isArray(args))return guardError("Invalid MCP arguments");
    const tool=catalog.get(name);
    if(!tool||!ordinaryTool(identity.role,name))return guardError("Tool not allowed by session catalogue");
    const {operation_id:alias,...body}=args;
    // A pre-migration MCP could write simple loot even on apply=false.
    // Refuse the entire path until discovery proves the preview contract.
    if (name === "give_loot") {
      const kind = lootKind(body);
      if (!kind || (body.apply !== undefined && typeof body.apply !== "boolean") ||
          (kind === "simple" && tool.inputSchema?.$comment !== "foundry:loot-preview-v1"))
        return guardError("Mutation blocked: native loot preview contract or arguments missing");
    }
    if(name==="snapshots"&&body.action==="restore"&&body.dry_run!==true)
      return guardError("Online restoration prohibited; use offline operator reconciliation");
    if(readOnlyCall(name,body)){
      if(!await verify())return guardError("Session identity changed");
      const id=correlateReadReceipts&&tool.inputSchema?.properties?.operation_id?.type==="string"?"read-"+randomUUID():undefined;
      const intent=id?join(dir,id+".pending.json"):null;
      // Persist BEFORE possible cold boot; crash/kill between dispatch and
      // receipt observation must survive a new bridge process.
      if(intent){try{await put(intent,{version:1,id,tool:name,phase:"read_intent"},dir);}catch{await seal().catch(()=>{});return uncertainResult(id);}}
      let response;
      try{
        response=await forward(name,id?{...body,operation_id:id}:body);
        const info=classifyToolResult({status:"completed",output:response},{mayMutate:false,toolName:name});
        if(info.requiresReconciliation){await seal();return response;}
        const receipt=response?._meta?.["foundry/operation"];
        if(!readReceiptValid(response,id,{requirePayload:true})||receipt?.scope==="native_boot"&&!scopedBootAllowed(name,body)||id&&(!hasProtocolPayload(response)||(["timeout","transport","committed"].includes(info.kind)||info.kind.startsWith("committed_")||
           receipt?.scope==="native_boot"&&info.reportedError))){
          await seal();return uncertainResult(id);
        }
        if(intent){
          if(receipt?.scope==="native_boot")await put(join(dir,id+".receipt.json"),{version:1,id,status:"acknowledged",scope:"native_boot"},dir);
          await unlink(intent);await syncDir(dir);
        }
        if(body.apply===false){
          const state=explicitPreviewState(response,{legacyExactInventory:name==="give_loot" && lootKind(body)==="exact"});
          if(state==="blocked"||info.reportedError){
            refusedPreviews.add(name);latestExecutableBasis.delete(name);
          }else if(state==="executable")latestExecutableBasis.set(name,previewBasis(body));
          else latestExecutableBasis.delete(name);
        }
        return response;
      }catch(error){if(id){await seal().catch(()=>{});return uncertainResult(id);}throw error;}
    }
    if(active)return guardError("Another mutation is in progress; no mutation sent");
    // Never mask durable transaction uncertainty behind a missing preview.
    if(await uncertain()){await seal();return uncertainResult();}
    if((refusedPreviews.has(name)||requireExecutablePreviews&&needsPreview(name,body))&&latestExecutableBasis.get(name)!==previewBasis(body))
      return guardError("Mutation blocked: native preview is not executable or missing; obtain an executable preview for the exact authorized operation");
    if(tool.inputSchema?.properties?.operation_id?.type!=="string")return guardError("Mutation blocked: upstream operation_id contract missing");
    if(alias!==undefined&&(typeof alias!=="string"||!safeId.test(alias)))return guardError("Invalid operation_id");
    const id=operationIdentity(identity,name,body),record=join(dir,id+".json");
    // O_EXCL serializes even separate bridge processes. Crash or ambiguous cleanup stays fenced.
    try{await put(pending,{version:1,id},dir);}catch(e){sticky=true;return uncertainResult(id);}
    active=true;
    let sent=false,retain=false;
    try{
      if(!await verify())return guardError("Session identity changed");
      if(sticky)return uncertainResult(id);
      if(alias!==undefined){
        const aliasFile=join(dir,"alias-"+hash([identity.conversation,identity.request,alias])+".json");
        const old=await read(aliasFile);
        if(old&&old.id!==id)return guardError("operation_id collision; no mutation sent");
        if(!old)await put(aliasFile,{id},dir);
      }
      if(await exists(record))return guardError("Duplicate operation refused; inspect Foundry state; no replay");
      await put(record,{version:1,id,tool:name,phase:"prepared"},dir);
      // A disconnect may seal while verification or journal writes await I/O.
      if(sticky)return uncertainResult(id);
      await put(join(dir,id+".dispatch.json"),{version:1,id,phase:"dispatch_intent"},dir);
      // A different local process may have recorded a cold-read intent or
      // sealed the same principal while this process was verifying. This is
      // an additional conservative observation, not a distributed lock/CAS.
      if(await exists(sealed)||await readPending()){retain=true;return uncertainResult(id);}
      if(sticky)return uncertainResult(id);
      sent=true;forwarded=true;
      // Any forwarded mutation invalidates previews, including other tools.
      latestExecutableBasis.clear();
      const response=await forward(name,{...body,operation_id:id});
      const meta=response?._meta?.["foundry/operation"];
      const info = classifyToolResult({status:"completed",output:response},{toolName:name});
      const completed = !info.reportedError && response?.isError !== true &&
        Array.isArray(response?.content) && response.content.length > 0 &&
        businessReceiptValid(response,id,{successful:true});
      retain = !completed && !confirmedRefusal(response,id,info);
      // Journal the observed upstream result, never another principal's receipt ID
      // or payload. An observation does not prove child delivery or no write.
      const status=!meta?"missing":meta.id!==id?"mismatch":
        retain?(["pending","uncertain"].includes(meta.status)?meta.status:"error"):meta.status;
      await put(join(dir,id+".receipt.json"),{version:1,id,status},dir);
      if(retain)return uncertainResult(id);
      if(sticky)return uncertainResult(id);
      if(deferDelivery)awaitingDelivery=true;
      return response;
    }catch{
      retain=sent;
      if(sent){
        // Exclusive, append-only observation. If a valid receipt was already
        // persisted, do not overwrite it; the pending/sealed fence is authority.
        await put(join(dir,id+".receipt.json"),{version:1,id,status:"transport_or_persistence_error"},dir).catch(()=>{});
      }
      return retain?uncertainResult(id):guardError("Mutation guard failed before forwarding");
    }finally{
      if(!awaitingDelivery)await finalize(retain);
    }
  }
  return {call,uncertain,seal,finishDelivery,hasForwarded:()=>forwarded};
}
