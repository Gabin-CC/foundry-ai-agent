import test from "node:test";
import assert from "node:assert/strict";
import { inspectDiscovery } from "../lib/opencode-discovery.mjs";
import { FOCUSED_GM, FOCUSED_PLAYER } from "../lib/mcp-profile-acceptance.mjs";
const input=role=>({role,version:"2.4.2",status:"✓ foundry  connected\r\n",catalogue:(role==="gm"?FOCUSED_GM:FOCUSED_PLAYER).filter(n=>n!=="send_chat").map(name=>({name,supportsOperationId:true})),diagnostics:{listRequests:1,attempts:0,forwarded:0,unknownTools:0,identityFailures:0}});
test("both exact role surfaces and independent discovery must match",()=>{
 for(const role of ["gm","player"])assert.equal(inspectDiscovery(input(role)).pass,true);
 for(const mutate of [
  x=>x.version="2.4.3",x=>x.status+="✓ other connected",x=>x.status="✓ foundry needs authentication",
  x=>x.catalogue.pop(),x=>x.catalogue.push({name:"future",supportsOperationId:true}),
  x=>x.catalogue[0].supportsOperationId=false,x=>x.diagnostics.listRequests=0,
  x=>x.diagnostics.attempts=1,x=>x.diagnostics.unknownTools=1
 ]){const x=input("player");mutate(x);assert.equal(inspectDiscovery(x).pass,false);}
});
