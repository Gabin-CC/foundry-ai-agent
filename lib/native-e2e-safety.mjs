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
export function decodeNativeReply(raw) {
  const blocks = (raw?.content || []).filter(x=>x?.type==="text" && typeof x.text==="string").map(x=>x.text);
  const uncertain = blocks.some(text=>/Mutation outcome requires reconciliation; write receipt retained:|Unresolved MCP mutation receipt for this world|Previous mutation outcome uncertain/.test(text));
  let value;
  try { value = JSON.parse(blocks[0]); } catch { value = blocks[0]; }
  return {error:raw?.isError===true, uncertain:uncertain || value?.outcome==="uncertain" || !!value?.acteur_partiel || value?.actor?.partial===true, value};
}
export function readyToCommit(result) {
  return result?.error===false && !result.uncertain && result.value?.status==="preview";
}
