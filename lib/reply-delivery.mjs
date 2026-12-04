import { createHash } from "node:crypto";
import { safeWhisperReceipt } from "./whisper-receipt.mjs";
export async function sendIdempotentReply(session, aiId, toId, html, requestId, receipt) {
  if (typeof requestId !== "string" || !requestId) throw new Error("Reply requires a request ID");
  const id = createHash("sha256").update(JSON.stringify([session.world?.id, aiId, toId, requestId])).digest("hex").slice(0, 16);
  const userId = value => typeof value === "string" ? value : value?._id ?? value?.id;
  const marker = doc => (userId(doc.author) === aiId || userId(doc.user) === aiId) &&
    Array.isArray(doc.whisper) && doc.whisper.length === 1 && userId(doc.whisper[0]) === toId &&
    doc.flags?.["foundry-ai-agent"]?.requestId === requestId;
  const existing = (await session.doc("get", "ChatMessage", { query: {} })).find(doc => doc._id === id || marker(doc));
  if (existing) {
    if (!marker(existing)) throw new Error("Reply ID collision");
    return existing;
  }
  const created = await session.doc("create", "ChatMessage", {
    data: [{ _id: id, author: aiId, content: String(html).trim(), speaker: { alias: "AI" },
      whisper: [toId], flags: { "foundry-ai-agent": { requestId, ...(receipt?{receipt:safeWhisperReceipt(receipt)}:{}) } } }],
    keepId: true, modifiedTime: Date.now()
  });
  const doc = created?.[0];
  if (!doc || !marker(doc)) throw new Error("Reply delivery could not be verified");
  return doc;
}
