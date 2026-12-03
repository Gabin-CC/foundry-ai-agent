import assert from "node:assert/strict";
import { test } from "node:test";
import { sendIdempotentReply } from "../lib/reply-delivery.mjs";
test("lost reply acknowledgement does not create a second whisper", async () => {
  const docs = [];
  const session = { world: { id: "test" }, async doc(action, type, options) {
    if (action === "get") return docs;
    docs.push(options.data[0]);
    throw new Error("connection lost after write");
  } };
  await assert.rejects(sendIdempotentReply(session, "ai", "player", "result", "request"), /connection lost/);
  assert.equal((await sendIdempotentReply(session, "ai", "player", "result", "request")).content, "result");
  assert.equal(docs.length, 1);
});
