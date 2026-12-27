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
import { knownTool, ordinaryTool } from "./mcp-tool-policy.mjs";
import { classifyToolResult } from "./transaction-outcome.mjs";
import { performance } from "node:perf_hooks";
import { readReceiptValid } from "./native-receipt.mjs";
// Cover a queued world request (180s), a cold boot (120s), execution
// (120s) and transport overhead. The outer OpenCode deadline still applies.
const UPSTREAM_TIMEOUT_MS = 450_000;
export async function openSessionGateway({url,auth,identity,root,verifySender,callTimeoutMs=UPSTREAM_TIMEOUT_MS,discoveryOnly=false}) {
  if(!auth||!url)throw Error("Missing upstream MCP credentials");
  const upstream=new Client({name:"foundry-bridge-session-gateway",version:"1"});
  let server,guard,closing=false,revoked=false,writeInFlight=false,deliveryTask=null;
  const transports=new Set();
  const started=performance.now();
  const diagnostics={attempts:0,forwarded:0,upstreamMs:0,upstreamTimeouts:0,upstreamErrors:0,identityFailures:0,identityChecks:0,identityMs:0,identityTimeouts:0,listRequests:0,unknownTools:0,excludedProfileTools:0,discoveryMs:0};
  const close=async()=>{
    closing=true;
    if(deliveryTask)await deliveryTask;
    if(writeInFlight&&guard)await guard.seal();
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
      const start=performance.now();diagnostics.identityChecks++;
      try{
        if(!await verifySender()){revoked=true;diagnostics.identityFailures++;return false;}
        const response=await forward("world_info",{});
        if(!readReceiptValid(response,undefined)||response.isError||!matchesMcpIdentity(JSON.parse(response.content.find(c=>c.type==="text").text),
          {sender:identity.principal,audience:identity.role,worldId:identity.world}))revoked=true;
        if(revoked)diagnostics.identityFailures++;
        return !closing&&!revoked;
      }catch(error){revoked=true;diagnostics.identityFailures++;
        if(classifyToolResult({status:"error",error:error?.message}).kind==="timeout")diagnostics.identityTimeouts++;
        return false;
      }finally{diagnostics.identityMs+=Math.round(performance.now()-start);}
    };
    if(!await verify())throw Error("Gateway identity verification failed");
    const catalog=new Map(),seenNames=new Set();let cursor;const cursors=new Set();
    do{
      const page=await upstream.listTools(cursor?{cursor}:{});
      for(const tool of page.tools){
        if(seenNames.has(tool.name))throw Error("Duplicate upstream tool");
        seenNames.add(tool.name);
        if(ordinaryTool(identity.role,tool.name))catalog.set(tool.name,tool);
        else if(knownTool(tool.name))diagnostics.excludedProfileTools++;
        else if(tool.name!=="send_chat")diagnostics.unknownTools++;
      }
      cursor=page.nextCursor;
      if(cursor&&cursors.has(cursor))throw Error("Repeated catalogue cursor");
      if(cursor)cursors.add(cursor);
      if(seenNames.size>500||cursors.size>20)throw Error("Oversized catalogue");
    }while(cursor);
    diagnostics.discoveryMs=Math.round(performance.now()-started);
    guard=await createSessionMutationGuard({root,identity,verify,catalog,correlateReadReceipts:true,requireExecutablePreviews:true,forward:async(name,args)=>{
      diagnostics.forwarded++;
      const start=performance.now();
      try{
        const result=await forward(name,args);
        const info=classifyToolResult({status:"completed",output:result},{mayMutate:!readOnlyCall(name,args),toolName:name});
        if(info.kind==="timeout")diagnostics.upstreamTimeouts++;
        if(info.reportedError)diagnostics.upstreamErrors++;
        return result;
      }catch(error){
        const info=classifyToolResult({status:"error",error:error?.message});
        if(info.kind==="timeout")diagnostics.upstreamTimeouts++;
        diagnostics.upstreamErrors++;
        throw error;
      }finally{diagnostics.upstreamMs+=Math.round(performance.now()-start);}
    }});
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
      let ownsMutation=false,deliveryEligible=false;
      res.once("finish",()=>{
        if(ownsMutation)deliveryTask=guard.finishDelivery(deliveryEligible&&res.statusCode>=200&&res.statusCode<300).catch(()=>guard.seal().catch(()=>{})).finally(()=>{writeInFlight=false;deliveryTask=null;});
      });
      res.once("close",()=>{
        if(ownsMutation&&!res.writableFinished)deliveryTask=guard.finishDelivery(false).catch(()=>{}).finally(()=>{writeInFlight=false;deliveryTask=null;});
        transports.delete(mcp);void mcp.close().catch(()=>{});
      });
      try{
        mcp.setRequestHandler(ListToolsRequestSchema,async()=>{
          diagnostics.listRequests++;
          if(!await verify()){
            if(guard.hasForwarded())await guard.seal();
            throw Error("Session identity changed");
          }
          return {tools:[...catalog.values()]};
        });
        mcp.setRequestHandler(CallToolRequestSchema,async({params})=>{
          diagnostics.attempts++;
          if(closing||res.destroyed)return guardError("Session gateway closed");
          if(discoveryOnly)return guardError("Discovery only: tool execution prohibited");
          if(!catalog.has(params.name))return guardError("Tool not allowed by session catalogue");
          const write=!readOnlyCall(params.name,params.arguments??{});
          if(write){
            if(deliveryTask)await deliveryTask;
            if(closing||res.destroyed)return guardError("Session gateway closed");
            if(writeInFlight)return guardError("Another mutation is in progress; no mutation sent");
            writeInFlight=true;ownsMutation=true;
          }
          const result=await guard.call(params.name,params.arguments??{},{deferDelivery:write});
          // Write uncertainty returned by the guard is a fixed, payload-free
          // refusal. Do not queue another world_info behind a stalled worker.
          if(write&&result?.isError===true&&result?._meta?.["foundry/operation"]?.status==="uncertain")
            return result;
          if(!await verify()){
            if(guard.hasForwarded()){
              await guard.seal();return guardError("Mutation outcome requires reconciliation; write receipt retained: session identity changed.",true);
            }
            return guardError("Session identity changed");
          }
          deliveryEligible=true;
          return result;
        });
        await mcp.connect(transport);
        await transport.handleRequest(req,res);
      }catch{if(!res.headersSent)res.writeHead(500).end();else res.end();}
    });
    await new Promise((ok,fail)=>{server.once("error",fail);server.listen(0,"127.0.0.1",ok);});
    return {url:"http://127.0.0.1:"+server.address().port+"/mcp",token,
      uncertain:guard.uncertain,seal:guard.seal,hasForwarded:guard.hasForwarded,diagnostics:()=>({...diagnostics}),
      catalogue:()=>[...catalog.values()].map(t=>({name:t.name,supportsOperationId:t.inputSchema?.properties?.operation_id?.type==="string"})),close};
  }catch(error){await close();throw error;}
}
