// Unmodified MCP paired contract at explicitly pinned SHAs.
import { execFileSync } from "node:child_process";
import { resolve,join } from "node:path";
const [agentDir,mcpDir,...extra]=process.argv.slice(2);
if(!agentDir||!mcpDir||extra.length)throw Error("Usage: node scripts/run-paired-recentered.mjs AGENT_CHECKOUT MCP_CHECKOUT");
const agent=resolve(agentDir),mcp=resolve(mcpDir);
const head=path=>execFileSync("git",["-C",path,"rev-parse","HEAD"],{encoding:"utf8"}).trim();
const a=process.env.EXPECTED_AGENT_SHA,m=process.env.EXPECTED_MCP_SHA;
const approved=new Set(["a35464e6dbff5a19f43306578fcc8ee536c04069","2bc01bdfa696a3ec7cc9f7216c304735ffd25518","a1a7d82789e40f3e6d993490f04f2062fd064b20","ae777ce511357554e0df806b29132bbd50224294","70fab21a8a35ae248946bb61647597a2fe914fc2","b1a0e279eee7e8b4ed84fe91fbffb61ef3c344b4","bf2e9430093846d03795b71e1273e4c202a55dda","9137303e6980db906e35397fe83e27730c95c4f6","9a1f4c634eff2771eea81c1815a28b2ba1bc4f99"]);
if(!/^[a-f0-9]{40}$/.test(a||"")||head(agent)!==a)throw Error("Agent SHA mismatch");
if(!approved.has(m)||head(mcp)!==m)throw Error("MCP candidate SHA mismatch");
execFileSync(process.execPath,["--test",join(mcp,"scripts/test-paired-agent-contract.mjs")],{cwd:mcp,stdio:"inherit",env:{...process.env,PAIRED_AGENT_SHA:a,PAIRED_AGENT_CHECKOUT:agent}});
