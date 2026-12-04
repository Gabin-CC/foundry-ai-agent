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

test("reply marker accepts Foundry object-shaped author and whisper identity", async () => {
  const docs = [{ _id: "other", author: { _id: "ai" }, whisper: [{ id: "player" }],
    flags: { "foundry-ai-agent": { requestId: "request" } }, content: "already sent" }];
  const session = { world: { id: "test" }, async doc(action) {
    assert.equal(action, "get"); return docs;
  } };
  assert.equal((await sendIdempotentReply(session, "ai", "player", "result", "request")).content, "already sent");
});

test("private reply stores only allowlisted receipt fields",async()=>{
  const docs=[];
  const session={world:{id:"test"},async doc(action,type,opts){if(action==="get")return docs;docs.push(opts.data[0]);return docs;}};
  const result=await sendIdempotentReply(session,"ai","player","<p>answer</p>","request",{status:"completed",toolTrace:[{name:"foundry_actor_sheet",status:"completed",reportedError:false,input:"secret",output:"private"}],prompt:"secret"});
  assert.deepEqual(result.flags["foundry-ai-agent"].receipt,{status:"completed",toolTrace:[{name:"foundry_actor_sheet",status:"completed",reportedError:false}],traceTruncated:false});
  assert.deepEqual(result.whisper,["player"]);
  assert.ok(!JSON.stringify(result.flags).includes("secret"));
});
