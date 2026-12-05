// Deliberately bounded: long, multi-tool requests must not monopolize
// workers indefinitely. An interrupted mutation is never automatically retried.
export const DEFAULT_OPENCODE_TIMEOUT_MS = 600_000;
export const MIN_OPENCODE_TIMEOUT_MS = 30_000;
export const MAX_OPENCODE_TIMEOUT_MS = 900_000;
export function opencodeTimeoutMs(value) {
  if (value === undefined || value === "") return DEFAULT_OPENCODE_TIMEOUT_MS;
  if (typeof value !== "string" || !/^[0-9]+$/.test(value))
    throw new Error("OPENCODE_TIMEOUT_MS must be an integer from 30000 to 900000");
  const ms = Number(value);
  if (!Number.isSafeInteger(ms) || ms < MIN_OPENCODE_TIMEOUT_MS || ms > MAX_OPENCODE_TIMEOUT_MS)
    throw new Error("OPENCODE_TIMEOUT_MS must be an integer from 30000 to 900000");
  return ms;
}
