// Sends ONE real Foundry whisper to an already configured isolated agent.
// No model is selected, no direct provider call, no automatic rerun.
import {open,readFile,stat,realpath} from "node:fs/promises";
import {dirname,resolve} from "node:path";
import {randomBytes} from "node:crypto";
import {loadFoundrySession} from "../lib/foundry-module.mjs";
import {verifyProbeConfig,verifyProbeSession,collectProbe} from "../lib/live-model-probe.mjs";
import {deploymentScope} from "../lib/deployment-scope.mjs";
const env=process.env,sessions=[];
let handle;
try{
  const [manifestPath,outputPath,...extra]=process.argv.slice(2);
  if(!manifestPath||!outputPath||extra.length)throw Error("Expected private manifest and unused capture path");
  const manifest=JSON.parse(await readFile(manifestPath,"utf8"));
  const {def,config,worldId}=verifyProbeConfig(env,manifest);
  if(deploymentScope(env)!==manifest.deploymentScope)throw Error("Deployment scope mismatch");
  if(config.model!==env.OPENCODE_MODEL)throw Error("Configured model mismatch");
  const parent=await realpath(dirname(resolve(outputPath)));
  const st=await stat(parent);
  if(!st.isDirectory()||(st.mode&0o077)||(process.getuid&&st.uid!==process.getuid()))
    throw Error("Capture directory must be private and owned");
  // Exclusive file creation prevents reuse of an earlier capture path. Each
  // record is appended/fsynced, including uncertain or interrupted intent.
  handle=await open(outputPath,"wx",0o600);
  const save=async record=>{await handle.writeFile(JSON.stringify(record)+"\n");await handle.sync();};
  const FoundrySession=await loadFoundrySession(env.FOUNDRY_MCP_MODULE);
  const login=async audience=>{
    const prefix=audience==="gm"?"P3_GM_":"P3_PLAYER_";
    if(!env[prefix+"USER"]||!env[prefix+"PASSWORD"])throw Error("Missing personal staging credentials");
    const s=await FoundrySession.login(env[prefix+"USER"],env[prefix+"PASSWORD"]);
    if(s)sessions.push(s);
    if(!verifyProbeSession(s,worldId,config.identities[audience],audience,manifest.coreVersion||"14.371"))
      throw Error("Staging session identity mismatch");
    return s;
  };
  const gm=await login("gm"),player=await login("player");
  const users=await gm.doc("get","User",{query:{}});
  if(!Array.isArray(users)||!users.some(u=>u._id===config.identities.ai&&[3,4].includes(u.role))||
      !users.some(u=>u._id===config.identities.gm&&u.role===4)||
      !users.some(u=>u._id===config.identities.player&&[1,2].includes(u.role)))
    throw Error("Current staging roles unverified");
  const sender=def.role==="gm"?gm:player, requestId=randomBytes(8).toString("hex");
  await save({phase:"configured",config,caseId:def.id});
  const probe=await collectProbe({manifest,config,def,requestId,save,
    send:data=>sender.doc("create","ChatMessage",{data:[data],keepId:true,modifiedTime:Date.now()}),
    read:()=>gm.doc("get","ChatMessage",{query:{}})});
  const replies=probe.messages.filter(m=>m.flags?.["foundry-ai-agent"]?.requestId===requestId);
  console.log(replies.length===1?"Captured one correlated reply; independent review required.":"No unique correlated reply; preserve failed attempt.");
  process.exitCode=replies.length===1?0:1;
}catch{
  console.error("Live probe stopped or refused; inspect private evidence and real state before any new attempt. No replay.");
  process.exitCode=1;
}finally{
  for(const s of sessions)try{await s.close();}catch{}
  await handle?.close().catch(()=>{});
}
