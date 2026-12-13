// Offline only; the private input never leaves the host.
import { readFile } from "node:fs/promises";
import { qualifyReal } from "../lib/real-qualification.mjs";
try {
  if(process.argv.length!==3) throw Error("usage");
  const result=qualifyReal(JSON.parse(await readFile(process.argv[2],"utf8")));
  console.log(JSON.stringify(result,null,2));
  process.exitCode=result.livePassed?0:1;
} catch {
  console.error("Invalid or unreadable real qualification evidence; see docs/REAL_OPENCODE_QUALIFICATION.md.");
  process.exitCode=2;
}
