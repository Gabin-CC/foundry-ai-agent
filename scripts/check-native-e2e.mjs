// Destructive staging test only. Never run on production, even over loopback.
// Operator must pin the approved MCP/Foundry/system/content versions, exclude
// other writers and back up the disposable world before running this harness.
// Fixture remains for inspection; no automatic deletion/restore/replay.
import { execSync } from "node:child_process";
import { randomUUID } from "node:crypto";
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
    const r=decodeNativeReply(await c.callTool({name,arguments:args},undefined,{timeout:240000}),{toolName:name,mayMutate:!readOnlyCall(name,args)});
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

// Deterministic stand-ins are for this synthetic fixture only, not a policy
// for player choices. Native engine remains responsible for validation.
function standIn(s) {
  switch (s.type) {
    case "Trait": { const chosen = []; for (const g of s.choices) chosen.push(...g.options.map(o => o.key).filter(k => !chosen.includes(k)).slice(0, g.count)); return { chosen }; }
    case "ItemChoice": { const seen = new Set(); const pool = [...s.pool, ...(s.compendium ?? [])].filter(o => !o.owned && !o.unavailable && !seen.has(o.name) && seen.add(o.name));
      return { selected: pool.slice(0, s.count).map(o => o.uuid), ...(s.spell_abilities?.length > 1 ? { ability: s.spell_abilities[0] } : {}) }; }
    case "ItemGrant": return { selected: s.items.map(x => x.uuid), ...(s.spell_abilities?.length > 1 ? { ability: s.spell_abilities[0] } : {}) };
    case "AbilityScoreImprovement": {
      const assignments = {}; let left = s.points;
      for (const [k, a] of Object.entries(s.abilities).filter(([, a]) => a.can_improve && a.value < a.max)) {
        const n = Math.min(left, s.cap ?? left, a.max - a.value); if (n > 0) { assignments[k] = n; left -= n; } if (!left) break;
      }
      return { type: "asi", assignments };
    }
    case "Size": return { size: s.sizes.includes("med") ? "med" : s.sizes[0] };
    case "HitPoints": return { [s.level]: "avg" };
    case "Subclass": return { uuid: (s.options.find(o => !o.warning) ?? s.options[0]).uuid };
  }
}

async function main(){
  const cfg=nativeE2eConfig(env);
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
  const base={name:"NF E2E "+randomUUID(),class_source:"Compendium.dnd5e.classes24.Item.phbftrFighter000",
    species_source:"Compendium.dnd5e.origins24.Item.phbspHuman000000",background_source:"Compendium.dnd5e.origins24.Item.phbbgSoldier0000",
    level:1,abilities:{str:15,dex:13,con:14,int:10,wis:12,cha:8}};
  const find=()=>gm.read("list_documents",{type:"Actor",name_contains:base.name,fields:["name"],limit:10});
  check("fixture name initially absent",(await find()).total===0);
  check("engine argument refused",(await gm.call("build_actor",{...base,engine:"legacy",apply:false})).error);
  check("legacy option refused",(await gm.call("build_actor",{...base,auto_equip:false,apply:false})).error);
  const choices={};
  let r=await gm.call("build_actor",{...base,apply:false});
  check("native build preview accepted",!r.error && ["decision_required","preview"].includes(r.value?.status));
  for(let i=0;i<30 && r.value?.status==="decision_required";i++){
    const step=r.value.step;
    if(r.error || !step?.key || Object.hasOwn(choices,step.key))throw Error("unresolved or repeated decision");
    const choice=standIn(step);
    if(!choice)throw Error("unknown decision shape");
    choices[step.key]=choice;
    r=await gm.call("build_actor",{...base,choices,apply:false});
  }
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
  const DAGGER="Compendium.dnd5e.equipment24.Item.phbwepDagger0000";
  const inventory=()=>gm.read("get_document",{type:"Actor",id:actorId,path:"items"});
  const before=await inventory();
  if(!Array.isArray(before))throw Error("unverified fixture inventory");
  await gm.write("give_loot",{actor:actorId,compendium_items:[{uuid:DAGGER,quantity:1}],apply:true});
  const after=await inventory();
  const added=Array.isArray(after)?after.filter(x=>!before.some(y=>y._id===x._id)):[];
  check("one exact inventory entry persisted",added.length===1 && added[0].type==="weapon" &&
    (added[0]._stats?.compendiumSource===DAGGER || added[0].flags?.core?.sourceId===DAGGER));
  const item=added[0];
  const edit=await gm.read("edit_actor",{actor:actorId,equipment:{[item._id]:true},apply:false});
  check("edit preview",["preview","no_change"].includes(edit?.status));
  const rest=await player.read("rest",{actor:actorId,type:"court",apply:false});
  check("rest preview",rest?.status==="preview");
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
