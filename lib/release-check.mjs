// Release metadata and tracked-file checks, independent of any live services.
const excludedEnvFiles = new Set([".env.example"]);

export function isSensitiveTrackedPath(path) {
  const name = path.split("/").at(-1);
  if (path.split("/").includes(".state")) return true;
  if (name === ".env" || (name.startsWith(".env.") && !excludedEnvFiles.has(name))) return true;
  if (name === ".or_key") return true;
  return /\.(?:pem|key|p12|pfx)$/i.test(name);
}

export function validateRelease({ version, lockVersion, changelog, notes, trackedPaths = [] }) {
  const problems = [];
  if (!/^\d+\.\d+\.\d+$/.test(version)) problems.push("package.json version must use major.minor.patch");
  if (version !== lockVersion) problems.push("package.json and package-lock.json versions disagree");
  if (!changelog.includes(`## [${version}]`)) problems.push(`CHANGELOG.md is missing version ${version}`);
  if (!notes.startsWith(`# Foundry AI Agent v${version}`)) problems.push(`release notes title does not match v${version}`);

  const sensitive = trackedPaths.filter(isSensitiveTrackedPath);
  if (sensitive.length) problems.push(`sensitive paths are tracked: ${sensitive.join(", ")}`);

  return problems;
}

/** Check the reproducible client dependency, not the live remote server. */
export function validateMcpPin(manifest, lock, reference) {
  const name = "foundry-vtt-mcp-server";
  const pin = reference?.mcp_client_commit;
  const spec = manifest?.dependencies?.[name];
  const installed = lock?.packages?.["node_modules/" + name];
  if (!/^[a-f0-9]{40}$/.test(pin || "") ||
      typeof spec !== "string" || !spec.endsWith("#" + pin) ||
      lock?.packages?.[""]?.dependencies?.[name] !== spec ||
      !installed?.resolved?.endsWith("#" + pin) ||
      installed.version !== reference?.mcp_client_package_version)
    return ["MCP client pin, version, lockfile and compatibility reference disagree"];
  return [];
}
