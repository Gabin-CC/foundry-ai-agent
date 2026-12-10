// Optional independent measured metrics; missing values stay null.
const number=(v,integer=false)=>typeof v==="number"&&Number.isFinite(v)&&v>=0&&(!integer||Number.isSafeInteger(v));
const counts=["inputTokens","outputTokens","reasoningTokens","cacheReadTokens","cacheWriteTokens","mcpCalls","invalidMcpCalls"];
const durations=["bridgePreflightMs","openCodeMs","modelMs","mcpMs","nativeColdMs","nativeWarmMs","transactionWaitMs","replyDeliveryMs"];
export function qualificationMetrics(metrics){
  const out={};
  for(const key of counts)out[key]=number(metrics?.[key],true)?metrics[key]:null;
  for(const key of durations)out[key]=number(metrics?.[key])?metrics[key]:null;
  out.costUsd=metrics?.billingVerified===true&&number(metrics.costUsd)?metrics.costUsd:null;
  out.usageSource=["provider","opencode_step_finish","independent_trace"].includes(metrics?.usageSource)?metrics.usageSource:null;
  if(out.usageSource===null)for(const key of counts.slice(0,5))out[key]=null;
  if(metrics?.mcpTraceVerified!==true){out.mcpCalls=null;out.invalidMcpCalls=null;}
  if(out.mcpCalls!==null&&out.invalidMcpCalls!==null&&out.invalidMcpCalls>out.mcpCalls)out.invalidMcpCalls=null;
  return out;
}
