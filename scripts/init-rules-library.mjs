#!/usr/bin/env node
import { join } from "node:path";
import { initializeLibrary, catalog } from "../lib/rules-library.mjs";
const root = join(process.cwd(), "rules-private");
await initializeLibrary(root);
console.log(`Library ready: ${root} (${Object.keys(catalog.folders).length} suggested folders). See rules-library/catalog.json for placement.`);
