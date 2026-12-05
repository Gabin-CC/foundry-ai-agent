// Reads a private, already collected evidence file. Never sends a request.
import { readFile } from "node:fs/promises";
import { qualifyP3 } from "../lib/p3-qualification.mjs";
try {
  if (process.argv.length !== 3) throw Error("Usage: node scripts/qualify-p3.mjs private-evidence.json");
  const report = qualifyP3(JSON.parse(await readFile(process.argv[2],"utf8")));
  console.log(JSON.stringify(report,null,2));
  process.exitCode = report.p3Passed ? 0 : 1;
} catch {
  // Avoid printing evidence paths, chat content, or arbitrary parser errors.
  console.error("Invalid or unreadable qualification evidence. See docs/P3_QUALIFICATION.md.");
  process.exitCode = 2;
}
