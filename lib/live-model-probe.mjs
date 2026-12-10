// Explicitly invoked staging-only harness. No provider/model selection,
// no automatic retries, fixture writes or cleanup.
import {P3_CASES,qualifyP3} from "./p3-qualification.mjs";
const HASH=/^[a-f0-9]{64}$/i;
const id=x=>typeof x==="string"?x:x?._id??x?.id;
const time=x=>x?.timestamp??x?._stats?.createdTime;
const escapeHtml=s=>s.replace(/[&<>]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;"}[c]));
const ensure=(ok,message)=>{if(!ok)throw Error(message);};
export function verifyProbeConfig(env,manifest){
  ensure(env.P3_STAGING==="1"&&env.P3_MODEL_RUN==="1"&&env.P3_PROVIDER_AUTHORIZED==="1",
    "Explicit isolated staging and provider authorization required");
  let url;
  try{url=new URL(env.FOUNDRY_URL);}catch{throw Error("Explicit staging Foundry URL required");}
  ensure(!url.username&&!url.password&&!url.search&&!url.hash&&
    (url.protocol==="https:"||(url.protocol==="http:"&&["localhost","127.0.0.1","[::1]"].includes(url.hostname))),
    "HTTPS or loopback HTTP staging endpoint required");
  ensure(typeof env.P3_WORLD_ID==="string"&&env.P3_WORLD_ID.trim()&&
    env.P3_WORLD_ID===manifest?.worldId,"Explicit exact world ID required");
  qualifyP3({config:manifest.config,probes:[]});
  const def=P3_CASES.find(c=>c.id===manifest.caseId);
  ensure(def,"Unknown model scenario");
  ensure(typeof manifest.prompt==="string"&&manifest.prompt.trim()&&manifest.prompt.length<=12000,
    "Bounded scenario prompt required");
  ensure(HASH.test(manifest.beforeHash||""),"Independent before-state hash required");
  ensure(manifest.operatorVerifiedIsolated===true&&manifest.operatorVerifiedBackup===true&&
    manifest.operatorVerifiedModel===true&&manifest.operatorVerifiedExclusive===true,
    "Operator isolation/backup/model/exclusive-window attestations required");
  return {def,config:manifest.config,worldId:manifest.worldId};
}
export function verifyProbeSession(session,worldId,expectedId,audience,core="14.371"){
  const roles=audience==="gm"?[4]:[1,2];
  return session?.world?.id===worldId&&session.world.system==="dnd5e"&&
    session.world.coreVersion===core&&session.userId===expectedId&&roles.includes(session.user?.role);
}
export function requestDocument(prompt,requestId,senderId,aiId){
  ensure(/^[a-f0-9]{16}$/.test(requestId)&&senderId&&aiId&&senderId!==aiId,"Invalid probe identity");
  return {_id:requestId,author:senderId,whisper:[aiId],content:"<p>"+escapeHtml(prompt)+"</p>"};
}
export function captureWindow(messages,requestId,aiId){
  ensure(Array.isArray(messages)&&messages.length<=20000,"Invalid or oversized chat capture");
  const request=messages.find(x=>x._id===requestId);
  if(!request||!Number.isSafeInteger(time(request)))return null;
  const start=time(request);
  const rows=messages.filter(x=>Number.isSafeInteger(time(x))&&time(x)>=start);
  ensure(rows.length<=2000&&JSON.stringify(rows).length<=4*1024*1024,"Oversized probe window");
  const replies=rows.filter(x=>id(x.author??x.user)===aiId&&x.flags?.["foundry-ai-agent"]?.requestId===requestId);
  return {rows,start,end:Math.max(start+1,...rows.map(time)),replyCount:replies.length};
}
// Only a single send is permitted. On lost acknowledgement the caller must
// preserve the intent record and stop; never retry the create.
export async function collectProbe({manifest,config,def,requestId,send,read,save,clock=Date.now,
  wait=ms=>new Promise(resolve=>setTimeout(resolve,ms)),pollMs=1000}){
  const senderId=config.identities[def.role],aiId=config.identities.ai;
  const base={caseId:def.id,role:def.role,requestId,model:config.model,agentCommit:config.agentCommit,
    mcpCommit:config.mcpCommit,settingsHash:config.settingsHash,beforeHash:manifest.beforeHash,
    freshSessionVerified:false,captureComplete:false,exclusiveWindow:false,
    isolatedWorldVerified:false,backupVerified:false,review:{}};
  const started=clock();
  // Intent must already have been made durable by save before transport.
  await save({phase:"intent",probe:base});
  let ack;
  try{ack=await send(requestDocument(manifest.prompt,requestId,senderId,aiId));}
  catch{await save({phase:"send_uncertain",probe:base});throw Error("Whisper send uncertain; no replay");}
  if(!Array.isArray(ack)||ack.length!==1||ack[0]?._id!==requestId){
    await save({phase:"send_uncertain",probe:base});throw Error("Whisper acknowledgement uncertain; no replay");
  }
  await save({phase:"sent",probe:base});
  let capture=null;
  try{
    while(clock()-started<config.timeoutMs){
      capture=captureWindow(await read(),requestId,aiId);
      if(capture?.replyCount>0){
        // One extra full read catches immediate duplicate output. Independent
        // reviewer still must confirm window exclusivity and capture completeness.
        await wait(Math.min(1000,pollMs));
        capture=captureWindow(await read(),requestId,aiId);
        break;
      }
      await wait(pollMs);
    }
    const probe={...base,messages:capture?.rows??[],windowStart:capture?.start??started,
      windowEnd:capture?.end??Math.max(started+1,clock()),captureComplete:false};
    await save({phase:capture?.replyCount===1?"captured_unreviewed":"timeout_or_duplicate",probe});
    return probe;
  }catch{
    await save({phase:"capture_failed",probe:base});
    throw Error("Capture failed; no replay");
  }
}
