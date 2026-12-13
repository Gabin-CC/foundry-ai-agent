// Explicit operator fixture choices, never automatic player choices.
const obj=x=>x!==null&&typeof x==="object"&&!Array.isArray(x);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const need=ok=>{if(!ok)throw Error("missing, stale or unsupported explicit native decision");};
const offered=(rows,key)=>Array.isArray(rows)&&rows.some(o=>o?.uuid===key&&!o.unavailable&&!o.owned);
const exact=(value,keys)=>obj(value)&&Object.keys(value).every(k=>keys.includes(k));
export function nextFixtureChoice(result,choices,answer){
 need(result?.status==="decision_required"&&obj(answer)&&typeof answer.key==="string"&&Object.hasOwn(answer,"value"));
 const s=result.step,key=answer.key,value=answer.value;
 need(!["__proto__","constructor","prototype"].includes(key));
 const next=structuredClone(choices);
 if(!s){
  const d=result.stage==="starting_equipment"&&result.decisions?.find(x=>x.key===key&&x.field===answer.field);
  need(d&&key.startsWith("equipment:")&&typeof d.field==="string");
  if(d.field==="mode"){
   need(!Object.hasOwn(next,key)&&d.options?.some(o=>o.id===value));next[key]={mode:value};
  }else{
   need(obj(next[key])&&next[key].mode==="equipment"&&!Object.hasOwn(next[key].selections??{},d.field));
   if(Number.isInteger(d.count))need(Array.isArray(value)&&value.length===d.count&&value.every(v=>d.options?.some(o=>o.uuid===v)));
   else need(d.options?.some(o=>o.id===value));
   next[key]={...next[key],selections:{...next[key].selections,[d.field]:value}};
  }
  return next;
 }
 need(s.key===key&&obj(value));
 if(s.type==="Trait"&&s.choices?.length===1&&s.choices[0].kind==="native_next"){
  const old=Object.hasOwn(next,key)?next[key]?.chosen:[],prefix=s.native_decision_prefix??[];
  need(Array.isArray(old)&&Array.isArray(prefix)&&same(old,prefix)&&exact(value,["chosen"])&&
   Array.isArray(value.chosen)&&value.chosen.length===prefix.length+1&&same(value.chosen.slice(0,-1),prefix)&&
   typeof value.chosen.at(-1)==="string"&&s.choices[0].options?.some(o=>o.key===value.chosen.at(-1)));
 }else{
  need(!Object.hasOwn(next,key));
  switch(s.type){
   case "ItemChoice":need(exact(value,["selected","ability"])&&Array.isArray(value.selected)&&value.selected.length===s.count&&new Set(value.selected).size===value.selected.length&&value.selected.every(v=>offered([...(s.pool??[]),...(s.compendium??[])],v)));break;
   case "ItemGrant":need(exact(value,["selected","ability"])&&Array.isArray(value.selected)&&new Set(value.selected).size===value.selected.length&&value.selected.every(v=>offered(s.items,v))&&s.items.every(o=>o.optional||value.selected.includes(o.uuid)));break;
   case "Subclass":need(exact(value,["uuid"])&&offered(s.options,value.uuid));break;
   case "Size":need(exact(value,["size"])&&s.sizes?.includes(value.size));break;
   case "HitPoints":need(exact(value,[String(s.level)])&&Object.hasOwn(value,String(s.level))&&(value[s.level]==="avg"||Number.isInteger(value[s.level])&&value[s.level]>=1&&value[s.level]<=s.faces));break;
   case "AbilityScoreImprovement":
    if(value.type==="feat")need(exact(value,["type","uuid"])&&s.allow_feat&&offered(s.feats,value.uuid));
    else need(value.type==="asi"&&exact(value,["type","assignments"])&&obj(value.assignments)&&Object.entries(value.assignments).length>0&&Object.entries(value.assignments).every(([k,n])=>s.abilities?.[k]?.can_improve&&Number.isInteger(n)&&n>0));
    break;
   default:need(false);
  }
  if(["ItemChoice","ItemGrant"].includes(s.type)){
   if((s.spell_abilities?.length??0)>1)need(s.spell_abilities.includes(value.ability));
   if(value.ability!==undefined)need(s.spell_abilities?.includes(value.ability));
  }
 }
 next[key]=structuredClone(value);return next;
}
export function startFixtureEquipment(result,choices,answer){
 need(result?.status==="preview"&&result.starting_equipment?.status==="not_requested"&&obj(answer)&&answer.field==="mode"&&answer.key==="equipment:class"&&answer.value==="equipment"&&!Object.hasOwn(choices,answer.key)&&result.starting_equipment.sources?.some(s=>s.type==="class"&&s.entries?.length));
 return {...choices,[answer.key]:{mode:answer.value}};
}
export function decisionFingerprint(result,choices){return JSON.stringify([result.stage??null,result.step??result.decisions??null,choices]);}

 // No fixed SRD or publisher pack assumptions: use only the operator's
 // reviewed private source UUIDs and pre-origin scores. The server validates
 // actual class/species/background types, source eligibility and mechanics.
 export function fixtureInput(input){
  need(obj(input)&&exact(input,["sources","abilities","answers","loot_uuid"])&&obj(input.sources)&&exact(input.sources,["class_source","species_source","background_source"]));
  const uuid=x=>typeof x==="string"&&/^Compendium\.[^.]+\.[^.]+\.Item\.[A-Za-z0-9]{16}$/.test(x);
  need(["class_source","species_source","background_source"].every(k=>uuid(input.sources[k]))&&uuid(input.loot_uuid));
  const keys=["str","dex","con","int","wis","cha"];
  need(exact(input.abilities,keys)&&keys.every(k=>Number.isInteger(input.abilities[k])&&input.abilities[k]>=3&&input.abilities[k]<=18));
  need(Array.isArray(input.answers)&&input.answers.length>0&&input.answers.length<=120&&input.answers.every(a=>obj(a)&&typeof a.key==="string"&&Object.hasOwn(a,"value")));
  return structuredClone(input);
 }
