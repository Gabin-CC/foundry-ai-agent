// 5etools JSON rule sources (book-*.json / adventure-*.json): source ids,
// references, packed sidecar postings, access policy and the citation guard.
// Fictitious fixtures only: invented ids and sentences, no rulebook text.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { SEARCH_SIDECAR_NAME, SOURCE_SHA256, listRuleSources, loadRules, readRulePage, searchRules,
  tokens, validPdfName, validRulesSource, validateIndex } from "../lib/rules.mjs";
import { buildSearchData, isSearchDataShape, rankSearchData } from "../lib/rules-search.mjs";
import { validateAccessPolicy, visibleRulesIndex } from "../lib/rules-access.mjs";
import { citedPages, searchResultPages, validateRulesReply } from "../lib/rules-guard.mjs";

const BOOK = "book-xphb.json";
const ADVENTURE = "adventure-cos.json";
const PDF = "Fictional Bestiary.pdf";
const SECTION = 1000000;
const index = {
  version: "5.2.1", pdf_sha256: SOURCE_SHA256,
  private_sources: [
    { name: BOOK, title: "Fictional Core Book", sha256: "1".repeat(64) },
    { name: ADVENTURE, title: "Fictional Moor Adventure", sha256: "2".repeat(64) },
    { name: PDF, sha256: "3".repeat(64) }
  ],
  pages: [
    { source: "srd", language: "en", page: 15, text: "Opportunity Attack. A fixture reaction when a creature leaves your reach." },
    { source: BOOK, language: "en", page: 78, text: "Lantern Oath\nAn invented vow lets a lantern keeper share fixture light with allies." },
    { source: ADVENTURE, language: "en", page: SECTION + 3, text: "Moor Chapter\nThe invented lantern keeper waits on the fixture moor at dusk." },
    { source: PDF, language: "en", page: 5, text: "A bestiary fixture describing a lantern moth that follows a keeper." }
  ]
};

test("JSON source ids: only lowercase book-/adventure- catalogue ids are accepted", () => {
  for (const name of ["book-xphb.json", "adventure-cos.json", "book-x-2024.json"]) {
    assert.equal(validRulesSource(name), true, name);
  }
  for (const name of ["../book-xphb.json", "book-../x.json", "books/book-xphb.json", "book\\x.json",
    "Book-xphb.json", "book-XPHB.json", "book-xphb.JSON", "bestiary-mm.json", "xbook-xphb.json",
    "book-.json", "book-x_y.json", "book-x.json\n", ".book-x.json", `book-${"a".repeat(180)}.json`, null, 7]) {
    assert.equal(validRulesSource(name), false, String(name));
  }
  assert.equal(validRulesSource("Any Local Book.pdf"), true);
  assert.equal(validPdfName(BOOK), false);
  assert.equal(validateIndex(structuredClone(index)).private_sources.length, 3);
  const broken = structuredClone(index);
  broken.private_sources[0].name = "../book-xphb.json";
  assert.throws(() => validateIndex(broken), /Malformed private PDF source metadata/);
});

test("JSON references carry kind and a page or section citation", () => {
  assert.deepEqual(listRuleSources(index).map(s => [s.id, s.name, s.kind]), [
    ["srd", "SRD 5.2.1 EN", "official"],
    [BOOK, "Fictional Core Book", "5etools JSON"],
    [ADVENTURE, "Fictional Moor Adventure", "5etools JSON"],
    [PDF, PDF, "user-provided PDF (not independently verified)"]
  ]);
  const odd = structuredClone(index);
  odd.private_sources[0].title = { text: "x" };
  assert.equal(listRuleSources(odd)[1].name, BOOK, "a non-string title falls back to the id");
  assert.deepEqual(readRulePage(index, 78, BOOK), { source_id: BOOK, source: BOOK, kind: "5etools JSON",
    location_kind: "section_start_page", citation: `${BOOK}, p. 78`, page: 78, url: null, text: index.pages[1].text });
  const section = readRulePage(index, SECTION + 3, ADVENTURE);
  assert.equal(section.kind, "5etools JSON");
  assert.equal(section.location_kind, "chapter");
  assert.equal(section.citation, `${ADVENTURE}, section 3`);
  const pdf = readRulePage(index, 5, PDF);
  assert.equal(pdf.kind, "user-provided PDF (not independently verified)");
  assert.equal(pdf.citation, undefined);
});

const pack = list => {
  const buffer = Buffer.alloc(list.length * 8);
  list.forEach(([id, frequency], i) => {
    buffer.writeUInt32LE(id, i * 8);
    buffer.writeUInt32LE(frequency, i * 8 + 4);
  });
  return buffer.toString("base64");
};
const packedData = data => ({ ...data, postings_format: "u32le",
  postings: Object.fromEntries(Object.entries(data.postings).map(([term, list]) => [term, pack(list)])) });

test("packed u32le postings rank exactly like array postings", () => {
  const data = buildSearchData(index.pages, tokens);
  const packed = packedData(data);
  assert.equal(isSearchDataShape(packed, index.pages.length), true);
  assert.equal(isSearchDataShape({ ...packed, postings_format: "u16le" }, index.pages.length), false);
  const text = new Map(index.pages.map(p => [`${p.source}\u0000${p.page}`, p.text.replace(/\s+/g, " ").trim()]));
  const options = { allowedSources: new Set(["srd", BOOK, ADVENTURE, PDF]), limit: 8,
    pageText: (source, page) => text.get(`${source}\u0000${page}`) };
  for (const terms of [["lantern", "keeper"], ["fixture"], ["moor", "dusk"], ["absent", "word"]]) {
    assert.deepEqual(rankSearchData(packed, terms, options), rankSearchData(data, terms, options), terms.join(" "));
  }
  assert.equal(rankSearchData(packed, ["lantern", "keeper"], options).length, 3);
  const truncated = { ...packed, postings: { ...packed.postings,
    lantern: Buffer.from(packed.postings.lantern, "base64").subarray(0, 12).toString("base64") } };
  assert.deepEqual(rankSearchData(truncated, ["lantern"], options), [], "a truncated list is ignored");
});

test("a packed sidecar matching the index hash is used by loadRules", async t => {
  const directory = await mkdtemp(join(tmpdir(), "rules-json-sidecar-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const indexPath = join(directory, "rules-index.json");
  const text = JSON.stringify(index);
  await writeFile(indexPath, text);
  const digest = createHash("sha256").update(text).digest("hex");
  const expected = searchRules(await loadRules(indexPath), "lantern keeper", { limit: 8 });
  const data = packedData(buildSearchData(index.pages, tokens));
  await writeFile(join(directory, SEARCH_SIDECAR_NAME), JSON.stringify({ ...data, index_sha256: digest }));
  assert.deepEqual(searchRules(await loadRules(indexPath), "lantern keeper", { limit: 8 }), expected);
  delete data.postings.lantern;
  await writeFile(join(directory, SEARCH_SIDECAR_NAME), JSON.stringify({ ...data, index_sha256: digest }));
  assert.notDeepEqual(searchRules(await loadRules(indexPath), "lantern keeper", { limit: 8 }), expected,
    "the packed sidecar itself is read");
});

test("access policy allowlists JSON ids for players", () => {
  assert.doesNotThrow(() => validateAccessPolicy({ version: 1, rules_for_all: [BOOK, ADVENTURE, PDF] }));
  for (const bad of ["../book-x.json", "Book-x.json", "spells-x.json"]) {
    assert.throws(() => validateAccessPolicy({ version: 1, rules_for_all: [bad] }), /Invalid rules access policy/, bad);
  }
  const view = visibleRulesIndex(index, { version: 1, rules_for_all: [BOOK] }, "player");
  assert.deepEqual(view.private_sources.map(s => s.name), [BOOK]);
  assert.ok(searchRules(view, "lantern keeper", { limit: 8 }).every(r => r.source_id === BOOK));
  assert.equal(readRulePage(view, SECTION + 3, ADVENTURE), null);
});

const question = "Quelle est la règle du serment de la lanterne ?";
const bookRead = { name: "rules_read_rule_page", status: "completed", input: { page: 78, source: BOOK } };
const adventureRead = { name: "foundry_rules_read_page", status: "completed", input: { page: SECTION + 3, source: ADVENTURE } };

test("citation guard parses JSON page and section citations", () => {
  assert.deepEqual(citedPages(`<p>Voir ${BOOK}, p. 78 et ${ADVENTURE}, section 3.</p>`),
    { citations: [{ source: BOOK, page: 78 }, { source: ADVENTURE, page: SECTION + 3 }], invalid: false });
  assert.deepEqual(citedPages(`<p>${BOOK} — page 78; ${ADVENTURE}: Section 3</p>`).citations,
    [{ source: BOOK, page: 78 }, { source: ADVENTURE, page: SECTION + 3 }]);
  assert.equal(citedPages(`<p>${ADVENTURE}, section 0</p>`).invalid, true);
  assert.equal(citedPages(`<p>${BOOK}, p. 1000003</p>`).invalid, true);
  assert.deepEqual(citedPages(`<p>fake-${BOOK}, p. 78</p>`).citations, [],
    "a known id inside an invented name is not a citation of that id");
  assert.deepEqual(searchResultPages({ results: [{ source_id: ADVENTURE, page: SECTION + 3 },
    { source_id: "../book-x.json", page: 1 }] }), [{ source: ADVENTURE, page: SECTION + 3 }]);
});

test("citation guard accepts retrieved JSON citations and rejects invented ones", () => {
  const ok = { ok: true, reason: "verified-reference" };
  assert.deepEqual(validateRulesReply({ question, index, toolCalls: [bookRead],
    reply: `<p>Le serment partage la lumière (${BOOK}, p. 78).</p>` }), ok);
  assert.deepEqual(validateRulesReply({ question, index, toolCalls: [adventureRead],
    reply: `<p>Le gardien attend au crépuscule (${ADVENTURE}, section 3).</p>` }), ok);
  const search = { name: "foundry_rules_search", status: "completed", input: { query: "lantern keeper" },
    pages: searchResultPages({ results: [{ source_id: BOOK, page: 78 }, { source_id: ADVENTURE, page: SECTION + 3 }] }) };
  assert.deepEqual(validateRulesReply({ question, index, toolCalls: [search],
    reply: `<p>${BOOK}, p. 78 ; ${ADVENTURE}, section 3.</p>` }), ok);

  const rejected = reply => validateRulesReply({ question, index, toolCalls: [bookRead, adventureRead], reply });
  for (const reply of [
    `<p>Voir book-xdmg.json, p. 78.</p>`,
    `<p>Voir adventure-lmop.json, section 3.</p>`,
    `<p>Voir ${BOOK}, p. 79.</p>`,
    `<p>Voir ${ADVENTURE}, section 4.</p>`,
    `<p>Voir ${ADVENTURE}, p. 3.</p>`
  ]) {
    assert.deepEqual(rejected(reply), { ok: false, reason: "unretrieved-citation" }, reply);
  }
  assert.deepEqual(rejected(`<p>Voir fake-${BOOK}, p. 78.</p>`), { ok: false, reason: "missing-citation" });
  assert.deepEqual(rejected(`<p>Voir ${ADVENTURE}, section 0.</p>`), { ok: false, reason: "invalid-citation" });
  assert.deepEqual(validateRulesReply({ question, index, toolCalls: [],
    reply: `<p>${BOOK}, p. 78</p>` }), { ok: false, reason: "unretrieved-citation" });
  const view = visibleRulesIndex(index, { version: 1, rules_for_all: [BOOK] }, "player");
  assert.deepEqual(validateRulesReply({ question, index: view, toolCalls: [adventureRead],
    reply: `<p>${ADVENTURE}, section 3</p>` }), { ok: false, reason: "unretrieved-citation" },
    "a GM-only adventure cannot be cited to a player");
});
