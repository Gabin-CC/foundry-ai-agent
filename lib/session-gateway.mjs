// One authenticated, loopback-only MCP gateway per bridge execution.
// The untrusted OpenCode child receives only a short-lived gateway credential.
// No player sandbox mounts, environment allowlist or permissions are widened.
import { createServer } from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { ListToolsRequestSchema, CallToolRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { matchesMcpIdentity } from "./player-identity.mjs";
import { createSessionMutationGuard, guardError, readOnlyCall } from "./session-mutation-guard.mjs";
export async function openSessionGateway({url,auth,identity,root,verifySender,callTimeoutMs=180000}) {
  if(!auth||!url)throw Error("Missing upstream MCP credentials");
  const upstream=new Client({name:"foundry-bridge-session-gateway",version:"1"});
  let server,guard,closing=false,revoked=false,writeInFlight=false,deliveryTask=null;
  const transports=new Set();
  const close=async()=>{
    closing=true;
    if(server){server.close();server.closeAllConnections();}
    await Promise.allSettled([...transports].map(x=>x.close()));
    if(deliveryTask)await deliveryTask;
    await upstream.close().catch(()=>{});
  };
  try{
    await upstream.connect(new StreamableHTTPClientTransport(new URL(url),{requestInit:{headers:{
      Authorization:"Basic "+auth,"X-Rules-Audience":identity.role,"X-Foundry-Bridge-Replies":"1"
    }}}),{timeout:15000});
    const forward=(name,args)=>{
      if(closing||revoked)throw Error("Session gateway unavailable");
      return upstream.callTool({name,arguments:args},undefined,{timeout:callTimeoutMs});
    };
    const verify=async()=>{
      if(closing||revoked)return false;
      try{
        if(!await verifySender()){revoked=true;return false;}
        const response=await forward("world_info",{});
        if(response.isError||!matchesMcpIdentity(JSON.parse(response.content.find(c=>c.type==="text").text),
          {sender:identity.principal,audience:identity.role,worldId:identity.world}))revoked=true;
        return !closing&&!revoked;
      }catch{revoked=true;return false;}
    };
    if(!await verify())throw Error("Gateway identity verification failed");
    const catalog=new Map();let cursor;const cursors=new Set();
    do{
      const page=await upstream.listTools(cursor?{cursor}:{});
      for(const tool of page.tools){
        if(catalog.has(tool.name))throw Error("Duplicate upstream tool");
        if(tool.name!=="send_chat")catalog.set(tool.name,tool);
      }
      cursor=page.nextCursor;
      if(cursor&&cursors.has(cursor))throw Error("Repeated catalogue cursor");
      if(cursor)cursors.add(cursor);
      if(catalog.size>500||cursors.size>20)throw Error("Oversized catalogue");
    }while(cursor);
    guard=await createSessionMutationGuard({root,identity,verify,forward,catalog});
    const token=Buffer.from("session:"+randomBytes(32).toString("hex")).toString("base64");
    const expected=Buffer.from("Basic "+token);
    server=createServer(async(req,res)=>{
      const actual=Buffer.from(req.headers.authorization||"");
      if(closing||actual.length!==expected.length||!timingSafeEqual(actual,expected)||req.url!=="/mcp"){
        res.writeHead(401).end();return;
      }
      if(req.method!=="POST"){res.writeHead(405).end();return;}
      if(req.headers.origin&&req.headers.origin!=="http://127.0.0.1:"+server.address().port){
        res.writeHead(403).end();return;
      }
      const mcp=new Server({name:"foundry-session-gateway",version:"1"},
        {capabilities:{tools:{}},instructions:upstream.getInstructions()});
      const transport=new StreamableHTTPServerTransport({sessionIdGenerator:undefined,enableJsonResponse:true});
      transports.add(mcp);
      let ownsMutation=false;
      res.once("finish",()=>{
        if(ownsMutation)deliveryTask=guard.finishDelivery(true).catch(()=>guard.seal().catch(()=>{})).finally(()=>{writeInFlight=false;deliveryTask=null;});
      });
      res.once("close",()=>{
        if(ownsMutation&&!res.writableFinished)deliveryTask=guard.finishDelivery(false).catch(()=>{}).finally(()=>{writeInFlight=false;deliveryTask=null;});
        transports.delete(mcp);void mcp.close().catch(()=>{});
      });
      try{
        mcp.setRequestHandler(ListToolsRequestSchema,async()=>{
          if(!await verify())throw Error("Session identity changed");
          return {tools:[...catalog.values()]};
        });
        mcp.setRequestHandler(CallToolRequestSchema,async({params})=>{
          if(closing)return guardError("Session gateway closed");
          const write=!readOnlyCall(params.name,params.arguments??{});
          if(write){
            if(deliveryTask)await deliveryTask;
            if(writeInFlight)return guardError("Another mutation is in progress; no mutation sent");
            writeInFlight=true;ownsMutation=true;
          }
          const result=await guard.call(params.name,params.arguments??{},{deferDelivery:write});
          if(!await verify()){
            if(write&&guard.hasForwarded()){
              await guard.seal();return guardError("Mutation outcome requires reconciliation; write receipt retained: session identity changed.",true);
            }
            return guardError("Session identity changed");
          }
          return result;
        });
        await mcp.connect(transport);
        await transport.handleRequest(req,res);
      }catch{if(!res.headersSent)res.writeHead(500).end();else res.end();}
    });
    await new Promise((ok,fail)=>{server.once("error",fail);server.listen(0,"127.0.0.1",ok);});
    return {url:"http://127.0.0.1:"+server.address().port+"/mcp",token,
      uncertain:guard.uncertain,seal:guard.seal,hasForwarded:guard.hasForwarded,close};
  }catch(error){await close();throw error;}
}
