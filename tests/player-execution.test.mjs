import {test} from "node:test";
import assert from "node:assert/strict";
import {preparePlayerExecution} from "../lib/player-execution.mjs";
const args={env:{FOUNDRY_PLAYER_AUTH_FILE:"/secret",FOUNDRY_MCP_URL:"https://example.invalid"},sender:"player",revision:"revision",project:"/opt/agent",prompt:"private prompt"};
const secret="do-not-log-this-secret";
const base={credentials:async()=>secret,verify:async()=>true,binary:()=>"/usr/bin/opencode",sandbox:async p=>({binary:"/usr/bin/bwrap",args:[p.command]})};
test("preflight succeeds only through verified personal identity and sandbox",async()=>{
  const result=await preparePlayerExecution(args,base);
  assert.equal(result.execution.binary,"/usr/bin/bwrap");
  assert.match(result.execution.args[0],/foundry-player/);
});
test("preflight reports safe fixed stages without fallback or secret-bearing errors",async()=>{
  for(const [changes,stage] of [
    [{credentials:async()=>null},"personal_credentials_missing"],
    [{credentials:async()=>{throw Error(secret)}},"credentials_file"],
    [{verify:async()=>false},"personal_identity_mismatch"],
    [{verify:async()=>{throw Error(secret)}},"personal_identity"],
    [{binary:()=>{throw Error(secret)}},"system_opencode"],
    [{sandbox:async()=>{throw Error(secret)}},"sandbox_configuration"]
  ]){
    const result=await preparePlayerExecution(args,{...base,...changes});
    assert.deepEqual(result,{blocked:true,stage});
    assert.ok(!JSON.stringify(result).includes(secret));
  }
});
