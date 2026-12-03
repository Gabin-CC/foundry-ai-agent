// Exact reviewed surface at MCP server ea4b439. This is an acceptance
// contract, not a runtime tool allowlist. Changes require explicit review.
export const FOCUSED_PLAYER=Object.freeze([
  "world_info","list_documents","next_page","get_document","actor_sheet",
  "roll","check","use_item","apply_damage","rest","list_packs",
  "search_compendium","rules_list_sources","rules_search","rules_read_page",
  "send_chat","progress_actor","edit_actor","validate_actor","complete_actor",
  "build_actor","snapshots"
]);
export const FOCUSED_GM=Object.freeze([...FOCUSED_PLAYER,
  "create_documents","update_documents","delete_documents","add_from_compendium",
  "give_loot","upload_file","roll_table","cards","search_text","find_references",
  "localize_actor","migration_blueprint_2024","compare_actors","rebuild_actor",
  "gm_scene","gm_music","gm_show","gm_tile","gm_token","gm_combat","gm_pause"
]);
export const SHARED_RULES_ONLY=Object.freeze(["rules_search","rules_list_sources","rules_read_page","next_page"]);
export function compareToolSurface(actual,expected){
  const found=new Set(actual), wanted=new Set(expected);
  const missing=expected.filter(x=>!found.has(x)).sort();
  const unexpected=[...found].filter(x=>!wanted.has(x)).sort();
  const duplicates=[...found].filter(x=>actual.filter(y=>y===x).length>1).sort();
  return {ok:!missing.length&&!unexpected.length&&!duplicates.length,
    count:actual.length,expected_count:expected.length,missing,unexpected,duplicates};
}
export function describeSurfaceMismatch(label,result){
  return label+": "+result.count+"/"+result.expected_count+
    "; missing="+JSON.stringify(result.missing)+
    "; unexpected="+JSON.stringify(result.unexpected)+
    "; duplicates="+JSON.stringify(result.duplicates);
}
