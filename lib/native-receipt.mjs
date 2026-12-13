// Scope is server-owned; boot acknowledgement is not proof of zero writes.
export function readReceiptValid(response,id,{requirePayload=false}={}) {
 const meta=response?._meta;
 if(!meta||!Object.hasOwn(meta,"foundry/operation"))return true;
 const r=meta["foundry/operation"];
 return !!r&&typeof r==="object"&&!Array.isArray(r)&&Object.keys(r).length===3&&
 typeof id==="string"&&/^[A-Za-z0-9][A-Za-z0-9_.-]{7,127}$/.test(id)&&r.id===id&&r.status==="acknowledged"&&r.scope==="native_boot"&&response.isError!==true&&(!requirePayload||
  Array.isArray(response.content)&&response.content.some(x=>x?.type==="text"&&typeof x.text==="string"&&x.text.trim())||
  response.structuredContent!==null&&typeof response.structuredContent==="object");
}
export function businessReceiptValid(response,id,{successful=false}={}) {
 const r=response?._meta?.["foundry/operation"];
 return !!r&&r.id===id&&typeof id==="string"&&!Object.hasOwn(r,"scope")&&(r.status==="acknowledged"||!successful&&r.status==="not_started");
}
export function executablePreview(value) {
 return value?.status==="preview"&&value.pret!==false&&value.apply_possible!==false&&value.source_certified!==false;
}

 // Only protocol root fields; never inspect document descriptions or nested
 // native-declared provenance as authorization. An explicit refusal survives
 // until the model obtains a fresh executable preview in the same request.
 export function explicitPreviewState(response,{legacyExactInventory=false}={}){
  const values=[];
  if(response?.structuredContent&&typeof response.structuredContent==="object")values.push(response.structuredContent);
  for(const block of response?.content??[])if(block?.type==="text"){
   try{values.push(JSON.parse(block.text));}catch{/* plain diagnostic */}
  }
  if(values.some(v=>v?.pret===false||v?.apply_possible===false||v?.source_certified===false||
    ["decision_required","invalid_decision","incomplete","not_started","no_advancement","no_change","error","failed","timeout","partial"].includes(v?.status)))return "blocked";
  return values.some(v=>executablePreview(v)||legacyExactInventory&&v?.pret===true&&(v?.simulation===true||v?.dry_run===true))?"executable":"unknown";
 }
