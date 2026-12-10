// OpenCode v2.4.2 CLI step_finish payload, not provider invoice or an estimate.
const nonnegative=x=>typeof x==="number"&&Number.isFinite(x)&&x>=0;
const tokens=t=>t&&[t.input,t.output,t.reasoning,t.cache?.read,t.cache?.write].every(x=>Number.isSafeInteger(x)&&x>=0);
export function observedStepUsage(events){
  const starts=new Set(),finishes=new Map();let malformed=false;
  for(const event of events){
    if(!["step_start","step_finish"].includes(event.type))continue;
    const p=event.part;
    if(typeof p?.messageID!=="string"||!p.messageID){malformed=true;continue;}
    if(event.type==="step_start"){starts.add(p.messageID);continue;}
    if(finishes.has(p.messageID)){
      const old=finishes.get(p.messageID);
      if(JSON.stringify([old.tokens,old.cost])!==JSON.stringify([p.tokens,p.cost]))malformed=true;
      continue;
    }
    finishes.set(p.messageID,p);
  }
  const rows=[...finishes.values()];
  const complete=!malformed&&rows.length>0&&[...starts].every(id=>finishes.has(id));
  let usage=null,costUsd=null;
  if(complete&&rows.every(p=>tokens(p.tokens))){
    usage={input:0,output:0,reasoning:0,cacheRead:0,cacheWrite:0};
    for(const {tokens:t} of rows){usage.input+=t.input;usage.output+=t.output;usage.reasoning+=t.reasoning;
      usage.cacheRead+=t.cache.read;usage.cacheWrite+=t.cache.write;}
    if(!Object.values(usage).every(Number.isSafeInteger))usage=null;
  }
  if(complete&&rows.every(p=>nonnegative(p.cost)))costUsd=rows.reduce((n,p)=>n+p.cost,0);
  return {observedSteps:rows.length,completeObservedSteps:complete,usage,costUsd,
    source:"opencode_step_finish",billingVerified:false};
}
