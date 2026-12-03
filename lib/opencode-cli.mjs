// OpenCode V2 CLI contract. V1 is deliberately unsupported.
import { execFile } from "node:child_process";
import { promisify, stripVTControlCharacters } from "node:util";

const exec = promisify(execFile);

export function parseOpencodeVersion(output) {
  // Terminal wrappers may add ANSI formatting, CRLF and progress messages.
  // Match a version line, not arbitrary semver in a diagnostic or dependency log.
  const value = stripVTControlCharacters(String(output || "")).replace(/\r/g, "\n");
  const pattern = /^(?:opencode(?:\s+version)?\s+)?v?(\d+)\.(\d+)\.(\d+)(?:[-+][a-z0-9.+-]+)?$/i;
  const matches = value.split("\n").map(line => pattern.exec(line.trim())).filter(Boolean);
  const versions = new Set(matches.map(match => match.slice(1,4).join(".")));
  if (versions.size !== 1) throw new Error("Could not parse an unambiguous installed OpenCode version");
  const [major, minor, patch] = [...versions][0].split(".");
  return { major: Number(major), minor: Number(minor), patch: Number(patch),
    version: [major, minor, patch].join(".") };
}

export async function checkOpencodeVersion(binary = "opencode", { invoke = exec, env } = {}) {
  if (typeof binary !== "string" || !binary.trim()) throw new Error("OpenCode executable is not configured");
  const { stdout, stderr } = await invoke(binary, ["--version"],
    { timeout: 10000, maxBuffer: 16384, ...(env ? { env } : {}) });
  const info = parseOpencodeVersion([stdout, stderr].filter(Boolean).join("\n"));
  if (info.major !== 2) {
    throw new Error(`OpenCode ${info.version} found; this release requires OpenCode V2.x. ` +
      "See docs/OPENCODE_V2.md (breaking change; no V1 session migration).");
  }
  return info;
}

export function shellQuote(value) {
  return `'${String(value).replace(/'/g, "'\\''")}'`;
}

export function opencodeRunCommand({ binary = "opencode", prompt, sessionId,
  standalone = false, agent } = {}) {
  if (typeof binary !== "string" || !binary.trim()) throw new Error("Missing OpenCode executable");
  if (typeof prompt !== "string" || !prompt.trim()) throw new Error("Missing OpenCode prompt");
  if (sessionId !== undefined && sessionId !== null &&
      (typeof sessionId !== "string" || !/^ses_[a-z0-9_-]{3,128}$/i.test(sessionId))) {
    throw new Error("Malformed persisted OpenCode session ID");
  }
  if (agent !== undefined && (typeof agent !== "string" || !/^[a-z][a-z0-9-]*$/.test(agent))) {
    throw new Error("Malformed OpenCode agent name");
  }
  const args = [binary];
  if (standalone) args.push("--standalone");
  args.push("run", "--format", "json");
  if (agent) args.push("--agent", agent);
  if (sessionId) args.push("--session", sessionId);
  args.push(prompt);
  return args.map(shellQuote).join(" ");
}
