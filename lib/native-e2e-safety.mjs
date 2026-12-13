import { classifyToolResult } from "./transaction-outcome.mjs";
import { readReceiptValid, businessReceiptValid, executablePreview, explicitPreviewState, scopedBootAllowed, hasProtocolPayload } from "./native-receipt.mjs";

// Explicit operator attestation plus verified isolated identity. No credentials in errors.
const need = (condition, label) => { if (!condition) throw new Error(label); };
export function nativeE2eConfig(env) {
  need(env.E2E_STAGING === "1", "Staging only: set E2E_STAGING=1 for a disposable world");
  let url;
  try { url = new URL(env.FOUNDRY_MCP_URL); } catch { throw Error("Invalid staging endpoint"); }
  need(!url.username && !url.password && !url.search && !url.hash, "Staging endpoint must not contain credentials or query");
  need(url.protocol === "https:" || (url.protocol === "http:" && ["localhost","127.0.0.1","[::1]"].includes(url.hostname)), "Staging endpoint requires HTTPS or loopback HTTP");
  for (const key of ["E2E_WORLD_ID","E2E_GM_ID","E2E_PLAYER_ID","E2E_GM_USER","E2E_GM_PASSWORD","E2E_PLAYER_USER","E2E_PLAYER_PASSWORD"])
    need(typeof env[key] === "string" && env[key].trim(), "Missing staging configuration: " + key);
  need(env.E2E_GM_ID !== env.E2E_PLAYER_ID && env.E2E_GM_USER !== env.E2E_PLAYER_USER, "Distinct staging identities required");
  return {url, world:env.E2E_WORLD_ID, gm:env.E2E_GM_ID, player:env.E2E_PLAYER_ID,
    core:env.E2E_CORE_VERSION || "14.371", version:env.E2E_MCP_VERSION || "2.0.0"};
}
export function verifiedNativeIdentity(value, config, audience) {
  const identity = value?.connecte_en_tant_que || value?.connected_as;
  const role = String(identity?.role || "").toLowerCase();
  const roles = audience === "gm" ? ["mj","mj assistant","gm","assistant gm","gamemaster"] : ["joueur","joueur de confiance","player","trusted player"];
  return value?.world?.id === config.world && value.world.system === "dnd5e" &&
    value.world.coreVersion === config.core && identity?.id === config[audience] && roles.includes(role);
}
export function decodeNativeReply(raw,{toolName,mayMutate=true,operationId,args={}}={}) {
  const blocks = (raw?.content || []).filter(x=>x?.type==="text" && typeof x.text==="string").map(x=>x.text);
  const classification=classifyToolResult({status:"completed",output:raw},{toolName,mayMutate});
  let value;
  try { value = JSON.parse(blocks[0]); } catch { value = blocks[0]; }
  const invalid=operationId!==undefined&&(mayMutate?
    ((!classification.reportedError||raw?._meta?.["foundry/operation"]!==undefined)&&!businessReceiptValid(raw,operationId,{successful:!classification.reportedError})):
    (!hasProtocolPayload(raw)||!readReceiptValid(raw,operationId,{requirePayload:true})||raw?._meta?.["foundry/operation"]?.scope==="native_boot"&&toolName&&!scopedBootAllowed(toolName,args)||["timeout","transport","committed"].includes(classification.kind)||classification.kind.startsWith("committed_")||
      raw?._meta?.["foundry/operation"]?.scope==="native_boot"&&classification.reportedError));
  return {error:classification.reportedError||invalid,uncertain:classification.requiresReconciliation||invalid,value,previewState:explicitPreviewState(raw)};
}
export function readyToCommit(result) {
  return result?.error===false && !result.uncertain && result.previewState!=="blocked" && executablePreview(result.value);
}
