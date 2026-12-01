// The committed catalog is a placement guide, never a whitelist of owned PDFs.
import { readFile, mkdir, readdir } from "node:fs/promises";
import { join } from "node:path";
import { validPdfName } from "./rules.mjs";

export const catalog = JSON.parse(await readFile(new URL("../rules-library/catalog.json", import.meta.url), "utf8"));

export async function initializeLibrary(root) {
  await mkdir(root, { recursive: true, mode: 0o700 });
  for (const folder of Object.keys(catalog.folders)) {
    // Refuse to follow directory symlinks when creating the standard layout.
    let parent = root;
    for (const part of folder.split("/")) {
      const entries = await readdir(parent, { withFileTypes: true });
      const existing = entries.find(entry => entry.name === part);
      if (existing && !existing.isDirectory()) throw new Error(`Invalid library directory: ${join(parent, part)}`);
      parent = join(parent, part);
      if (!existing) await mkdir(parent, { mode: 0o700 });
    }
  }
}

export function editionForFolder(folder) {
  // Standard edition directories are explicit operator classification, not authentication.
  const parts = folder.split("/");
  if (parts[0] === "01-rules-2024") return "2024";
  if (parts[0] === "02-rules-2014") return "2014";
  if (parts[0] === "03-settings-lore" || parts[0] === "04-adventures") {
    if (parts.includes("2024") || parts[1] === "campaigns-2024") return "2024";
    if (parts.includes("2014") || parts[1] === "campaigns-2014") return "2014";
  }
  return "unknown";
}

export async function discoverLibrary(root) {
  const sources = [];
  const names = new Map();
  async function walk(directory, relative = "") {
    const entries = (await readdir(directory, { withFileTypes: true }))
      .sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      const path = join(directory, entry.name);
      const relativePath = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        await walk(path, relativePath);
      } else if (entry.name.toLowerCase().endsWith(".pdf")) {
        if (!entry.isFile() || !validPdfName(entry.name)) {
          throw new Error(`Invalid private PDF: ${relativePath} (regular files only)`);
        }
        // Keep stable basename IDs and existing access.json/citation compatibility.
        const key = entry.name.normalize("NFC").toLowerCase();
        if (names.has(key)) throw new Error(`Duplicate PDF filename: ${names.get(key)} and ${relativePath}; rename one before indexing`);
        names.set(key, relativePath);
        sources.push({ name: entry.name, path, relativePath, edition: editionForFolder(relative) });
      }
    }
  }
  await walk(root);
  return sources;
}
