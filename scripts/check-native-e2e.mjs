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
check("native build (no engine argument)", !r.error && ["decision_required", "preview"].includes(r.value?.status), r.error ? r.text.slice(0, 160) : r.value?.status);
// Stand-in decisions for the test character: valid options as dnd5e lists them (not a player's choices).
function standIn(s) {
  switch (s.type) {
    case "Trait": { const chosen = []; for (const g of s.choices) chosen.push(...g.options.map(o => o.key).filter(k => !chosen.includes(k)).slice(0, g.count)); return { chosen }; }
    case "ItemChoice": { const seen = new Set(); const pool = [...s.pool, ...(s.compendium ?? [])].filter(o => !o.owned && !o.unavailable && !seen.has(o.name) && seen.add(o.name));
      return { selected: pool.slice(0, s.count).map(o => o.uuid), ...(s.spell_abilities?.length > 1 ? { ability: s.spell_abilities[0] } : {}) }; }
    case "ItemGrant": return { selected: s.items.map(x => x.uuid), ...(s.spell_abilities?.length > 1 ? { ability: s.spell_abilities[0] } : {}) };
    case "AbilityScoreImprovement": {
      const assignments = {}; let left = s.points;
      for (const [k, a] of Object.entries(s.abilities).filter(([, a]) => a.can_improve && a.value < a.max)) {
        const n = Math.min(left, s.cap ?? left, a.max - a.value); if (n > 0) { assignments[k] = n; left -= n; } if (!left) break;
      }
      return { type: "asi", assignments };
    }
    case "Size": return { size: s.sizes.includes("med") ? "med" : s.sizes[0] };
    case "HitPoints": return { [s.level]: "avg" };
    case "Subclass": return { uuid: (s.options.find(o => !o.warning) ?? s.options[0]).uuid };
  }
}
for (let i = 0; i < 30 && r.value?.status === "decision_required"; i++) {
  if (r.value.step) choices[r.value.step.key] = standIn(r.value.step);
  r = await gm.call("build_actor", { ...base, choices });
}
check("native build preview completes", r.value?.status === "preview", r.value?.status);
if (r.value?.status !== "preview") console.log(`   (build stopped: ${JSON.stringify(r.value?.errors ?? r.value?.error ?? r.text).slice(0, 300)})`);
const made = await gm.call("build_actor", { ...base, choices, apply: true });
const actorId = made.value?.actor?.id;
check("native build commit", made.value?.status === "committed" && !!actorId);
if (!actorId) { console.log(`0 dependent checks run: no test character`); process.exit(1); }
// The legacy engine is gone: an `engine` argument or a former legacy-only option is refused, never run another way.
const engineArg = await gm.call("build_actor", { ...base, engine: "legacy" });
check("engine argument refused (single native engine)", engineArg.error, engineArg.text.slice(0, 120));
const legacyOpt = await gm.call("build_actor", { ...base, auto_equip: false });
check("former legacy-only option refused", legacyOpt.error, legacyOpt.text.slice(0, 120));

try {
  // 2. Player identity: no access before ownership; then their own sheet and rolls, natively.
  const denied = await player.call("actor_sheet", { actor: actorId });
  check("player cannot read a character they cannot see", denied.error);
  await gm.call("update_documents", { type: "Actor", updates: [{ _id: actorId, [`ownership.${playerId}`]: 3 }] });
  const sheet = await player.call("actor_sheet", { actor: actorId });
  check("player reads own sheet (native)", !sheet.error, sheet.error ? sheet.text.slice(0, 160) : "");
  const roll = await player.call("check", { actor: actorId, kind: "skill", key: "ath" });
  check("player skill check (native)", !roll.error, roll.error ? roll.text.slice(0, 160) : "");

  // 2b. Audit and edit tools on dnd5e's prepared data (GM): validation, self-comparison, an edit preview, a rest preview.
  const validation = await gm.call("validate_actor", { actor: actorId });
  check("validate_actor on dnd5e's data", !validation.error, validation.error ? validation.text.slice(0, 160) : String(validation.value?.status ?? ""));
  const same = await gm.call("compare_actors", { source: actorId, target: actorId });
  check("compare_actors (an actor with itself)", !same.error, same.error ? same.text.slice(0, 160) : "");
  // A dagger through the GM inventory tool (the native build does not hand out starting equipment), then an edit preview.
  const DAGGER = "Compendium.dnd5e.equipment24.Item.phbwepDagger0000";   // dnd5e's own 2024 Dagger
  const loot = await gm.call("give_loot", { actor: actorId, compendium_items: [{ uuid: DAGGER, quantity: 1 }], apply: true });
  check("give_loot (GM) adds a compendium item", !loot.error, loot.error ? loot.text.slice(0, 160) : "");
  // actor_sheet lists items as "Name (id)".
  const after = await gm.call("actor_sheet", { actor: actorId });
  const itemId = (after.value?.objets ?? []).map(o => /\(([A-Za-z0-9]{16})\)$/.exec(String(o))?.[1]).find(Boolean);
  const item = itemId ? { _id: itemId } : null;
  const editPreview = item ? await gm.call("edit_actor", { actor: actorId, equipment: { [item._id]: true } }) : { error: true, text: "no weapon on the character" };
  check("edit_actor preview (no write)", !editPreview.error, editPreview.error ? editPreview.text.slice(0, 160) : String(editPreview.value?.status ?? ""));
  const restPreview = await player.call("rest", { actor: actorId, type: "court", apply: false });
  check("rest preview as the player (native)", !restPreview.error, restPreview.error ? restPreview.text.slice(0, 160) : "");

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
