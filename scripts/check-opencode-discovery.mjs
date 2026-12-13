// Operator-only, staging, read-only identity/discovery; never runs a model.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp,mkdir,copyFile,rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { openSessionGateway } from "../lib/session-gateway.mjs";
import { playerCredentials } from "../lib/player-identity.mjs";
import { playerBinary,playerSandbox } from "../lib/player-sandbox.mjs";
import { shellQuote,parseOpencodeVersion } from "../lib/opencode-cli.mjs";
import { inspectDiscovery } from "../lib/opencode-discovery.mjs";
const exec=promisify(execFile), env=process.env;
let root,stage="configuration";
try{
  if(process.getuid?.()===0||env.DISCOVERY_STAGING!=="1")throw Error("staging only");
  const world=env.DISCOVERY_WORLD_ID,gm=env.DISCOVERY_ASSISTANT_ID,player=env.DISCOVERY_PLAYER_ID;
  if(!world||!gm||!player||gm===player)throw Error("distinct identities required");
  const url=new URL(env.FOUNDRY_MCP_URL);
  if(url.protocol!=="http:"||!["127.0.0.1","[::1]"].includes(url.hostname)||url.username||url.password)
    throw Error("explicit loopback staging MCP required");
  const personal=await playerCredentials(env.FOUNDRY_PLAYER_AUTH_FILE,player);
  if(!personal||!env.FOUNDRY_MCP_AUTH_B64||personal===env.FOUNDRY_MCP_AUTH_B64)throw Error("individual credentials required");
  root=await mkdtemp(join(tmpdir(),"agent-discovery-"));
  const project=join(root,"project");await mkdir(project,{mode:0o700});
  for(const name of ["opencode.json","AGENTS.md"])await copyFile(new URL("../"+name,import.meta.url),join(project,name));
  const results=[];
  for(const role of ["gm","player"]){
    stage=role+":gateway";
    const principal=role==="gm"?gm:player, auth=role==="gm"?env.FOUNDRY_MCP_AUTH_B64:personal;
    // Discovery-only gateway never executes client tools. World identity and
    // role are verified by its own authenticated MCP world_info preflight.
    const gateway=await openSessionGateway({url:url.href,auth,identity:{world,sender:principal,principal,role,
      conversation:"discovery",request:randomUUID()},root:join(root,"guard"),verifySender:async()=>true,discoveryOnly:true,callTimeoutMs:15000});
    try{
      const home=join(root,role);await mkdir(home,{mode:0o700});
      // No inherited provider keys, proxy, OpenCode config overrides, or real HOME.
      const clean={PATH:"/usr/local/bin:/usr/bin:/bin",HOME:home,TERM:"dumb",LANG:"C.UTF-8",
        OPENCODE_MODEL:env.OPENCODE_MODEL||"openrouter/qualification-no-model",
        FOUNDRY_MCP_URL:gateway.url,FOUNDRY_MCP_AUTH_B64:gateway.token,RULES_ACCESS_ROLE:role,
        XDG_CONFIG_HOME:join(home,".config"),XDG_DATA_HOME:join(home,".local/share"),
        XDG_CACHE_HOME:join(home,".cache"),XDG_STATE_HOME:join(home,".local/state")};
      const binary=role==="player"?playerBinary(env):env.OPENCODE_BIN||"/usr/local/bin/opencode";
      const launch=async args=>{
        const command=[binary,...args].map(shellQuote).join(" ");
        const execution=role==="player"?await playerSandbox({env:{...clean,FOUNDRY_PLAYER_STATE_DIR:join(root,"players")},
          auth:gateway.token,sender:player,revision:"discovery",worldId:world,project,command}):
          {binary:"/usr/bin/script",args:["-q","-e","-c",command,"/dev/null"],env:clean};
        return exec(execution.binary,execution.args,{cwd:project,env:execution.env,timeout:60000,maxBuffer:256*1024});
      };
      stage=role+":version";
      const v=await launch(["--version"]),version=parseOpencodeVersion(v.stdout).version;
      if(version!=="2.4.2")throw Error("version mismatch");
      stage=role+":mcp-list";
      const listing=await launch(["--standalone","mcp","list"]);
      const result=inspectDiscovery({role,version,status:listing.stdout,catalogue:gateway.catalogue(),diagnostics:gateway.diagnostics()});
      results.push(result);
    }finally{await gateway.close();}
  }
  console.log(JSON.stringify({pass:results.every(r=>r.pass),results,mode:"read-only discovery; no model executed"},null,2));
  process.exitCode=results.every(r=>r.pass)?0:1;
}catch{
  console.error("Discovery blocked at "+stage+"; no model executed. Check staging configuration and exact binary.");
  process.exitCode=1;
}finally{if(root)await rm(root,{recursive:true,force:true});}
