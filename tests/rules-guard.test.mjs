// Citation guard over Foundry MCP rules tool results. Fictitious fixtures only:
// invented filenames, ids and sentences, no rulebook text.
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseOpencodeEvents } from "../lib/opencode-events.mjs";
import { SRD_URL, citedPages, collectedEvidence, createRulesReplyGuard, isRulesQuestion,
  readResultPage, searchResultPages, validRulesSource, validateRulesReply } from "../lib/rules-guard.mjs";

const book = "Players_Handbook_2024.pdf";
const BOOK = "book-xphb.json";
const ADVENTURE = "adventure-cos.json";
const SECTION = 1000000;
const search = (...pages) => ({ name: "foundry_rules_search", status: "completed",
  input: { query: "opportunity attack" }, pages: pages.map(([source, page, edition = "2024"]) => ({ source, page, edition })) });
const read = (source, page, edition = "2024") => ({ name: "foundry_rules_read_page", status: "completed",
  input: { source, page }, page: { source, page, edition } });
const searchCall = search(["srd", 15]);
const privateCall = read(book, 87);
const official = `<p>An Opportunity Attack uses a Reaction. <a href="${SRD_URL}#page=15">SRD 5.2.1 (EN), PDF p. 15</a></p>`;

// Shape of a Foundry MCP rules_search result (query translated FR->EN with the
// installed Babele glossary, optional edition filter). Placeholder excerpts.
const mcpSearchOutput = (results, extra = {}) => JSON.stringify({
  query: "attaque d'opportunité", query_en: "opportunity attack",
  translations: [{ fr: "Attaque d'opportunité", en: "Opportunity Attack", kind: "rule" }],
  edition: "all", ...extra,
  results: results.map(([source, page, edition = "2024"]) => ({
    source_id: source, source, kind: "test", edition, page, url: null,
    text: "placeholder excerpt", fr_terms: [{ en: "Opportunity Attack", fr: "Attaque d'opportunité" }]
  }))
}, null, 1);
const toolEvent = (tool, input, output) => parseOpencodeEvents(JSON.stringify({ type: "tool_use",
  part: { type: "tool", tool, state: { status: "completed", input, output } } })).ruleCalls;

test("explicit French and English rules questions are detected without blocking ordinary actions", () => {
  for (const q of ["Quelle est la règle de concentration ?", "Est-ce que je peux lancer deux sorts ?",
    "Comment fonctionne l'état Agrippé ?", "Can I cast two spells?", "What are the rules for movement?"]) {
    assert.equal(isRulesQuestion(q), true, q);
  }
  for (const q of ["Lance 1d20", "Fais un jet de perception", "Lance 1d20 selon les règles",
    "Affiche ma fiche",
    "Je lance une boule de feu", "Raconte-moi une histoire", "What's my character's name?"]) {
    assert.equal(isRulesQuestion(q), false, q);
  }
});

test("source ids: srd, PDF filenames and lowercase book-/adventure- ids only", () => {
  for (const name of ["srd", BOOK, ADVENTURE, "book-x-2024.json", "Any Local Book.pdf"]) {
    assert.equal(validRulesSource(name), true, name);
  }
  for (const name of ["../book-xphb.json", "book-../x.json", "books/book-xphb.json", "book\\x.json",
    "Book-xphb.json", "book-XPHB.json", "book-xphb.JSON", "bestiary-mm.json", "xbook-xphb.json",
    "book-.json", "book-x_y.json", "book-x.json\n", ".book-x.json", `book-${"a".repeat(180)}.json`,
    "../x.pdf", ".hidden.pdf", null, 7]) {
    assert.equal(validRulesSource(name), false, String(name));
  }
});

test("an exact official citation is accepted only after a completed matching tool call", () => {
  const question = "Quelle est la règle pour les attaques d'opportunité ?";
  assert.deepEqual(validateRulesReply({ question, reply: official, toolCalls: [searchCall] }),
    { ok: true, reason: "verified-reference" });
  assert.deepEqual(validateRulesReply({ question, reply: official, toolCalls: [] }),
    { ok: false, reason: "unretrieved-citation" });
  assert.equal(validateRulesReply({ question, reply: official,
    toolCalls: [{ ...searchCall, status: "running" }] }).ok, false);
  assert.equal(validateRulesReply({ question, reply: official,
    toolCalls: [{ ...searchCall, isError: true }] }).ok, false);
  // The local rules server was removed: its tool names never count.
  assert.equal(validateRulesReply({ question, reply: official,
    toolCalls: [{ ...searchCall, name: "rules_search_rules" }] }).ok, false);
  // A search without a captured result authorizes nothing.
  const { pages, ...withoutResult } = searchCall;
  assert.equal(validateRulesReply({ question, reply: official, toolCalls: [withoutResult] }).ok, false);
});

test("made-up pages, mismatched anchor labels, 2014 and wrong official URLs are rejected", () => {
  const question = "Selon les règles, comment fonctionne l'attaque d'opportunité ?";
  for (const reply of [
    official.replace(/page=15/g, "page=999").replace(/p\. 15/g, "p. 999"),
    official.replace("PDF p. 15", "PDF p. 16"),
    official.replace(SRD_URL, "https://unofficial.example/srd.pdf"),
    `<p>Check <a href="https://example.org/private.pdf">${book}, PDF p. 87</a>.</p>`,
    "<p>Selon le SRD 5.1, p. 15, tu peux agir.</p>"
  ]) {
    assert.equal(validateRulesReply({ question, reply, toolCalls: [searchCall, privateCall] }).ok, false, reply);
  }
});

test("PDF citations require a retrieved matching filename and exact page", () => {
  const question = "Comment fonctionne un sort ?";
  const reply = `<p>Exemple. <em>${book}</em>, PDF p. 87</p>`;
  assert.equal(validateRulesReply({ question, reply, toolCalls: [privateCall] }).ok, true);
  assert.equal(validateRulesReply({ question, reply: `<p>Voir ${book}, PDF p. 87</p>`,
    toolCalls: [privateCall] }).ok, true, "leading words before the filename are tolerated");
  assert.equal(validateRulesReply({ question, reply, toolCalls: [searchCall] }).ok, false);
  assert.equal(validateRulesReply({ question, reply: reply.replace("87", "88"),
    toolCalls: [privateCall] }).ok, false);
  assert.equal(validateRulesReply({ question, reply: `<p>Other_${book}, PDF p. 87</p>`,
    toolCalls: [read(`Other_${book}`, 88)] }).ok, false);
  assert.deepEqual([...collectedEvidence([privateCall])], [`${book}\u000087`]);
});

test("an honest lack-of-source response is allowed; an uncited rule claim is not", () => {
  const question = "Peut-on lancer deux sorts dans le tour selon les règles ?";
  assert.deepEqual(validateRulesReply({ question, reply: "<p>Je ne peux pas vérifier cette règle.</p>" }),
    { ok: true, reason: "no-rule-claim" });
  assert.equal(validateRulesReply({ question, reply: "<p>Oui, absolument.</p>" }).ok, false);
  assert.equal(validateRulesReply({ question: "Lance 1d20", reply: "<p>Jet : 14</p>" }).ok, true);
  assert.equal(citedPages(official).invalid, false);
});

test("the deployed guard substitutes a cautious response for unsupported citations", async () => {
  const logs = [];
  const guard = createRulesReplyGuard({ logger: { error: x => logs.push(x) } });
  const question = "Quelle est la règle d'attaque d'opportunité ?";
  assert.equal(await guard({ question, reply: official, toolCalls: [searchCall] }), official);
  const rejected = await guard({ question, reply: "<p>La réponse est 42.</p>", toolCalls: [] });
  assert.match(rejected, /Je ne peux pas vérifier/);
  assert.ok(logs.some(line => line.includes("missing-citation")));
  assert.match(await guard({ question: "Can I cast two spells?", reply: "<p>Yes.</p>" }), /cannot verify/);
  assert.equal(await guard({ question: "Lance 1d20", reply: "<p>Jet : 12</p>" }), "<p>Jet : 12</p>");
  const off = createRulesReplyGuard({ mode: "off" });
  assert.equal(await off({ question, reply: "<p>Sans source</p>" }), "<p>Sans source</p>");
  assert.throws(() => createRulesReplyGuard({ mode: "warn" }), /enforce or off/);
});

test("a GM-only page is evidence only when the role-scoped MCP returned it", () => {
  // OpenCode calls the MCP with X-Rules-Audience: for a player, the MCP
  // refuses GM-only books ({available:false}) and leaves them out of searches.
  const campaign = "Vecna_Eve_of_Ruin.pdf";
  const question = "Quelle est l’histoire de Vecna dans cette aventure ?";
  const reply = `<p>${campaign}, PDF p. 44</p>`;
  const playerRead = toolEvent("foundry_rules_read_page", { source: campaign, page: 44 },
    JSON.stringify({ available: false, note: "Page unavailable or inaccessible; do not cite it." }));
  assert.equal(validateRulesReply({ question, reply, toolCalls: playerRead }).ok, false);
  const gmRead = toolEvent("foundry_rules_read_page", { source: campaign, page: 44 },
    JSON.stringify({ source_id: campaign, source: campaign, page: 44, text: "placeholder" }));
  assert.equal(validateRulesReply({ question, reply, toolCalls: gmRead }).ok, true);
  const playerSearch = toolEvent("foundry_rules_search", { query: "Vecna" }, mcpSearchOutput([["srd", 15]]));
  assert.equal(validateRulesReply({ question, reply, toolCalls: playerSearch }).ok, false);
});

test("a French query found by the MCP through its FR->EN glossary is accepted", () => {
  const question = "Quelle est la règle pour les attaques d'opportunité ?";
  const calls = toolEvent("foundry_rules_search", { query: "attaque d'opportunité" }, mcpSearchOutput([["srd", 15]]));
  assert.deepEqual(calls[0].pages, [{ source: "srd", page: 15, edition: "2024" }]);
  assert.equal(JSON.stringify(calls).includes("placeholder excerpt"), false, "excerpts are not kept");
  assert.deepEqual(validateRulesReply({ question, reply: official, toolCalls: calls }),
    { ok: true, reason: "verified-reference" });
  const p16 = official.replace(/page=15/g, "page=16").replace(/p\. 15/g, "p. 16");
  assert.deepEqual(validateRulesReply({ question, reply: p16, toolCalls: calls }),
    { ok: false, reason: "unretrieved-citation" });
});

test("an edition-filtered search counts only the pages the MCP returned", () => {
  const question = "Comment fonctionne un sort selon les règles ?";
  const privateReply = `<p>Exemple. <em>${book}</em>, PDF p. 87</p>`;
  const filtered = { name: "foundry_rules_search", status: "completed",
    input: { query: "arcane spellcasting example", edition: "2014" } };
  assert.deepEqual(validateRulesReply({ question, reply: privateReply,
    toolCalls: [{ ...filtered, pages: [] }] }), { ok: false, reason: "unretrieved-citation" });
  assert.deepEqual([...collectedEvidence([filtered])], []);
  assert.equal(validateRulesReply({ question, reply: privateReply,
    toolCalls: [{ ...filtered, pages: [{ source: book, page: 87, edition: "2014" }] }] }).ok, false);
});

test("returned pages count only from completed, successful, structured results", () => {
  const call = search(["srd", 15]);
  assert.deepEqual([...collectedEvidence([call])], ["srd\u000015"]);
  assert.deepEqual([...collectedEvidence([{ ...call, status: "running" }])], []);
  assert.deepEqual([...collectedEvidence([{ ...call, isError: true }])], []);
  assert.deepEqual([...collectedEvidence([{ ...call, name: "foundry_roll" }])], []);
  assert.deepEqual([...collectedEvidence([{ ...call,
    pages: [{ source: "../x.pdf", page: 1 }, { source: "srd", page: 0 }, { source: "srd", page: "15" }] }])], []);
  assert.deepEqual([...collectedEvidence([{ ...read(book, 87), page: undefined }])], []);
  // Free text is never mined for pages; array, paged and envelope forms are read.
  assert.equal(searchResultPages('Found "source_id":"srd","page":16'), null);
  assert.equal(searchResultPages("No matching passage in the indexed sources."), null);
  assert.deepEqual(searchResultPages(JSON.stringify([{ source_id: "srd", page: 16 }])), [{ source: "srd", page: 16 }]);
  assert.deepEqual(searchResultPages(JSON.stringify({ page: 1, pages: 2, contenu: JSON.parse(mcpSearchOutput([["srd", 15]])) })),
    [{ source: "srd", page: 15, edition: "2024" }]);
  assert.deepEqual(searchResultPages({ content: [{ type: "text", text: mcpSearchOutput([[book, 87, "unknown"]]) }] }),
    [{ source: book, page: 87, edition: "unknown" }]);
  assert.deepEqual(searchResultPages(mcpSearchOutput([])), []);
  assert.deepEqual(searchResultPages({ results: [{ source_id: ADVENTURE, page: SECTION + 3 },
    { source_id: "../book-x.json", page: 1 }] }), [{ source: ADVENTURE, page: SECTION + 3 }]);
  // Page reads: the returned page (also from a split reply), never a refusal or an empty window.
  assert.deepEqual(readResultPage({ source_id: BOOK, page: 78, text: "x" }), { source: BOOK, page: 78 });
  assert.deepEqual(readResultPage(JSON.stringify({ page: 1, pages: 2, curseur_suivant: "ab:2",
    contenu: { source_id: BOOK, page: 78, text: "x", _partie: "1/2" } })), { source: BOOK, page: 78 });
  assert.equal(readResultPage({ source_id: BOOK, page: 78, text: " " }), null);
  assert.equal(readResultPage({ available: false }), null);
  assert.equal(readResultPage({ source_id: "../x.pdf", page: 1, text: "x" }), null);
  assert.equal(readResultPage("Page 78"), null);
});

test("citation guard parses 5etools JSON page and section citations", () => {
  assert.deepEqual(citedPages(`<p>Voir ${BOOK}, p. 78 et ${ADVENTURE}, section 3.</p>`),
    { citations: [{ source: BOOK, page: 78 }, { source: ADVENTURE, page: SECTION + 3 }], invalid: false });
  assert.deepEqual(citedPages(`<p>${BOOK} — page 78; ${ADVENTURE}: Section 3</p>`).citations,
    [{ source: BOOK, page: 78 }, { source: ADVENTURE, page: SECTION + 3 }]);
  assert.equal(citedPages(`<p>${ADVENTURE}, section 0</p>`).invalid, true);
  assert.equal(citedPages(`<p>${BOOK}, p. 1000003</p>`).invalid, true);
  assert.deepEqual(citedPages(`<p>fake-${BOOK}, p. 78</p>`).citations, [],
    "a known id inside an invented name is not a citation of that id");
});

test("citation guard accepts retrieved JSON citations and rejects invented ones", () => {
  const question = "Quelle est l’histoire du serment de la lanterne dans cette aventure ?";
  const bookRead = read(BOOK, 78);
  const adventureRead = read(ADVENTURE, SECTION + 3);
  const ok = { ok: true, reason: "verified-reference" };
  assert.deepEqual(validateRulesReply({ question, toolCalls: [bookRead],
    reply: `<p>Le serment partage la lumière (${BOOK}, p. 78).</p>` }), ok);
  assert.deepEqual(validateRulesReply({ question, toolCalls: [adventureRead],
    reply: `<p>Le gardien attend au crépuscule (${ADVENTURE}, section 3).</p>` }), ok);
  assert.deepEqual(validateRulesReply({ question, toolCalls: [search([BOOK, 78], [ADVENTURE, SECTION + 3])],
    reply: `<p>${BOOK}, p. 78 ; ${ADVENTURE}, section 3.</p>` }), ok);

  const rejected = reply => validateRulesReply({ question, toolCalls: [bookRead, adventureRead], reply });
  for (const reply of [
    `<p>Voir book-xdmg.json, p. 78.</p>`,
    `<p>Voir adventure-lmop.json, section 3.</p>`,
    `<p>Voir ${BOOK}, p. 79.</p>`,
    `<p>Voir ${ADVENTURE}, section 4.</p>`,
    `<p>Voir ${ADVENTURE}, p. 3.</p>`
  ]) {
    assert.deepEqual(rejected(reply), { ok: false, reason: "unretrieved-citation" }, reply);
  }
  assert.deepEqual(validateRulesReply({ question: "Quelle est la règle du serment ?", toolCalls: [bookRead], reply: `<p>Voir fake-${BOOK}, p. 78.</p>` }), { ok: false, reason: "missing-citation" });
  assert.deepEqual(rejected(`<p>Voir ${ADVENTURE}, section 0.</p>`), { ok: false, reason: "invalid-citation" });
  assert.deepEqual(validateRulesReply({ question, toolCalls: [],
    reply: `<p>${BOOK}, p. 78</p>` }), { ok: false, reason: "unretrieved-citation" });
});

test("mechanical replies cannot use 2014, unknown or adventure citations as rules", () => {
  const question = "Comment fonctionne un sort selon les règles ?";
  const reply = `<p>Exemple (${BOOK}, p. 78).</p>`;
  for (const edition of ["2014", "2014-compatible", "unknown"]) {
    assert.deepEqual(validateRulesReply({ question, reply, toolCalls: [read(BOOK,78,edition)] }),
      { ok: false, reason: "unverified-2024-edition" });
  }
  assert.equal(validateRulesReply({ question, reply, toolCalls: [read(BOOK,78,"2024")] }).ok,true);
  const adventure = `<p>${ADVENTURE}, p. 44</p>`;
  assert.equal(validateRulesReply({ question, reply: adventure, toolCalls: [read(ADVENTURE,44,"2024")] }).ok,false);
  assert.equal(validateRulesReply({ question: "Quelle est l'histoire de cette aventure ?", reply: adventure,
    toolCalls: [read(ADVENTURE,44,"2014")] }).ok,true);
});

test("questions about a character's current state are not rules questions", () => {
  assert.equal(isRulesQuestion("Combien de PV a « Clerc », et lui reste-t-il des emplacements de sort ?"), false);
  assert.equal(isRulesQuestion("How many hit points does my fighter have left?"), false);
  assert.equal(isRulesQuestion("Combien d'emplacements de sort a un clerc de niveau 3 ?"), true);
  assert.equal(isRulesQuestion("Selon les règles, combien de PV regagne-t-on au repos ?"), true);
});
