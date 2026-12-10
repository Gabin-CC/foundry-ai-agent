// Receipt metadata is deliberately small and payload-free. A completed
// tool event is not proof of correct game mechanics or successful mutation.
const statuses=new Set(["completed","interrupted","transaction_uncertain","reconciliation_required","blocked","access_changed","guard_changed_reply","guard_failed","reply_too_long"]);
export function safeWhisperReceipt(value){
  const rows=Array.isArray(value?.toolTrace)?value.toolTrace:[];
  const toolTrace=rows.slice(0,100).filter(x=>/^foundry_[a-z0-9_]{1,60}$/.test(x?.name||"")&&["completed","error"].includes(x?.status))
    .map(x=>({name:x.name,status:x.status,reportedError:x.reportedError===true}));
  return {status:statuses.has(value?.status)?value.status:"interrupted",toolTrace,traceTruncated:value?.traceTruncated===true||rows.length>100};
}
const id=x=>typeof x==="string"?x:x?._id??x?.id;
const flags=x=>x?.flags?.["foundry-ai-agent"]||{};
/** Verify a single exclusive read-only probe window, not a whole campaign.
 * Caller must collect complete paged chat results from the GM identity.
 * Unexpected AI output cannot be attributed safely, so fail the receipt. */
export function verifyWhisperProbe({messages,requestId,senderId,aiId,requiredTools=[]}){
  const request=messages.find(x=>x._id===requestId);
  const errors=[];
  if(!request||id(request.author??request.user)!==senderId||request.whisper?.length!==1||id(request.whisper[0])!==aiId)
    return {ok:false,errors:["request_identity_or_visibility_unverified"]};
  const since=Number(request.timestamp??request._stats?.createdTime);
  if(!Number.isFinite(since))return {ok:false,errors:["request_timestamp_unverified"]};
  const responses=messages.filter(x=>id(x.author??x.user)===aiId&&Number(x.timestamp??x._stats?.createdTime)>=since);
  const matched=responses.filter(x=>flags(x).requestId===requestId);
  if(matched.length!==1)errors.push("expected_exactly_one_correlated_reply");
  if(responses.some(x=>x.whisper?.length!==1||id(x.whisper[0])!==senderId))errors.push("unexpected_reply_recipient");
  if(responses.some(x=>flags(x).requestId!==requestId))errors.push("unexpected_unattributed_ai_message");
  const raw=flags(matched[0]).receipt;
  const receipt=safeWhisperReceipt(raw);
  if(!raw||receipt.status!=="completed"||receipt.traceTruncated)errors.push("successful_complete_trace_missing");
  for(const name of requiredTools)if(!receipt.toolTrace.some(x=>x.name===name&&x.status==="completed"&&!x.reportedError))errors.push("required_tool_not_observed:"+name);
  if(receipt.toolTrace.some(x=>x.name==="foundry_send_chat"))errors.push("direct_chat_tool_observed");
  return {ok:errors.length===0,errors,replyId:matched[0]?._id??null,receipt};
}
