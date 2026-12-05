// Run locally on the host. Password only via stdin, never argv/env/logs.
import { provisionPlayerAuth } from "../lib/provision-player-auth.mjs";
import { parseArgs } from "node:util";
try {
  const { values } = parseArgs({ options: {
    file:{type:"string"}, sender:{type:"string"}, username:{type:"string"},
    url:{type:"string"}, replace:{type:"boolean",default:false}
  }, strict:true });
  if (process.stdin.isTTY) throw new Error("Use hidden password input piped to stdin");
  const buffers=[]; let bytes=0;
  for await (const chunk of process.stdin) {
    bytes += chunk.length;
    if (bytes > 16384) throw new Error("Password input too large");
    buffers.push(chunk);
  }
  const input=Buffer.concat(buffers);
  const password=input.toString("utf8");
  input.fill(0); for (const b of buffers) b.fill(0);
  const r=await provisionPlayerAuth({path:values.file, sender:values.sender,
    username:values.username, password, url:values.url, replace:values.replace});
  console.log("Player credential: "+r.status+" (personal identity verified)");
} catch {
  // Avoid logging parser, provider, network or filesystem exceptions which may
  // contain sensitive data. Never print the credential or input.
  console.error("Player provisioning failed. Check arguments, personal identity, file ownership/mode, existing entry and provisioning lock.");
  process.exitCode=1;
}
