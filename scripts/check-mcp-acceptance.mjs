// Read-only acceptance check against the actual remote MCP using real role
// identities. Load secrets locally as the service account; never print them.
import { readFile } from "node:fs/promises";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { playerCredentials } from "../lib/player-identity.mjs";
const env = process.env;
class AcceptanceError extends Error {}
let stage = "configuration";
const need = (condition,message) => { if (!condition) throw new AcceptanceError(message); };
const required = key => { need(typeof env[key]==="string" && env[key].trim(), "Missing "+key); return env[key]; };
const role = value => String(value?.role || "").toLowerCase();
const gmRole = r => ["mj","mj assistant","gm","assistant gm","gamemaster"].includes(r);
const playerRole = r => ["joueur","joueur de confiance","player","trusted player"].includes(r);
async function withClient(auth,audience,fn) {
  const client = new Client({name:"foundry-acceptance",version:"1"});
  const transport = new StreamableHTTPClientTransport(new URL(required("FOUNDRY_MCP_URL")),{
    requestInit:{headers:{Authorization:"Basic "+auth,"X-Rules-Audience":audience}}
  });
  const call = async (name,args={}) => {
    const result = await client.callTool({name,arguments:args},undefined,{timeout:30000});
    if (result.isError) return {denied:true};
    const value = result.content?.find(x=>x.type==="text")?.text;
    need(typeof value==="string","Invalid response for "+name);
    try { return {value:JSON.parse(value)}; } catch { return {value}; }
  };
  const rows = async name => {
    const all=[];let result=await call(name);
    for(let i=0;i<60;i++){
      need(!result.denied,"List refused: "+name);
      const v=result.value;
      if(Array.isArray(v)) return [...all,...v];
      need(Array.isArray(v?.contenu),"Unexpected paged list: "+name);
      all.push(...v.contenu);
      if(!v.curseur_suivant)return all;
      result=await call("next_page",{cursor:v.curseur_suivant});
    }
    throw new Error("Too many pages: "+name);
  };
  try { await client.connect(transport,{timeout:30000}); await fn({client,call,rows}); }
  finally {await client.close().catch(()=>{});}
}
async function main(){
  const cfg=JSON.parse(await readFile(new URL("../docs/compatibility.json",import.meta.url),"utf8"));
  const world=required("RECEIPT_WORLD_ID"), player=required("RECEIPT_PLAYER_ID");
  const forbidden=required("RECEIPT_GM_SOURCE"), shared=required("FOUNDRY_MCP_AUTH_B64");
  const book=env.RECEIPT_2024_SOURCE || "book-xphb.json";
  const expectedVersion=env.RECEIPT_MCP_VERSION||cfg.remote_mcp_version;
  const focused=env.RECEIPT_TOOL_PROFILE==="focused";
  need(env.RECEIPT_TOOL_PROFILE===undefined||focused||env.RECEIPT_TOOL_PROFILE==="legacy","Unsupported acceptance profile");
  stage = "personal player credential configuration";
  const personal=await playerCredentials(required("FOUNDRY_PLAYER_AUTH_FILE"),player);
  need(personal && personal!==shared,"Missing distinct personal credentials");
  const counts={}, ids={};
  let revision;
  for (const [label,auth,audience] of [["gm",shared,"gm"],["player",personal,"player"]]){
    stage = label + " MCP checks";
    await withClient(auth,audience,async ({client,call,rows})=>{
      need(client.getServerVersion()?.version===expectedVersion,"Remote MCP version mismatch");
      const info=(await call("world_info")).value;
      need(info?.world?.id===world,"Unexpected world");
      const identity=info.connecte_en_tant_que||info.connected_as;
      need(label==="gm"?gmRole(role(identity)):playerRole(role(identity))&&identity.id===player,"Unexpected authenticated identity");
      const advertised=(await client.listTools()).tools.map(x=>x.name);
      if(focused){
        for(const name of ["progress_actor","edit_actor","validate_actor","get_document","search_compendium"])
          need(advertised.includes(name),"Focused tool missing: "+name);
        for(const name of ["advance","multiclass_actor","audit_translation","diagnose_2024_sources","gm_permissions","gm_patch_items","gm_sync_items","gm_check_ids"])
          need(!advertised.includes(name),"Maintenance tool advertised: "+name);
        if(label==="player"){
          for(const name of ["create_documents","update_documents","delete_documents","add_from_compendium","give_loot","upload_file"])
            need(!advertised.includes(name),"GM tool advertised to player: "+name);
        }else need(advertised.includes("give_loot"),"GM acquisition tool missing");
      }
      const sources=await rows("rules_list_sources");
      need(sources.length>0&&sources.every(x=>/^[a-f0-9]{64}$/.test(x.revision||"")&&x.revision===sources[0].revision),"Missing or mixed rules revision");
      if(revision)need(revision===sources[0].revision,"Corpus changed during acceptance");else revision=sources[0].revision;
      ids[label]=new Set(sources.map(x=>x.id));counts[label]=sources.length;
      const expected=env[label==="gm"?"RECEIPT_GM_COUNT":"RECEIPT_PLAYER_COUNT"];
      if(expected!==undefined)need(counts[label]===Number(expected),"Unexpected source count");
      need(sources.some(x=>x.id===book&&x.edition==="2024"),"2024 source missing");
      const phb=(await call("rules_search",{query:"short rest hit point dice",source:book,limit:1})).value;
      need(phb?.results?.some(x=>x.edition==="2024"&&x.source_id===book),"2024 search failed");
      if(label==="gm"){
        need(ids.gm.has(forbidden),"Selected private source not visible to GM");
        const actorIds=(env.RECEIPT_ACTOR_IDS||"").split(",").filter(Boolean);
        for(const actor of actorIds){
          need(/^[A-Za-z0-9]{16}$/.test(actor),"Actor IDs must be exact");
          const a=(await call("validate_actor",{actor})).value;
          need(a?.actor?.id===actor&&a.read_only===true&&a.status==="passed_scoped_checks"&&
            a.summary?.errors===0&&a.summary?.warnings===0&&a.summary?.unverified===0,"Actor scoped validation failed");
        }
        console.log("GM: world, source list, 2024 search and "+actorIds.length+" scoped actor audits passed");
      }else{
        need(!ids.player.has(forbidden)&&!sources.some(x=>x.id.startsWith("adventure-")),"Private source leaked");
        const denial=await call("rules_search",{query:"campaign",source:forbidden,limit:1});
        need(denial.denied===true,"Private source was not explicitly denied");
        const tools=await client.listTools();
        need(!tools.tools.some(x=>x.name.startsWith("gm_")),"GM tools visible to player");
        console.log("Player: personal identity, 2024 search, private source denial passed");
      }
    });
  }
  need([...ids.player].every(id=>ids.gm.has(id)),"Player sources not subset of GM");
  stage = "shared GM rules-only checks";
  await withClient(shared,"player",async({client,call})=>{
    const names=(await client.listTools()).tools.map(x=>x.name);
    need(names.includes("rules_search")&&names.every(x=>["rules_search","rules_list_sources","rules_read_page","next_page"].includes(x)),"Shared GM player scope not rules-only");
    need((await call("world_info")).denied===true,"Shared GM player world call was not denied");
  });
  console.log("PASS: MCP "+expectedVersion+", "+counts.gm+" GM / "+counts.player+" player sources; shared GM scope rules-only.");
  console.log("Read-only MCP acceptance only. Real OpenCode whispers, namespace preflight, backup recovery and branch protections remain separate.");
}
try{await main();}catch(error){console.error("FAIL: MCP acceptance at "+stage+(error instanceof AcceptanceError ? ": "+error.message : " (local configuration or transport failure)")+". No credentials or private content logged.");process.exitCode=1;}
