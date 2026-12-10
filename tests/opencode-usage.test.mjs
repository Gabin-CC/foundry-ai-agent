import test from "node:test";
import assert from "node:assert/strict";
import {observedStepUsage} from "../lib/opencode-usage.mjs";
import {parseOpencodeEvents} from "../lib/opencode-events.mjs";
import {qualificationMetrics} from "../lib/qualification-metrics.mjs";
const step=(id)=>({type:"step_finish",part:{messageID:id,tokens:{input:100,output:10,reasoning:2,cache:{read:5,write:3}},cost:0.01}});
test("usage uses exact observed step fields, deduplication and missing values",()=>{
  const a=step("a"),b=step("b");
  const x=observedStepUsage([a,a,b]);
  assert.deepEqual(x.usage,{input:200,output:20,reasoning:4,cacheRead:10,cacheWrite:6});
  assert.equal(x.costUsd,0.02);assert.equal(x.billingVerified,false);
  assert.equal(observedStepUsage([a,{type:"step_start",part:{messageID:"missing"}}]).usage,null);
  assert.equal(observedStepUsage([a,{...a,part:{...a.part,cost:7}}]).usage,null);
  assert.equal(observedStepUsage([]).costUsd,null);
});
test("pre-tool text alone is never a final response",()=>{
  const result=parseOpencodeEvents([{type:"text",sessionID:"ses_x",part:{text:"working"}},
    {type:"tool_use",sessionID:"ses_x",part:{type:"tool",tool:"foundry_use_item",state:{status:"completed",output:'{"status":"used"}'}}}].map(JSON.stringify).join("\n"));
  assert.equal(result.text,"");
});
test("qualification does not treat unverified billing or incomplete MCP trace as measured",()=>{
  assert.equal(qualificationMetrics({costUsd:0,mcpCalls:2}).costUsd,null);
  assert.equal(qualificationMetrics({costUsd:0,mcpCalls:2}).mcpCalls,null);
  const x=qualificationMetrics({usageSource:"provider",inputTokens:123,billingVerified:true,costUsd:0,mcpTraceVerified:true,mcpCalls:3,invalidMcpCalls:1});
  assert.equal(x.inputTokens,123);assert.equal(x.costUsd,0);assert.equal(x.invalidMcpCalls,1);
});
