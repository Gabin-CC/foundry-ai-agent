import { createHash } from "node:crypto";
import { requiresReconciliation } from "./transaction-outcome.mjs";

const hash = value => {
  try { return createHash("sha256").update(typeof value==="string"?value:JSON.stringify(value)??"").digest("hex"); }
  catch { return null; }
};
export const evidenceHash = hash;
const nativeTools = new Set(["build_actor","progress_actor","complete_actor","advance","use_item","edit_actor","rest","apply_damage","roll","check","validate_actor","compare_actors"]);
const knownStatuses = new Set(["decision_required","invalid_decision","preview","used","card","committed","rested","applied","no_change","error","partial","timeout","uncertain","passed_native_checks","issues","incomplete","review"]);
const complianceStatuses=new Set(["CONFORME","NON_CONFORME","NON_VERIFIABLE","DECISION_MJ_NECESSAIRE"]);
const historicalStatuses=new Set(["RECORDED","DETERMINISTIC","INFERRED","USER_SELECTED","MISSING","CONFLICTING"]);
const token = value => typeof value==="string" && /^[A-Za-z0-9_.:@-]{1,200}$/.test(value) ? value : null;
const object = value => value && typeof value==="object"&&!Array.isArray(value);
const record = value => {
  if(typeof value==="string"){try{return JSON.parse(value);}catch{return null;}}
  return value;
};
export function nativePayload(output,depth=0) {
  if(depth>4)return null;
  const value=record(output);
  if(Array.isArray(value)){
    for(const block of value)if(block?.type==="text"){
      const parsed=nativePayload(block.text,depth+1);
      if(parsed)return parsed;
    }
    return null;
  }
  if(!object(value))return null;
  if(value.structuredContent!==undefined)return nativePayload(value.structuredContent,depth+1);
  if(Array.isArray(value.content)||typeof value.content==="string")return nativePayload(value.content,depth+1);
  if(value.contenu!==undefined)return nativePayload(value.contenu,depth+1);
  return value;
}
function choiceIds(step){
  const values=[];
  const add=v=>{const id=token(v);if(id&&!values.includes(id)&&values.length<80)values.push(id);};
  for(const field of ["options","pool","compendium","items","replacement_options"]){
    for(const row of Array.isArray(step?.[field])?step[field].slice(0,200):[]){
      if(row?.owned||row?.unavailable)continue;
      add(typeof row==="string"?row:row?.uuid??row?.id??row?.key);
    }
  }
  for(const group of Array.isArray(step?.choices)?step.choices.slice(0,40):[])
    for(const row of Array.isArray(group?.options)?group.options.slice(0,200):[])
      if(!row?.owned&&!row?.unavailable)add(typeof row==="string"?row:row?.key??row?.uuid??row?.id);
  return values;
}
// Private, bounded evidence only. No raw tool inputs/results, document names,
// free text, credentials, or source excerpts. Digests are not proof of legality.
export function summarizeNativeEvent(name,state) {
  if(!/^foundry_[a-z0-9_]{1,60}$/.test(name||""))return null;
  if(!["completed","error"].includes(state?.status))return null;
  const tool=name.slice(8);
  const out=nativePayload(state.output);
  const uncertain=requiresReconciliation(state);
  const r={tool,event:state.status,inputHash:hash(state.input),resultHash:hash(state.output??state.error??"")};
  if(uncertain)r.outcome="uncertain";
  if(nativeTools.has(tool)&&out){
    if(knownStatuses.has(out.status))r.outcome=uncertain?"uncertain":out.status;
    if(out.actor?.partial===true)r.outcome="uncertain";
    if(token(out.actor?.id))r.actorId=out.actor.id;
    if(token(out.message))r.messageId=out.message;
    if(out.status==="decision_required"||out.status==="invalid_decision"){
      const step=out.step;
      if(object(step)&&token(step.key)&&token(step.type)){
        r.decision={key:step.key,type:step.type,offeredIds:choiceIds(step),
          shapeHash:hash(step.decision??step),completeOptions:false};
      }
    }
    if(object(state.input?.choices)){
      r.choiceKeys=Object.keys(state.input.choices).filter(token).slice(0,80);
    }
    if(complianceStatuses.has(out.compliance?.status)){
      r.compliance={status:out.compliance.status,blocking:out.compliance.blocking===true,
        codes:(Array.isArray(out.compliance.diagnostics)?out.compliance.diagnostics:[]).slice(0,80)
          .filter(d=>token(d?.code)&&complianceStatuses.has(d.status)).map(d=>({code:d.code,status:d.status,blocking:d.blocking===true}))};
    }
    if(Array.isArray(out.recovered)){
      r.recovered=out.recovered.slice(0,80).filter(x=>token(x?.key)).map(x=>({
        key:x.key,provenance:historicalStatuses.has(x.provenance)?x.provenance:"UNVERIFIED",
        valueHash:hash(x.value)}));
    }
    if(out.starting_equipment?.status==="acquisition_unavailable" ||
      (Array.isArray(out.starting_equipment)&&out.starting_equipment.some(x=>x?.status==="acquisition_unavailable")))r.equipmentUnavailable=true;
  }
  if(state.status==="error"&&!r.outcome)r.outcome="error";
  return r;
}
export function complianceNotice(events){
  const states=new Set(events.map(e=>e.compliance?.status));
  if(states.has("NON_CONFORME"))return "<p><strong>Conformité :</strong> au moins un contrôle indépendant est non conforme ; aucune certification globale.</p>";
  if(states.has("NON_VERIFIABLE"))return "<p><strong>Conformité :</strong> des preuves restent non vérifiables ; aucune certification globale.</p>";
  if(states.has("DECISION_MJ_NECESSAIRE"))return "<p><strong>Conformité :</strong> une décision du MJ reste nécessaire ; aucune certification globale.</p>";
  return "";
}
