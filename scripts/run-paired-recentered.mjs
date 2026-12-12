// Offline, exact pinned MCP test; adapt only its historical #59 SHA assertion.
// No provider, Foundry connection, secret or remote repository mutation.
import { execFileSync } from "node:child_process";
import { readFile,writeFile,unlink } from "node:fs/promises";
import { resolve,join } from "node:path";
const [agentDir,mcpDir,...extra]=process.argv.slice(2);
if(!agentDir||!mcpDir||extra.length)throw Error("Usage: node scripts/run-paired-recentered.mjs AGENT_CHECKOUT MCP_CHECKOUT");
const agent=resolve(agentDir),mcp=resolve(mcpDir);
const head=path=>execFileSync("git",["-C",path,"rev-parse","HEAD"],{encoding:"utf8"}).trim();
const actual=head(agent), expected=process.env.EXPECTED_AGENT_SHA;
if(!/^[a-f0-9]{40}$/.test(expected||"")||actual!==expected)throw Error("Agent SHA mismatch");
if(head(mcp)!=="5b1f62a5380e5a15fac0997d5b56320d59190025")throw Error("MCP baseline SHA mismatch");
const original=join(mcp,"scripts/test-paired-agent-contract.mjs");
const temporary=join(mcp,"scripts/test-paired-agent-contract.agent-f.mjs");
const source=await readFile(original,"utf8");
const anchor='"2064944bfe93b9093838e8bfab29806486f5e8a7"';
if(source.split(anchor).length!==2)throw Error("Historical pin assertion changed; re-review test");
await writeFile(temporary,source.replace(anchor,JSON.stringify(expected)),{flag:"wx",mode:0o600});
try{
 execFileSync(process.execPath,["--test",temporary],{cwd:mcp,stdio:"inherit",env:{...process.env,PAIRED_AGENT_CHECKOUT:agent}});
}finally{await unlink(temporary);}
