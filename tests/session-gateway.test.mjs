import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { ListToolsRequestSchema, CallToolRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { openSessionGateway } from "../lib/session-gateway.mjs";
const auth=Buffer.from("synthetic:secret").toString("base64");
const identity={world:"fixture-world",sender:"fixture-player",principal:"fixture-player",role:"player",conversation:"fixture-conversation",request:"fixture-request"};
const tools=["world_info","progress_actor","actor_sheet","send_chat","future_tool","create_documents","gm_combat","get_compendium_entry","advance"].map(name=>({name,inputSchema:{type:"object",properties:{operation_id:{type:"string"},apply:{type:"boolean"},actor:{type:"string"},level:{type:"number"}}}}));
async function fakeUpstream(t){
 const calls=[];let lose=false,metadataOnly=false;
 const http=createServer(async(req,res)=>{
  if(req.headers.authorization!=="Basic "+auth||req.headers["x-rules-audience"]!=="player"||req.headers["x-foundry-bridge-replies"]!=="1"){res.writeHead(401).end();return;}
  if(req.method!=="POST"){res.writeHead(405).end();return;}
  const server=new Server({name:"synthetic-foundry",version:"1"},{capabilities:{tools:{}}});
  server.setRequestHandler(ListToolsRequestSchema,async()=>({tools}));
  server.setRequestHandler(CallToolRequestSchema,async({params})=>{
   calls.push(params);
   if(params.name==="world_info")return {content:[{type:"text",text:JSON.stringify({world:{id:identity.world},connected_as:{id:identity.principal,role:"player"}})}]};
   if(params.name==="actor_sheet")return {content:[{type:"text",text:"{}"}]};
   if(lose){res.destroy();throw Error("synthetic lost reply");}
   if(params.name==="progress_actor"&&params.arguments.apply===false)return {content:[{type:"text",text:JSON.stringify({status:"preview",...(metadataOnly?{pret:false,source_certified:false}:{})})}]};
   return {content:[{type:"text",text:"{}"}],_meta:{"foundry/operation":{id:params.arguments.operation_id,status:"acknowledged"}}};
  });
  const transport=new StreamableHTTPServerTransport({sessionIdGenerator:undefined,enableJsonResponse:true});
  res.once("close",()=>void server.close().catch(()=>{}));
  try{await server.connect(transport);await transport.handleRequest(req,res);}catch{if(!res.headersSent&&!res.destroyed)res.writeHead(500).end();}
 });
 await new Promise(ok=>http.listen(0,"127.0.0.1",ok));
 t.after(()=>{http.close();http.closeAllConnections();});
 return {calls,url:"http://127.0.0.1:"+http.address().port+"/mcp",lose:()=>{lose=true;},metadata:value=>{metadataOnly=value;}};
}
test("actual MCP HTTP exchange uses identity-bound gateway, rejects duplicate and closes on role change",async t=>{
 const upstream=await fakeUpstream(t);
 const root=await mkdtemp(join(tmpdir(),"gateway-"));t.after(()=>rm(root,{recursive:true,force:true}));
 let current=true;
 const gateway=await openSessionGateway({url:upstream.url,auth,identity,root,verifySender:async()=>current});t.after(()=>gateway.close());
 assert.notEqual(gateway.token,auth);
 const unauth=await fetch(gateway.url,{method:"POST"});assert.equal(unauth.status,401);
 const client=new Client({name:"synthetic-opencode",version:"1"});
 await client.connect(new StreamableHTTPClientTransport(new URL(gateway.url),{requestInit:{headers:{Authorization:"Basic "+gateway.token}}}));t.after(()=>client.close());
 const list=await client.listTools();assert.deepEqual(list.tools.map(t=>t.name).sort(),["actor_sheet","progress_actor","world_info"]);
 assert.equal(gateway.diagnostics().excludedProfileTools,4);
 for(const name of ["create_documents","gm_combat","get_compendium_entry","advance"]){
  assert.equal((await client.callTool({name,arguments:{}})).isError,true);
  assert.equal(upstream.calls.some(call=>call.name===name),false);
 }
 assert.equal((await client.callTool({name:"future_tool",arguments:{}})).isError,true);
 assert.equal(upstream.calls.some(call=>call.name==="future_tool"),false);
 const args={actor:"fixture",apply:true,level:2};
 const mutations=()=>upstream.calls.filter(call=>call.name==="progress_actor"&&call.arguments.apply===true);
 assert.equal((await client.callTool({name:"progress_actor",arguments:args})).isError,true);
 assert.equal(mutations().length,0);
 upstream.metadata(true);
 await client.callTool({name:"progress_actor",arguments:{...args,apply:false}});
 assert.equal((await client.callTool({name:"progress_actor",arguments:args})).isError,true);
 upstream.metadata(false);
 await client.callTool({name:"progress_actor",arguments:{...args,actor:"other",apply:false}});
 assert.equal((await client.callTool({name:"progress_actor",arguments:args})).isError,true);
 await client.callTool({name:"progress_actor",arguments:{...args,apply:false}});
 assert.equal((await client.callTool({name:"progress_actor",arguments:args})).isError,undefined);
 assert.equal(mutations().length,1);assert.match(mutations()[0].arguments.operation_id,/^agent-[a-f0-9]{64}$/);
 assert.equal((await client.callTool({name:"progress_actor",arguments:{...args,operation_id:"changed-model-id"}})).isError,true);
 current=false;
 assert.equal((await client.callTool({name:"progress_actor",arguments:{...args,level:3}})).isError,true);
 assert.equal(mutations().length,1);
});

test("lost upstream HTTP reply seals the session and no second mutation reaches upstream", {timeout:15000},async t=>{
 const upstream=await fakeUpstream(t);
 const root=await mkdtemp(join(tmpdir(),"gateway-loss-"));t.after(()=>rm(root,{recursive:true,force:true}));
 const gateway=await openSessionGateway({url:upstream.url,auth,identity,root,verifySender:async()=>true,callTimeoutMs:2000});t.after(()=>gateway.close());
 const client=new Client({name:"synthetic-opencode-loss",version:"1"});
 await client.connect(new StreamableHTTPClientTransport(new URL(gateway.url),{requestInit:{headers:{Authorization:"Basic "+gateway.token}}}));t.after(()=>client.close());
 await client.callTool({name:"progress_actor",arguments:{actor:"fixture",apply:false,level:2}});
 upstream.lose();
 const first=await client.callTool({name:"progress_actor",arguments:{actor:"fixture",apply:true,level:2}});
 assert.equal(first._meta["foundry/operation"].status,"uncertain");
 assert.equal(await gateway.uncertain(),true);
 const second=await client.callTool({name:"progress_actor",arguments:{actor:"fixture",apply:true,level:3}});
 assert.equal(second.isError,true);
 assert.equal(upstream.calls.filter(call=>call.name==="progress_actor"&&call.arguments.apply===true).length,1);
});

test("discovery mode refuses all tool executions even if advertised",async t=>{
 const upstream=await fakeUpstream(t);
 const root=await mkdtemp(join(tmpdir(),"gateway-discovery-"));t.after(()=>rm(root,{recursive:true,force:true}));
 const gateway=await openSessionGateway({url:upstream.url,auth,identity,root,verifySender:async()=>true,discoveryOnly:true});t.after(()=>gateway.close());
 const client=new Client({name:"discovery",version:"1"});
 await client.connect(new StreamableHTTPClientTransport(new URL(gateway.url),{requestInit:{headers:{Authorization:"Basic "+gateway.token}}}));t.after(()=>client.close());
 await client.listTools();
 for(const name of ["actor_sheet","progress_actor","world_info"]){
  const result=await client.callTool({name,arguments:{}});assert.equal(result.isError,true);
 }
 assert.equal(gateway.diagnostics().attempts,3);
 assert.equal(gateway.diagnostics().forwarded,0);
 assert.equal(gateway.diagnostics().listRequests,1);
 assert.equal(upstream.calls.every(call=>call.name==="world_info"),true);
});
