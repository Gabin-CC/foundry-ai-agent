// Check the provenance of cited D&D rules pages before a Foundry whisper is sent.
// This verifies retrieval and page identity, NOT the semantic interpretation of
// a rule. It intentionally does not classify every possible rules question.
//
// The rules corpus belongs to the Foundry MCP server: the guard has no index
// of its own. A citation is accepted only when a completed `foundry_rules_search`
// or `foundry_rules_read_page` call of the current turn returned that exact
// source and page. Those calls run with the sender's role (X-Rules-Audience),
// so GM-only books never become evidence for a player.

// Official SRD 5.2.1 PDF, the only public URL the MCP returns for a rule page.
export const SRD_URL = "https://media.dndbeyond.com/compendium-images/srd/5.2/SRD_CC_v5.2.1.pdf";
// Unpaginated 5etools chapters are indexed as 1000000 + chapter number.
const SECTION_BASE = 1000000;
// OpenCode names MCP tools "<server>_<tool>"; the MCP server is "foundry".
export const SEARCH_TOOLS = Object.freeze(["foundry_rules_search"]);
export const READ_TOOLS = Object.freeze(["foundry_rules_read_page"]);
export const RULE_TOOLS = Object.freeze([...SEARCH_TOOLS, ...READ_TOOLS]);

/** Source identifiers the Foundry MCP can return: srd, a PDF filename or a 5etools book/adventure id. */
export function validRulesSource(name) {
  if (name === "srd") return true;
  if (typeof name !== "string" || name.length > 180) return false;
  return (/^[^/\\\x00-\x1f]+\.pdf$/i.test(name) && name[0] !== ".") ||
    /^(?:book|adventure)-[a-z0-9-]+\.json$/.test(name);
}

const normalize = value => String(value || "").normalize("NFKD")
  .replace(/[̀-ͯ]/g, "").toLowerCase();
const RULE_TERMS = /\b(?:regles?|rules?|srd|d\s*&\s*d|dnd|phb|rulebook|manuels?)\b/i;
const QUESTION = /\b(?:est.ce que|peut.on|puis.je|ai.je le droit|comment|quand|combien|quel(?:le)?s?|can i|may i|how (?:does|do|many)|what (?:is|are|happens)|when (?:do|does))\b/i;
const GAME_COMMAND = /^(?:lance|lancer|jette|fais (?:un )?jet|roll|throw|utilise|applique|affiche|ouvre|montre)\b/i;
const LORE = /\b(?:lore|histoire|intrigue|scenario|aventure|campaign|plot|background story|biographie)\b/i;
const MECHANICS = /\b(?:sorts?|spells?|attaques?|attacks?|actions?|reactions?|concentration|agrippe|grappled|conditions?|etats?|sauvegarde|saving throws?|degats?|damage|repos|rests?|initiative|deplacement|movement|maitrise|proficiency|combat|armures?|armou?r)\b/i;
const UNVERIFIED = /(?:ne (?:peux|peut|parviens) pas (?:la |le |les )?verifier|impossible (?:de |a )verifier|pas de source (?:fiable|verifiable)|cannot verify|can't verify|not verifiable|no (?:reliable|verifiable) source)/i;
const OFFICIAL_PDF = SRD_URL.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const SRD_HREF = new RegExp(`^${OFFICIAL_PDF}#page=([1-9]\\d*)$`);

// Questions about a character's current state (its sheet, remaining resources) are answered from Foundry, not
// from the books: "combien de PV a X", "lui reste-t-il des emplacements". Explicit rules wording still wins.
const STATE = /\b(?:fiche|sheet|pv|points de vie|hp|hit points|reste|restent|restants?|reste-t-il|left|remaining|inventaire|inventory|monnaie|pieces d'or|gold)\b/i;
export function isRulesQuestion(question) {
  const text = normalize(question).trim();
  if (GAME_COMMAND.test(text) && !QUESTION.test(text)) return false;
  if (STATE.test(text) && !RULE_TERMS.test(text)) return false;
  return RULE_TERMS.test(text) || (QUESTION.test(text) && MECHANICS.test(text));
}

// Narrative campaign references are permitted for explicit lore questions;
// mechanics in this world require the 2024 edition.
export function isMechanicalQuestion(question) {
  const text = normalize(question);
  return isRulesQuestion(question) && (!LORE.test(text) || MECHANICS.test(text));
}
const MAX_RETURNED_PAGES = 10;
const validPage = page => Number.isSafeInteger(page) && page >= 1;
const evidencePage = item => ({ source: item.source_id, page: item.page,
  ...(typeof item.edition === "string" ? { edition: item.edition } : {}) });
const mechanicalEvidence = hit => hit.source === "srd"
  ? hit.edition === undefined || hit.edition === "2024"
  : hit.edition === "2024" && !hit.source.startsWith("adventure-");

// Unwrap a Foundry MCP tool output: JSON text, a raw MCP content envelope or a
// next_page wrapper ({contenu}). Free text is never parsed (returns undefined).
function structuredOutput(output) {
  let value = output;
  for (let depth = 0; depth < 4; depth++) {
    if (typeof value === "string") {
      const text = value.trim();
      if (!/^[[{]/.test(text)) return undefined;
      try { value = JSON.parse(text); } catch { return undefined; }
    } else if (Array.isArray(value?.content) && !Array.isArray(value)) {
      const text = value.content.find(item => item?.type === "text" && typeof item.text === "string");
      if (!text) return undefined;
      value = text.text;
    } else if (value && !Array.isArray(value) && value.contenu !== undefined) {
      value = value.contenu;
    } else break;
  }
  return value;
}

/**
 * Pages actually listed by a Foundry MCP rules_search result
 * ({query, query_en, edition, results:[{source_id, page, ...}]}). Returns null
 * when the output is not such a result: no page is inferred from free text.
 */
export function searchResultPages(output) {
  const value = structuredOutput(output);
  const results = Array.isArray(value) ? value : Array.isArray(value?.results) ? value.results : null;
  if (!results) return null;
  const pages = [];
  for (const item of results.slice(0, MAX_RETURNED_PAGES)) {
    if (validRulesSource(item?.source_id) && validPage(item.page)) {
      pages.push(evidencePage(item));
    }
  }
  return pages;
}

/**
 * Page actually returned by a Foundry MCP rules_read_page result
 * ({source_id, page, text, ...}); null for {available:false}, an empty window
 * or anything that is not such a result.
 */
export function readResultPage(output) {
  const value = structuredOutput(output);
  if (!value || Array.isArray(value) || typeof value !== "object" || value.available === false) return null;
  if (!validRulesSource(value.source_id) || !validPage(value.page) ||
      typeof value.text !== "string" || !value.text.trim()) return null;
  return evidencePage(value);
}

const evidenceKey = (source, page) => `${source}\u0000${page}`;

// Only completed, successful Foundry MCP rules calls of the current turn count,
// and only for the pages their own result listed (call.pages / call.page, as
// extracted by parseOpencodeEvents). A call without a captured result
// authorizes nothing.
export function collectedEvidence(toolCalls = [], { require2024 = false } = {}) {
  const found = new Set();
  const add = hit => {
    if (validRulesSource(hit?.source) && validPage(hit.page) && (!require2024 || mechanicalEvidence(hit))) found.add(evidenceKey(hit.source, hit.page));
  };
  for (const call of toolCalls) {
    if (call?.status !== "completed" || call.isError) continue;
    if (SEARCH_TOOLS.includes(call.name) && Array.isArray(call.pages)) {
      call.pages.slice(0, MAX_RETURNED_PAGES).forEach(add);
    } else if (READ_TOOLS.includes(call.name) && call.page) {
      add(call.page);
    }
  }
  return found;
}

export function citedPages(html) {
  const citations = [];
  let invalid = false;
  const content = String(html || "");
  const plain = content.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ");

  // An official PDF hyperlink must point to the exact fixed-version source.
  for (const match of content.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = match[1].replace(/&amp;/g, "&");
    const label = match[2].replace(/<[^>]*>/g, " ");
    // Local commercial PDFs are not public links; an unrelated PDF URL must
    // never be presented as the source actually consulted by the agent.
    if (/\.pdf(?:#|\?|$)/i.test(href) && !SRD_HREF.test(href)) invalid = true;
    if (!/SRD\s*5\.2\.1|SRD_CC_v5\.2\.1\.pdf/i.test(`${href} ${label}`)) continue;
    const parsed = SRD_HREF.exec(href);
    if (parsed) {
      const page = Number(parsed[1]);
      citations.push({ source: "srd", page });
      const labelPage = /(?:PDF\s*)?(?:p\.|page)\s*(\d+)/i.exec(label);
      if (labelPage && Number(labelPage[1]) !== page) invalid = true;
    } else invalid = true;
  }

  // Also accept an unlinked SRD citation, but never manufacture an official
  // URL from unrelated text or accept invented SRD versions.
  for (const match of plain.matchAll(/SRD\s*5\.2\.1[^\n]{0,90}?(?:PDF\s*)?(?:p\.|page)\s*(\d+)/gi)) {
    citations.push({ source: "srd", page: Number(match[1]) });
  }
  for (const match of plain.matchAll(/([^\r\n/\\]{1,180}\.pdf)\s*[,—:\- ]*\s*(?:PDF\s*)?(?:p\.|page)\s*(\d+)/gi)) {
    const source = match[1].trim();
    if (!/SRD_CC_v5\.2\.1\.pdf/i.test(source)) {
      citations.push({ source, page: Number(match[2]) });
    }
  }
  // 5etools JSON citations: "book-xphb.json, p. 78" (section start page) or
  // "adventure-cos.json, section 3" (unpaginated chapter, indexed as 1000000 + N).
  // The lookbehind refuses a known id embedded in an invented name.
  for (const match of plain.matchAll(/(?<![\w.-])((?:book|adventure)-[a-z0-9-]+\.json)\s*[,—:\- ]*\s*(section|p\.|page)\s*(\d+)/gi)) {
    const n = Number(match[3]);
    if (n < 1 || n >= SECTION_BASE) invalid = true;
    citations.push({ source: match[1], page: n + (match[2].toLowerCase() === "section" ? SECTION_BASE : 0) });
  }
  for (const match of plain.matchAll(/\bSRD\s*(\d+\.\d+(?:\.\d+)?)\b/gi)) {
    if (match[1] !== "5.2.1") invalid = true;
  }
  return { citations, invalid };
}

// A PDF citation may carry leading words captured with the filename
// ("Voir Players_Handbook.pdf"): it matches the longest retrieved filename it
// ends with. srd and JSON ids must match exactly.
function retrievedSource(citation, evidence) {
  if (citation.source === "srd" || citation.source.endsWith(".json")) {
    return evidence.has(evidenceKey(citation.source, citation.page)) ? citation.source : null;
  }
  let best = null;
  for (const key of evidence) {
    const [source, page] = key.split("\u0000");
    if (Number(page) !== citation.page || !source.endsWith(".pdf")) continue;
    if ((citation.source === source || citation.source.endsWith(source)) &&
        (!best || source.length > best.length)) best = source;
  }
  return best;
}

export function validateRulesReply({ question, reply, toolCalls = [] }) {
  const isRule = isRulesQuestion(question);
  const { citations, invalid } = citedPages(reply);
  if (!isRule && !citations.length && !invalid) return { ok: true, reason: "not-rule" };
  if (invalid) return { ok: false, reason: "invalid-citation" };
  if (!citations.length) {
    return isRule && !UNVERIFIED.test(normalize(reply))
      ? { ok: false, reason: "missing-citation" }
      : { ok: true, reason: "no-rule-claim" };
  }
  const evidence = collectedEvidence(toolCalls);
  const mechanical = isMechanicalQuestion(question);
  const eligible = mechanical ? collectedEvidence(toolCalls, { require2024: true }) : evidence;
  for (const citation of citations) {
    if (!retrievedSource(citation, evidence)) return { ok: false, reason: "unretrieved-citation" };
    if (mechanical && !retrievedSource(citation, eligible)) return { ok: false, reason: "unverified-2024-edition" };
  }
  return { ok: true, reason: "verified-reference" };
}

const FALLBACK_EN = "<p>I cannot verify that ruling from a source consulted for this reply. Please check the indexed rulebooks.</p>";
const FALLBACK_FR = "<p>Je ne peux pas vérifier cette règle à partir d’une source consultée pour cette réponse. Vérifie dans les livres de règles indexés.</p>";

export function createRulesReplyGuard({ mode = "enforce", logger = console } = {}) {
  if (!["enforce", "off"].includes(mode)) throw new RangeError("RULES_CITATION_MODE must be enforce or off");
  if (mode === "off") return async ({ reply }) => reply;
  return async ({ question, reply, toolCalls = [] }) => {
    const result = validateRulesReply({ question, reply, toolCalls });
    if (result.ok) return reply;
    logger.error(`[agent] rules citation gate rejected reply: ${result.reason}`);
    const english = /\b(?:how|what|when|can i|may i|rule)\b/i.test(question) &&
      !/\b(?:r[eè]gle|comment|quelle|est.ce que|peut.on)\b/i.test(question);
    return english ? FALLBACK_EN : FALLBACK_FR;
  };
}
