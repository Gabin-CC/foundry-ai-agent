// Static, offline size accounting; not a tokenizer or provider measurement.
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
export const size = value => ({utf8Bytes:Buffer.byteLength(value,"utf8"),characters:[...value].length});
export function measureContext(prompt, config, discovery) {
  const out={prompt:size(prompt),localConfig:size(JSON.stringify(config)),roles:Object.keys(config.agents||{}).length,
    note:"Static sizes only; config is not necessarily sent to the model. Provider prompt, history and tool serialization vary."};
  if(discovery!==undefined){
    const tools=Array.isArray(discovery)?discovery:discovery?.tools;
    if(!Array.isArray(tools)||tools.some(t=>!t||typeof t.name!=="string"||!t.inputSchema||typeof t.inputSchema!=="object"))
      throw Error("Expected complete tools/list export");
    if(new Set(tools.map(t=>t.name)).size!==tools.length)throw Error("Duplicate tool names in export");
    out.discovery={count:tools.length,wireShape:size(JSON.stringify(tools)),
      descriptions:size(JSON.stringify(tools.map(t=>t.description||""))),
      inputSchemas:size(JSON.stringify(tools.map(t=>t.inputSchema)))};
  }
  return out;
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    const [exportPath,baselinePath,...extra]=process.argv.slice(2);
    if(extra.length)throw Error("Usage: node scripts/measure-native-agent-context.mjs [tools.json] [baseline-prompt.md]");
    const prompt=await readFile(new URL("../AGENTS.md",import.meta.url),"utf8");
    const config=JSON.parse(await readFile(new URL("../opencode.json",import.meta.url),"utf8"));
    const discovery=exportPath?JSON.parse(await readFile(exportPath,"utf8")):undefined;
    const out=measureContext(prompt,config,discovery);
    if(baselinePath){const baseline=await readFile(baselinePath,"utf8");out.baselinePrompt=size(baseline);}
    console.log(JSON.stringify(out,null,2));
  }catch{console.error("Invalid static measurement input; no input contents logged.");process.exitCode=2;}
}
