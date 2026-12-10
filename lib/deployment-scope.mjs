import {createHash} from "node:crypto";
// Local operator-configured identity; not a cryptographic remote world identity.
function endpoint(value){
  let url;
  try{url=new URL(value);}catch{throw Error("Invalid Foundry endpoint");}
  if(!["http:","https:"].includes(url.protocol)||url.username||url.password||url.search||url.hash)
    throw Error("Foundry endpoint must not contain credentials, query or fragment");
  return url.href;
}
export function deploymentScope(env){
  const instance=env.BRIDGE_INSTANCE_ID;
  if(typeof instance!=="string"||! /^[A-Za-z0-9_-]{8,128}$/.test(instance))
    throw Error("BRIDGE_INSTANCE_ID must be a unique non-secret deployment label");
  return createHash("sha256").update(JSON.stringify([instance,
    endpoint(env.FOUNDRY_URL||"http://127.0.0.1:30000"),endpoint(env.FOUNDRY_MCP_URL)])).digest("hex");
}
