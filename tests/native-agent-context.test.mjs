import {test} from "node:test";
import assert from "node:assert/strict";
import {measureContext,size} from "../scripts/measure-native-agent-context.mjs";
test("static sizes distinguish UTF-8 bytes from code points",()=>{
  assert.deepEqual(size("é🧙"),{utf8Bytes:6,characters:2});
});
test("measure discovery without emitting payload",()=>{
  const tool={name:"test",description:"private description",inputSchema:{type:"object"}};
  const r=measureContext("private prompt",{agents:{gm:{}}},{tools:[tool]});
  assert.equal(r.discovery.count,1);
  assert.equal(r.roles,1);
  assert.ok(!JSON.stringify(r).includes("private"));
  assert.throws(()=>measureContext("",{},[tool,tool]),/Duplicate/);
  assert.throws(()=>measureContext("",{},[{name:"x"}]),/tools\/list/);
});
