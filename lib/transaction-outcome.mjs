// Protocol-level classification only. Never search arbitrary document fields,
// model prose, or nested description text for error strings.
const warning = /(?:Operation ID already recorded \((?:pending|uncertain|acknowledged)\); no replay|Mutation outcome requires reconciliation; write receipt retained:|Unresolved MCP mutation receipt for this world\. Operator reconciliation required|Previous mutation outcome uncertain; no further writes in this operation\.|Mutation receipt cleanup failed; inspect Foundry and receipt:|Operation journal could not be persisted; no write sent\. Operator reconciliation required|Native lifecycle unqualified; receipt retained; reconcile before retrying|Unrecognized native world outcome; inspect Foundry before retrying)/i;
const diagnosticPrefix = /^(?:(?:Foundry error: |Erreur Foundry : |Error: |MCP error -?\d+: )*)/i;
const timeout = /(?:\b(?:timed?\s*out|time\s*out|timeout|ETIMEDOUT|deadline exceeded|request deadline exceeded)\b|délai (?:d['’]attente )?dépassé|temps d['’]attente dépassé)/i;
const transport = /\b(?:ECONNRESET|ECONNREFUSED|EPIPE|socket hang up|connection (?:closed|lost|reset)|transport (?:closed|lost|error)|response (?:lost|missing)|fetch failed|aborted|cancelled|canceled)\b/i;
const explicitNoStart = /^(?:MCP operation cancelled before (?:start|mutation)\.|MCP transaction queue full; operation not started\.|MCP transaction not started: (?:timeout|cancelled))$/i;
const errorPrefix = /^(?:Foundry error: |Erreur Foundry : |Error: |MCP error -?\d+: |Rules source unavailable or query rejected|Tool retired: |Tool unavailable in this profile\.|Unknown tool: |Outil inconnu : |Outil indisponible dans ce profil\.|Online restoration prohibited;|Tool not allowed by session catalogue|Mutation blocked:|Duplicate operation refused;|Another mutation is in progress;|Session identity changed|operation_id collision;|Invalid operation_id|Discovery only: tool execution prohibited)/i;
const bareTimeout = /^(?:(?:request|operation|tool|MCP|native(?: worker)?|worker|socket|connection|transport|execution|gateway|upstream|Foundry)\s+)?(?:timed?\s*out|time\s*out|timeout|ETIMEDOUT|deadline exceeded|délai (?:d['’]attente )?dépassé|temps d['’]attente dépassé)\b/i;
const bareTransport = /^(?:(?:request|operation|tool|MCP|native(?: worker)?|worker|socket|connection|transport|execution|gateway|upstream|Foundry)\s+)?(?:ECONNRESET|ECONNREFUSED|EPIPE|socket hang up|connection (?:closed|lost|reset)|transport (?:closed|lost|error)|response (?:lost|missing)|fetch failed|aborted|cancelled|canceled)\b/i;

export function classifyToolResult(state,{mayMutate=true,toolName}={}) {
  let uncertain=false, timedOut=false, lost=false, failed=false, decision=false, noStart=false;
  if (!state || !["completed","error"].includes(state.status))
    return {kind:"incomplete",reportedError:false,requiresReconciliation:false};
  function inspect(value,error=false,depth=0) {
    if(depth>6||value==null)return;
    if(typeof value==="string"){
      const text=value.trim();
      if(/^[{\[]/.test(text)){try{inspect(JSON.parse(text),error,depth+1);return;}catch{/* diagnostic text */}}
      const diagnostic=text.replace(diagnosticPrefix,"");
      const isError=error||errorPrefix.test(text);
      if((isError&&warning.test(text))||warning.test(diagnostic)&&diagnostic.search(warning)===0)uncertain=true;
      if(explicitNoStart.test(diagnostic)){noStart=true;failed=true;return;}
      if((isError&&timeout.test(text))||bareTimeout.test(diagnostic))timedOut=true;
      if((isError&&transport.test(text))||bareTransport.test(diagnostic))lost=true;
      if(isError)failed=true;
      return;
    }
    if(Array.isArray(value)){
      for(const item of value)if(item?.type==="text"&&typeof item.text==="string")inspect(item.text,error,depth+1);
      return;
    }
    if(typeof value!=="object")return;
    if(["pending","uncertain"].includes(value._meta?.["foundry/operation"]?.status)||
       value.native_completion?.requires_reconciliation===true||value.outcome==="uncertain"||value.status==="observed_unqualified"||
       value.acteur_partiel||value.actor?.partial===true)uncertain=true;
    if(value.status==="decision_required"||value.outcome==="decision_required")decision=true;
    const err=error||value.isError===true||["error","failed"].includes(value.status)||["error","failed"].includes(value.outcome)||Boolean(value.erreur);
    if(err)failed=true;
    if(typeof value.erreur==="string")inspect(value.erreur,true,depth+1);
    if(err&&typeof value.error==="string")inspect(value.error,true,depth+1);
    if(err&&value.error&&typeof value.error==="object"&&!Array.isArray(value.error)&&typeof value.error.message==="string")inspect(value.error.message,true,depth+1);
    // Only the reviewed progress_actor envelope has a post-commit spellbook preview.
    if(toolName==="progress_actor"&&value.status==="committed"&&value.spellbook&&typeof value.spellbook==="object")inspect(value.spellbook,false,depth+1);
    if(err&&typeof value.message==="string")inspect(value.message,true,depth+1);
    if(Array.isArray(value.content))inspect(value.content,err,depth+1);
    if(value.structuredContent&&typeof value.structuredContent==="object")inspect(value.structuredContent,err,depth+1);
    // MCP paging envelope, not arbitrary nested actor/document data.
    if(Number.isInteger(value.page)&&Number.isInteger(value.pages)&&Object.hasOwn(value,"curseur_suivant")&&
       value.contenu&&typeof value.contenu==="object"&&!Array.isArray(value.contenu))inspect(value.contenu,err,depth+1);
  }
  if(["pending","uncertain"].includes(state.metadata?.["foundry/operation"]?.status))uncertain=true;
  const error=state.status==="error"||state.metadata?.isError===true;
  if(error)failed=true;
  inspect(state.output,error);
  if(error)inspect(typeof state.error==="object"?state.error?.message:state.error,true);
  const requiresReconciliation=uncertain||(mayMutate&&(timedOut||lost));
  const kind=uncertain?"uncertain":timedOut?"timeout":lost?"transport":noStart?"not_started":failed?"error":decision?"decision_required":"completed";
  return {kind,reportedError:requiresReconciliation||timedOut||lost||failed,requiresReconciliation};
}
export function requiresReconciliation(state,options){return classifyToolResult(state,options).requiresReconciliation;}
