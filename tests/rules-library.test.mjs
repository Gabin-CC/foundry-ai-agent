import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, mkdir, writeFile, rm, symlink, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { catalog, initializeLibrary, discoverLibrary } from "../lib/rules-library.mjs";
import { validateIndex, SOURCE_SHA256 } from "../lib/rules.mjs";

test("catalog initializes the full library without touching owned files", async t => {
  const root = await mkdtemp(join(tmpdir(), "rules-library-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(join(root, "Legacy.pdf"), "fixture");
  await initializeLibrary(root);
  await initializeLibrary(root);
  for (const folder of Object.keys(catalog.folders)) assert.ok((await stat(join(root, folder))).isDirectory());
  const custom = join(root, "custom", "nested");
  await mkdir(custom, { recursive: true });
  await writeFile(join(custom, "Extra.pdf"), "fixture");
  await writeFile(join(root, "02-rules-2014", "core-rulebooks", "Old.pdf"), "fixture");
  await writeFile(join(root, "01-rules-2024", "core-rulebooks", "New.PDF"), "fixture");
  await writeFile(join(root, "04-adventures", "campaigns-2014", "Vecna.pdf"), "fixture");
  for (let i = 0; i < 40; i++) await writeFile(join(custom, `Book-${i}.pdf`), "fixture");
  const sources = await discoverLibrary(root);
  assert.equal(sources.length, 45);
  const byName = new Map(sources.map(source => [source.name, source]));
  assert.equal(byName.get("Legacy.pdf").edition, "unknown");
  assert.equal(byName.get("Extra.pdf").edition, "unknown");
  assert.equal(byName.get("New.PDF").edition, "2024");
  assert.equal(byName.get("Old.pdf").edition, "2014");
  assert.equal(byName.get("Vecna.pdf").edition, "2014");
  const private_sources = sources.map(({ name, edition }) => ({ name, edition, sha256: "a".repeat(64) }));
  assert.equal(validateIndex({ version: "5.2.1", pdf_sha256: SOURCE_SHA256, private_sources,
    pages: [{ source: "srd", language: "en", page: 1, text: "fixture" },
      ...sources.map(({ name }) => ({ source: name, language: "en", page: 1, text: "fixture" }))] }).private_sources.length, 45);
  await writeFile(join(custom, "new.pdf"), "duplicate fixture");
  await assert.rejects(discoverLibrary(root), /Duplicate PDF filename/);
});

test("directory symlinks are not followed and PDF symlinks are rejected", async t => {
  const root = await mkdtemp(join(tmpdir(), "rules-library-links-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await initializeLibrary(root);
  await writeFile(join(root, "Real.pdf"), "fixture");
  await symlink(root, join(root, "directory-loop"));
  assert.equal((await discoverLibrary(root)).length, 1);
  await symlink(join(root, "Real.pdf"), join(root, "Link.pdf"));
  await assert.rejects(discoverLibrary(root), /regular files only/);
});
