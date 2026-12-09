// End-to-end check of the agent's MCP contract with the native engine, as the agent uses it (HTTP, one identity per
// role). STAGING ONLY: refuses a non-loopback MCP URL unless E2E_STAGING=1 is set for a private test instance.
// Credentials come from the environment and are never printed. It creates a temporary character and deletes it.
//   FOUNDRY_MCP_URL, E2E_GM_USER, E2E_GM_PASSWORD, E2E_PLAYER_USER, E2E_PLAYER_PASSWORD
//   E2E_RESTART_CMD (optional): shell command that restarts the test Foundry, to check reconnection.
import { execSync } from "node:child_process";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const env = process.env;
const url = new URL(env.FOUNDRY_MCP_URL ?? "");
if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) && env.E2E_STAGING !== "1") throw new Error("Staging only: loopback MCP URL required");
const basic = (u, p) => Buffer.from(`${env[u]}:${env[p]}`).toString("base64");
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok }); console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`); };

async function client(auth, audience) {
  const c = new Client({ name: "native-e2e", version: "1" });
  await c.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: { Authorization: "Basic " + auth, ...(audience ? { "X-Rules-Audience": audience } : {}) } } }));
  const call = async (name, args = {}) => {
    const r = await c.callTool({ name, arguments: args }, undefined, { timeout: 240000 });
    const text = r.content?.find(x => x.type === "text")?.text ?? "";
    let value; try { value = JSON.parse(text); } catch { value = text; }
    return { error: !!r.isError, value, text };
  };
  return { c, call };
}

const gm = await client(basic("E2E_GM_USER", "E2E_GM_PASSWORD"));
const player = await client(basic("E2E_PLAYER_USER", "E2E_PLAYER_PASSWORD"), "player");
const info = await player.call("world_info");
const playerId = info.value?.connecte_en_tant_que?.id ?? info.value?.connected_as?.id;
check("player identity", !!playerId);

// 1. Native engine by default: a character preview without `engine` answers with dnd5e's steps.
const base = { name: "NF E2E", class_source: "Compendium.dnd5e.classes24.Item.phbftrFighter000",
  species_source: "Compendium.dnd5e.origins24.Item.phbspHuman000000", background_source: "Compendium.dnd5e.origins24.Item.phbbgSoldier0000",
  level: 1, abilities: { str: 15, dex: 13, con: 14, int: 10, wis: 12, cha: 8 } };
const choices = {};
let r = await gm.call("build_actor", base);
check("native by default (build_actor without engine)", !r.error && ["decision_required", "preview"].includes(r.value?.status), r.error ? r.text.slice(0, 160) : r.value?.status);
for (let i = 0; i < 30 && r.value?.status === "decision_required"; i++) {
  const s = r.value.step;
  if (s) choices[s.key] = s.type === "Trait" ? { chosen: s.choices.flatMap(g => g.options.slice(0, g.count).map(o => o.key)) }
    : s.type === "ItemChoice" ? { selected: [...s.pool, ...(s.compendium ?? [])].filter(o => !o.owned && !o.unavailable).slice(0, s.count).map(o => o.uuid), ...(s.spell_abilities?.length > 1 ? { ability: s.spell_abilities[0] } : {}) }
    : s.type === "ItemGrant" ? { selected: s.items.map(x => x.uuid), ...(s.spell_abilities?.length > 1 ? { ability: s.spell_abilities[0] } : {}) }
    : s.type === "AbilityScoreImprovement" ? { type: "asi", assignments: Object.fromEntries(Object.entries(s.abilities).filter(([, a]) => a.can_improve).slice(0, 2).map(([k]) => [k, 1])) }
    : s.type === "Size" ? { size: s.sizes[0] } : s.type === "HitPoints" ? { [s.level]: "avg" } : { uuid: s.options?.[0]?.uuid };
  r = await gm.call("build_actor", { ...base, choices });
}
check("native build preview completes", r.value?.status === "preview", r.value?.status);
const made = await gm.call("build_actor", { ...base, choices, apply: true });
const actorId = made.value?.actor?.id;
check("native build commit", made.value?.status === "committed" && !!actorId);
// A legacy-only option without engine is refused with the hint, never run by another engine silently.
const legacyOpt = await gm.call("build_actor", { ...base, auto_equip: false });
check("legacy-only option refused with hint", legacyOpt.error && /engine "legacy"/.test(legacyOpt.text));

try {
  // 2. Player identity: no access before ownership; then their own sheet and rolls, natively.
  const denied = await player.call("actor_sheet", { actor: actorId });
  check("player cannot read a character they cannot see", denied.error);
  await gm.call("update_documents", { type: "Actor", updates: [{ _id: actorId, [`ownership.${playerId}`]: 3 }] });
  const sheet = await player.call("actor_sheet", { actor: actorId });
  check("player reads own sheet (native by default)", !sheet.error && sheet.value?.engine === "native", sheet.error ? sheet.text.slice(0, 160) : "");
  const roll = await player.call("check", { actor: actorId, kind: "skill", key: "ath" });
  check("player skill check (native)", !roll.error, roll.error ? roll.text.slice(0, 160) : "");

  // 3. Concurrency: simultaneous native calls are queued, not refused.
  const many = await Promise.all([gm.call("actor_sheet", { actor: actorId }), player.call("actor_sheet", { actor: actorId }), gm.call("check", { actor: actorId, kind: "save", key: "str" })]);
  check("concurrent native calls all answered (queue)", many.every(x => !x.error), many.filter(x => x.error).map(x => x.text.slice(0, 80)).join(" | "));

  // 4. Reconnection after a Foundry restart (optional).
  if (env.E2E_RESTART_CMD) {
    execSync(env.E2E_RESTART_CMD, { stdio: "ignore" });
    let ok = false, last = "";
    for (let i = 0; i < 24 && !ok; i++) {
      await new Promise(res => setTimeout(res, 5000));
      const again = await gm.call("actor_sheet", { actor: actorId }).catch(e => ({ error: true, text: e.message }));
      ok = !again.error; last = again.text?.slice(0, 120) ?? "";
    }
    check("native call works again after a Foundry restart", ok, ok ? "" : last);
  }
} finally {
  if (actorId) await gm.call("delete_documents", { type: "Actor", ids: [actorId] });
}
const failed = results.filter(x => !x.ok).length;
console.log(`${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
