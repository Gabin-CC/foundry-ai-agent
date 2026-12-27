import { FOCUSED_GM, FOCUSED_PLAYER } from "./mcp-profile-acceptance.mjs";
const ordinary = {gm:new Set(FOCUSED_GM),player:new Set(FOCUSED_PLAYER)};
// Intersect discovered tools with the authenticated role; no maintenance.
export const ordinaryTool = (role,name) => Object.hasOwn(ordinary,role) && ordinary[role].has(name) && knownTool(name);

// Reviewed public tool names and argument-dependent read-only exceptions.
// MCP #191 46142af1c5acdc7d7764cfcfa576fcff6cfe2dda; do not infer safety from
// annotations, description, prefix, or presence of an operation_id property.
const READ = new Set(["world_info","list_documents","next_page","get_document","actor_sheet","list_packs",
  "search_compendium","get_compendium_entry","rules_list_sources","rules_search","rules_read_page",
  "validate_actor","compare_actors","audit_translation","search_text","find_references","gm_permissions"]);
const PREVIEW = new Set(["advance","progress_actor","edit_actor","complete_actor","build_actor","gm_check_ids","gm_sync_items","gm_patch_items"]);
const OTHER = new Set(["create_documents","update_documents","delete_documents","roll","check","use_item","apply_damage","rest",
  "localize_actor","add_from_compendium","give_loot","upload_file","roll_table","cards","snapshots",
  "gm_scene","gm_music","gm_show","gm_tile","gm_token","gm_combat","gm_pause"]);
export const knownTool = name => READ.has(name)||PREVIEW.has(name)||OTHER.has(name);
export function lootKind(args) {
  const simple = args.currency !== undefined || args.items !== undefined;
  if (args.compendium_items === undefined) return simple ? "simple" : null;
  return !simple && Array.isArray(args.compendium_items) && args.compendium_items.length ? "exact" : null;
}
export function readOnlyCall(name,args={}) {
  if(!args||typeof args!=="object"||Array.isArray(args))return false;
  return READ.has(name) || (PREVIEW.has(name) && (args.apply===false || args.apply===undefined)) ||
    (["update_documents","delete_documents","localize_actor"].includes(name) && args.dry_run===true) ||
    (name==="rest" && args.apply===false) ||
    (["gm_scene","gm_music","gm_token","cards"].includes(name) && args.action==="list") ||
    (name==="gm_combat" && args.action==="status") ||
    (name==="roll_table" && args.action==="show") ||
    (name==="gm_show" && args.preview===true) ||
    (name==="give_loot" && (args.apply===false || args.apply===undefined) && lootKind(args)!==null) ||
    (name==="snapshots" && ((args.action===undefined||["list","show"].includes(args.action)) || (args.action==="restore" && args.dry_run===true)));
}
