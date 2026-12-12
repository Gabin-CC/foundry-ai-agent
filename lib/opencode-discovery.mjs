// No model inference: compare actual gateway discovery and pinned CLI status.
import { stripVTControlCharacters } from "node:util";
import { FOCUSED_GM,FOCUSED_PLAYER,compareToolSurface } from "./mcp-profile-acceptance.mjs";
const rules = new Set(["rules_search","rules_list_sources","rules_read_page","next_page"]);
export function inspectDiscovery({role,version,status,catalogue,diagnostics}) {
  const failures=[];
  if(!["gm","player"].includes(role))failures.push("unknown_role");
  if(version!=="2.4.2")failures.push("opencode_version_mismatch");
  const lines=stripVTControlCharacters(String(status||"")).split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
  // Tagged 2.4.2 JS and Rust implementations both print this status row.
  const rows=lines.filter(x=>/^[✓⚠✗○]\s/.test(x));
  if(rows.length!==1||!/^✓\s+foundry\s+connected$/.test(rows[0]))failures.push("foundry_connection_not_exclusive");
  const expected=(role==="gm"?FOCUSED_GM:FOCUSED_PLAYER).filter(n=>n!=="send_chat");
  const actual=Array.isArray(catalogue)?catalogue:[];
  const surface=compareToolSurface(actual.map(t=>t.name),expected);
  if(!surface.ok)failures.push("catalogue_mismatch");
  if(actual.some(t=>!rules.has(t.name)&&t.supportsOperationId!==true))failures.push("operation_id_schema_missing");
  if(!Number.isSafeInteger(diagnostics?.listRequests)||diagnostics.listRequests<1)failures.push("cli_tools_list_not_observed");
  if(diagnostics?.attempts!==0||diagnostics?.forwarded!==0)failures.push("unexpected_tool_execution");
  if(diagnostics?.unknownTools!==0)failures.push("unknown_upstream_tools");
  if((diagnostics?.excludedProfileTools??0)!==0)failures.push("upstream_profile_overbroad");
  if(diagnostics?.identityFailures!==0)failures.push("identity_verification_failed");
  return {pass:failures.length===0,role,version,toolCount:actual.length,failures};
}
