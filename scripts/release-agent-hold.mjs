// Run only with agent stopped, after independent reconciliation and backup.
// Explicitly scoped, does not touch MCP receipts or any game documents.
import { loadState, saveState } from "../lib/checkpoint.mjs";
import { releaseHold } from "../lib/reconciliation-hold.mjs";
try {
  const [file,worldId,aiId,sender,requestId,flag,...extra]=process.argv.slice(2);
  const scope=extra[0]?.startsWith("--scope=")?extra[0].slice(8):undefined;
  if (!file || extra.length>1 || (extra.length===1&&!scope) || flag!=="--verified-offline")
    throw Error("Usage: node scripts/release-agent-hold.mjs STATE_FILE WORLD_ID AI_ID SENDER_ID REQUEST_ID --verified-offline [--scope=CHECKPOINT_SCOPE]");
  const state=await loadState(file);
  if (!state) throw Error("Checkpoint unavailable");
  await saveState(file,releaseHold(state,{worldId,aiId,sender,requestId,verified:true,deploymentScope:scope}));
  console.log("Agent hold released; no operation replayed. MCP quarantine is unchanged.");
} catch {
  console.error("Hold release refused. Check exact identity, pending journal and offline reconciliation prerequisites.");
  process.exitCode=1;
}
