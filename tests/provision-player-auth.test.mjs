import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, writeFile, readFile, stat, rm, symlink, chmod } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { provisionPlayerAuth } from "../lib/provision-player-auth.mjs";
const sender="fixturePlayer001", other="fixturePlayer002";
const secret="synthetic-password";
async function fixture(fn){
  const dir=await mkdtemp(join(tmpdir(),"provision-test-"));
  const path=join(dir,"auth.json"), old={[other]:Buffer.from("other:fixture").toString("base64")};
  try {
    await writeFile(path,JSON.stringify(old),{mode:0o600});
    const args={path,sender,username:"Player",password:secret,url:"http://127.0.0.1:8808/mcp"};
    await fn({dir,path,old,args});
  }finally{await rm(dir,{recursive:true,force:true});}
}
test("verifies the exact personal identity, preserves unrelated entries and private ownership",async()=>fixture(async({path,old,args})=>{
  const before=await stat(path);
  const verify=async(url,auth,id)=>{
    assert.equal(id,sender);assert.equal(url,args.url);
    assert.equal(Buffer.from(auth,"base64").toString(),"Player:"+secret);return true;
  };
  const r=await provisionPlayerAuth(args,{verify});
  assert.deepEqual(r,{status:"configured"});
  assert.deepEqual(JSON.parse(await readFile(path,"utf8")),{...old,[sender]:Buffer.from("Player:"+secret).toString("base64")});
  const after=await stat(path);
  assert.equal(after.mode&0o777,0o600);assert.equal(after.uid,before.uid);assert.equal(after.gid,before.gid);
  assert.deepEqual(await provisionPlayerAuth(args,{verify}),{status:"already_configured"});
  await assert.rejects(provisionPlayerAuth({...args,password:"changed"},{verify:async()=>true}),/explicit replacement/);
  assert.equal((await provisionPlayerAuth({...args,password:"changed",replace:true},{verify:async()=>true})).status,"configured");
}));
test("wrong identity, insecure mode, symlink or held lock cannot change existing credentials",async()=>fixture(async({dir,path,old,args})=>{
  await assert.rejects(provisionPlayerAuth(args,{verify:async()=>false}),/verification failed/);
  await chmod(path,0o644);
  await assert.rejects(provisionPlayerAuth(args,{verify:async()=>true}),/mode-0600/);
  await chmod(path,0o600);
  const link=join(dir,"link");await symlink(path,link);
  await assert.rejects(provisionPlayerAuth({...args,path:link},{verify:async()=>true}));
  await writeFile(path+".provision.lock","held",{mode:0o600});
  await assert.rejects(provisionPlayerAuth(args,{verify:async()=>true}),/EEXIST/);
  assert.deepEqual(JSON.parse(await readFile(path,"utf8")),old);
  await assert.rejects(provisionPlayerAuth({...args,url:"http://example.invalid/mcp"},{verify:async()=>true}),/HTTPS/);
}));
