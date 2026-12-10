// Fixed diagnostic stages only. Never return credentials, child stderr,
 // prompts, filesystem paths or arbitrary exception messages to callers.
import { playerCredentials, verifyPlayerIdentity } from "./player-identity.mjs";
import { playerBinary, playerSandbox } from "./player-sandbox.mjs";
import { opencodeRunCommand } from "./opencode-cli.mjs";

export async function preparePlayerExecution({ env, sender, revision, project, prompt, sessionId, worldId, deploymentScope, foundryRole },
  { credentials = playerCredentials, verify = verifyPlayerIdentity, binary = playerBinary, sandbox = playerSandbox } = {}) {
  let stage="credentials_file";
  try {
    const auth=await credentials(env.FOUNDRY_PLAYER_AUTH_FILE,sender);
    if(!auth)return {blocked:true,stage:"personal_credentials_missing"};
    stage="personal_identity";
    if(!await verify(env.FOUNDRY_MCP_URL,auth,sender,worldId,foundryRole))return {blocked:true,stage:"personal_identity_mismatch"};
    stage="system_opencode";
    const command=opencodeRunCommand({binary:binary(env),prompt,sessionId,standalone:true,agent:"foundry-player"});
    stage="sandbox_configuration";
    const execution=await sandbox({env,auth,sender,revision,project,command,worldId,deploymentScope});
    return {execution};
  }catch{return {blocked:true,stage};}
}
