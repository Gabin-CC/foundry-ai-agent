// Extract the final reply and completed rule-tool calls from OpenCode NDJSON.
// Tool outputs are not kept: a Foundry MCP rules search or page read only
// retains the source/page pairs its result returned, the evidence used by the
// citation guard.
import { observedStepUsage } from "./opencode-usage.mjs";
import { summarizeNativeEvent } from "./native-result-evidence.mjs";
import { requiresReconciliation } from "./transaction-outcome.mjs";
import { RULE_TOOLS, SEARCH_TOOLS, readResultPage, searchResultPages } from "./rules-guard.mjs";

export function parseOpencodeEvents(raw, sessionId) {
  let id = sessionId;
  // OpenCode may emit an unfinished assistant message before a tool call,
  // followed by a complete new assistant message. Only the last message is
  // the user-facing answer. Updates to an existing part ID are snapshots,
  // not additional text to concatenate.
  const textMessages = new Map();
  let lastTextMessage = null;
  const ruleCalls = [];
  const trace = new Map(), evidence = new Map(); let traceTruncated = false;
  let transactionUncertain = false;
  const stepEvents=[]; let position=0,lastTextAt=0,lastToolAt=0;
  for (const line of String(raw || "").split("\n")) {
    const value = line.trim();
    if (!value.startsWith("{")) continue;
    let event;
    try { event = JSON.parse(value); }
    catch { continue; /* Ignore non-JSON terminal lines, not valid event errors. */ }
    position++;
    if (["step_start","step_finish"].includes(event.type)) stepEvents.push(event);
    if (event.type === "tool_use") lastToolAt=position;
    if (event.type === "error") throw new Error("OpenCode reported an error event; no reply was accepted");
    if (event.sessionID) {
      if (id && event.sessionID !== id) {
        throw new Error("OpenCode returned a different V2 session than requested");
      }
      if (!id) id = event.sessionID;
    }
    if (event.type === "text" && typeof event.part?.text === "string") {
      lastTextAt=position;
      const part = event.part;
      // Older OpenCode outputs may omit both IDs: keep appending those
      // fragments in their original order for backward compatibility.
      const messageKey = (typeof part.messageID === "string" && part.messageID) ||
        (typeof event.messageID === "string" && event.messageID) ||
        lastTextMessage || Symbol("anonymous-message");
      if (!textMessages.has(messageKey)) {
        textMessages.set(messageKey, new Map());
        lastTextMessage = messageKey;
      }
      const partKey = (typeof part.id === "string" && part.id) || Symbol("text-fragment");
      textMessages.get(messageKey).set(partKey, part.text);
    }
    const part = event.part;
    if (event.type === "tool_use" && part?.type === "tool" &&
        /^foundry_[a-z0-9_]{1,60}$/.test(part.tool || "") && requiresReconciliation(part.state)) {
      transactionUncertain = true; // sticky even after a later successful read
    }
    if(event.type==="tool_use"&&part?.type==="tool"&&/^foundry_[a-z0-9_]{1,60}$/.test(part.tool||"")&&["completed","error"].includes(part.state?.status)){
      const key=part.callID||part.id||Symbol("tool-call");
      if(trace.has(key)||trace.size<100){
        const summary=summarizeNativeEvent(part.tool,part.state);
        if(summary)evidence.set(key,summary);
        const reportedError=requiresReconciliation(part.state)||part.state.status==="error"||part.state.metadata?.isError===true||/"isError"\s*:\s*true|Rules source unavailable or query rejected/i.test(String(part.state.output||""));
        trace.set(key,{name:part.tool,status:part.state.status,reportedError});
      }else traceTruncated=true;
    }
    if (event.type !== "tool_use" || part?.type !== "tool" ||
        !RULE_TOOLS.includes(part.tool) ||
        part.state?.status !== "completed") continue;
    const output = String(part.state.output || "");
    const isError = part.state.metadata?.isError === true ||
      /"isError"\s*:\s*true|Rules source unavailable or query rejected/i.test(output);
    const call = { name: part.tool, status: "completed", input: part.state.input, isError };
    if (SEARCH_TOOLS.includes(part.tool)) {
      const pages = searchResultPages(output);
      if (pages) call.pages = pages;
    } else {
      const page = readResultPage(output);
      if (page) call.page = page;
    }
    ruleCalls.push(call);
  }
  const lastParts = textMessages.get(lastTextMessage);
  return { sessionID: id, text: lastParts && lastTextAt>lastToolAt ? [...lastParts.values()].join("").trim() : "", ruleCalls, toolTrace: [...trace.values()], traceTruncated, transactionUncertain, evidence:[...evidence.values()], usage:observedStepUsage(stepEvents) };
}
