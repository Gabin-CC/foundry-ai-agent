// Destructive staging test only. Never run on production, even over loopback.
// Operator must pin the approved MCP/Foundry/system/content versions, exclude
// other writers and back up the disposable world before running this harness.
// Fixture remains for inspection; no automatic deletion/restore/replay.
import { execSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { nextFixtureChoice, startFixtureEquipment, decisionFingerprint, fixtureInput } from "../lib/native-e2e-decisions.mjs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { FOCUSED_GM, FOCUSED_PLAYER, compareToolSurface } from "../lib/mcp-profile-acceptance.mjs";
import { readOnlyCall } from "../lib/mcp-tool-policy.mjs";
import { nativeE2eConfig, verifiedNativeIdentity, decodeNativeReply, readyToCommit } from "../lib/native-e2e-safety.mjs";

const env = process.env;
const retired = ["multiclass_actor","rebuild_actor","advancement_blueprint","migration_blueprint_2024","diagnose_2024_sources"];
const clients = [];
let stage = "configuration", passed = 0;
const check = (name, ok) => {
  stage=name;
  if(!ok) throw Error("assertion failed");
  passed++; console.log("PASS " + name);
};
async function connect(config, audience) {
  const prefix="E2E_"+audience.toUpperCase()+"_";
  const auth=Buffer.from(env[prefix+"USER"]+":"+env[prefix+"PASSWORD"]).toString("base64");
  const c=new Client({name:"native-e2e",version:"1"});
  clients.push(c);
  await c.connect(new StreamableHTTPClientTransport(config.url,{requestInit:{headers:{Authorization:"Basic "+auth,"X-Rules-Audience":audience}}}),{timeout:30000});
  if(c.getServerVersion()?.version!==config.version)throw Error("version mismatch");
  const call=async(name,args={})=>{
    stage=audience+" "+name;
    const operationId="e2e-"+randomUUID();
    const r=decodeNativeReply(await c.callTool({name,arguments:{...args,operation_id:operationId}},undefined,{timeout:240000}),{toolName:name,mayMutate:!readOnlyCall(name,args),operationId,args});
    if(r.uncertain)throw Error("uncertain mutation");
    return r;
  };
  const identity=async()=>{
    const r=await call("world_info");
    if(r.error || !verifiedNativeIdentity(r.value,config,audience))throw Error("world/identity mismatch");
  };
  const read=async(name,args)=>{
    const r=await call(name,args);if(r.error)throw Error("tool refused");return r.value;
  };
  const write=async(name,args)=>{
    await identity();
    return read(name,args); // never automatically retry a write
  };
  const tools=async()=>{
    const names=[];let cursor;
    for(let i=0;i<20;i++){
      const r=await c.listTools(cursor?{cursor}:{});
      names.push(...r.tools.map(t=>t.name));cursor=r.nextCursor;
      if(!cursor)return names;
    }
    throw Error("too many discovery pages");
  };
  return {identity,call,read,write,tools};
}

async function main(){
  const cfg=nativeE2eConfig(env);
  if(env.E2E_STAGING_RELEASE!=="1")throw Error("Missing explicit lead and runtime-agent staging release attestation");
  if(!env.E2E_FIXTURE_FILE)throw Error("Missing private operator E2E_FIXTURE_FILE");
  let fixture;
  try{fixture=fixtureInput(JSON.parse(await readFile(env.E2E_FIXTURE_FILE,"utf8")));}
  catch{throw Error("Invalid private operator fixture");}
  const answers=fixture.answers;
  stage="staging MCP connection";
  const gm=await connect(cfg,"gm"), player=await connect(cfg,"player");
  await gm.identity();await player.identity();
  check("verified staging identities and world",true);
  // #49 can land before #50, so filter the two retired names from its
  // historical acceptance reference; after #50 the filter is a no-op.
  check("GM exact native focused discovery",compareToolSurface(await gm.tools(),FOCUSED_GM.filter(n=>!retired.includes(n))).ok);
  check("player exact native focused discovery",compareToolSurface(await player.tools(),FOCUSED_PLAYER).ok);
  for(const name of retired){
    check("retired GM tool refused: "+name,(await gm.call(name,{})).error);
    check("retired player tool refused: "+name,(await player.call(name,{})).error);
  }
  const base={name:"NF E2E "+randomUUID(),...fixture.sources,level:1,abilities:fixture.abilities};
  const find=()=>gm.read("list_documents",{type:"Actor",name_contains:base.name,fields:["name"],limit:10});
  check("fixture name initially absent",(await find()).total===0);
  check("engine argument refused",(await gm.call("build_actor",{...base,engine:"legacy",apply:false})).error);
  check("legacy option refused",(await gm.call("build_actor",{...base,auto_equip:false,apply:false})).error);
  let choices={},index=0;
  let r=await gm.call("build_actor",{...base,apply:false});
  check("native build preview accepted",!r.error&&["decision_required","preview"].includes(r.value?.status));
  const seen=new Set();
  while(r.value?.status==="decision_required"||r.value?.starting_equipment?.status==="not_requested"&&readyToCommit(r)){
    const state=decisionFingerprint(r.value,choices);
    if(r.error||seen.has(state)||index>=answers.length||index>=120)throw Error("unresolved or non-progressing decision");
    seen.add(state);
    const previous=JSON.stringify(choices);
    choices=r.value.status==="decision_required"?nextFixtureChoice(r.value,choices,answers[index++]):startFixtureEquipment(r.value,choices,answers[index++]);
    if(JSON.stringify(choices)===previous)throw Error("unchanged decisions");
    r=await gm.call("build_actor",{...base,choices,apply:false});
  }
  check("all explicit fixture decisions consumed",index===answers.length);
  check("starting equipment planned",r.value?.starting_equipment?.status==="planned");
  check("native build preview complete",readyToCommit(r));
  check("preview and rejected options did not create actor",(await find()).total===0);
  const made=await gm.write("build_actor",{...base,choices,apply:true});
  const actorId=made?.actor?.id;
  check("native build committed",made?.status==="committed" && typeof actorId==="string" && !!actorId);
  const created=await find();
  check("exactly one fixture persisted",created.total===1 && created.documents?.[0]?._id===actorId);
  const gmSheet=await gm.read("actor_sheet",{actor:actorId});
  check("GM reads native level one",gmSheet?._id===actorId && gmSheet.engine==="native" && (gmSheet.niveau??gmSheet.level)===1);
  check("player unauthorized read explicitly denied",(await player.call("actor_sheet",{actor:actorId})).error);
  await gm.write("update_documents",{type:"Actor",updates:[{_id:actorId,[`ownership.${cfg.player}`]:3}]});
  const ownership=await gm.read("get_document",{type:"Actor",id:actorId,path:"ownership"});
  check("fixture ownership persisted",ownership?.[cfg.player]===3);
  const sheet=await player.read("actor_sheet",{actor:actorId});
  check("player reads owned native sheet",sheet?._id===actorId && sheet.engine==="native");
  const roll=await player.write("check",{actor:actorId,kind:"skill",key:"ath",mode:"prive"});
  check("player native check result",Number.isFinite(roll?.total) && typeof roll?.formula==="string");
  const validation=await gm.read("validate_actor",{actor:actorId});
  check("scoped native audit",validation?.engine==="native" && validation.read_only===true && validation.actor?.id===actorId && validation.status==="passed_native_checks");
  const same=await gm.read("compare_actors",{source:actorId,target:actorId});
  check("native self comparison",same?.identical===true && same.engine==="native");
  const DAGGER=fixture.loot_uuid; // reviewed exact weapon source, not a fallback pack
  const inventory=()=>gm.read("get_document",{type:"Actor",id:actorId,path:"items"});
  const before=await inventory();
  if(!Array.isArray(before))throw Error("unverified fixture inventory");
  const loot={actor:actorId,compendium_items:[{uuid:DAGGER,quantity:1}]};
  const lootPreview=await gm.call("give_loot",{...loot,apply:false});
  if(!lootPreview.error&&lootPreview.value?.status==="preview"&&!readyToCommit(lootPreview)){
    console.log("BLOCKED native inventory: preview is metadata-only; no acquisition attempted.");
    process.exitCode=2;return;
  }
  check("true native loot preview",readyToCommit(lootPreview));
  await gm.write("give_loot",{...loot,apply:true});
  const after=await inventory();
  const added=Array.isArray(after)?after.filter(x=>!before.some(y=>y._id===x._id)):[];
  check("one exact inventory entry persisted",added.length===1 && added[0].type==="weapon" &&
    (added[0]._stats?.compendiumSource===DAGGER || added[0].flags?.core?.sourceId===DAGGER));
  const item=added[0];
  const edit=await gm.read("edit_actor",{actor:actorId,equipment:{[item._id]:true},apply:false});
  check("edit preview",edit?.status==="no_change"||readyToCommit({error:false,value:edit}));
  const rest=await player.read("rest",{actor:actorId,type:"court",apply:false});
  check("rest preview",readyToCommit({error:false,value:rest}));
  const afterPreviews=await inventory();
  check("inventory unchanged by previews",JSON.stringify(afterPreviews)===JSON.stringify(after));
  const many=await Promise.all([gm.read("actor_sheet",{actor:actorId}),player.read("actor_sheet",{actor:actorId})]);
  check("concurrent read results",many.every(x=>x?._id===actorId && x.engine==="native"));
  if(env.E2E_RESTART_CMD){
    stage="operator supplied staging restart";
    execSync(env.E2E_RESTART_CMD,{stdio:"ignore",timeout:120000});
    let ok=false;
    for(let i=0;i<24&&!ok;i++){
      await new Promise(resolve=>setTimeout(resolve,5000));
      try{
        await gm.identity();await player.identity();
        ok=(await player.read("actor_sheet",{actor:actorId}))?._id===actorId;
      }catch{/* read-only reconnection probe; never replay a write */}
    }
    check("read-only reconnection",ok);
  }
  console.log("PASS "+passed+" assertions. Preserve fixture evidence; reset disposable world offline.");
}
try{await main();}
catch(error){
  // Configuration failures have safe fixed messages. No raw MCP/CLI errors,
  // outputs, actor identifiers, usernames, URLs or credentials are logged.
  console.error(stage==="configuration" && passed===0 ? "FAIL staging configuration: "+error.message :
    "FAIL at "+stage+"; stopped without cleanup or replay. Inspect isolated world and reconcile before further writes.");
  process.exitCode=1;
}
finally{await Promise.allSettled(clients.map(c=>c.close()));}
