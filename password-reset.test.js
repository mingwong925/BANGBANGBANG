import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync,rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { once } from "node:events";
import { io } from "socket.io-client";
import { createDatabase } from "./database.js";
import { attachGame } from "./server.js";

test("legacy account credentials and stats survive the schema migration",async t=>{
  const directory = mkdtempSync(join(tmpdir(),"bangbangbang-migration-"));
  const filename = join(directory,"legacy.sqlite");
  const legacy = new DatabaseSync(filename);
  legacy.exec(`CREATE TABLE accounts (
    email TEXT PRIMARY KEY,salt BLOB NOT NULL,hash BLOB NOT NULL,
    games INTEGER NOT NULL DEFAULT 0,wins INTEGER NOT NULL DEFAULT 0
  )`);
  legacy.prepare("INSERT INTO accounts(email,salt,hash,games,wins) VALUES(?,?,?,?,?)")
    .run("legacy@example.invalid",Buffer.alloc(16,1),Buffer.alloc(64,2),12,7);
  legacy.close();

  const db = await createDatabase(filename);
  t.after(async()=>{
    await db.close();
    rmSync(directory,{recursive:true,force:true});
  });
  const account = await db.getAccountByLogin("legacy@example.invalid");
  assert.equal(account.verified_at,0);
  const stats = await db.getStats(account.email);
  assert.deepEqual({games:stats.games,wins:stats.wins},{games:12,wins:7});
  const credentials = await db.getAccount(account.email);
  assert.deepEqual(Buffer.from(credentials.salt),Buffer.alloc(16,1));
  assert.deepEqual(Buffer.from(credentials.hash),Buffer.alloc(64,2));
});

test("password reset tokens are throttled, expire, and can only be used once",async t=>{
  const db = await createDatabase(":memory:");
  t.after(()=>db.close());
  const email = "reset@example.invalid";
  await db.createAccount(email,Buffer.alloc(16,1),Buffer.alloc(64,2));
  const firstToken = Buffer.alloc(32,3);
  assert.equal(await db.createPasswordReset(email,firstToken,5000,1000),true);
  assert.equal(await db.createPasswordReset(email,Buffer.alloc(32,4),60000,2000),false);
  assert.equal(await db.resetPassword(firstToken,Buffer.alloc(16,5),Buffer.alloc(64,6),5001),null);

  const nextToken = Buffer.alloc(32,7);
  assert.equal(await db.createPasswordReset(email,nextToken,120000,62001),true);
  assert.equal(await db.resetPassword(nextToken,Buffer.alloc(16,8),Buffer.alloc(64,9),62002),email);
  assert.equal(await db.resetPassword(nextToken,Buffer.alloc(16,8),Buffer.alloc(64,9),62003),null);
});

test("registration stays unverified until its unique email token is used",async t=>{
  const db = await createDatabase(":memory:");
  t.after(()=>db.close());
  const email = "verify@example.invalid";
  const tokenHash = Buffer.alloc(32,4);
  assert.equal(await db.createPendingAccount(
    email,"player_one",Buffer.alloc(16,1),Buffer.alloc(64,2),tokenHash,5000,1000
  ),true);
  assert.equal((await db.getAccountByLogin("PLAYER_ONE")).verified_at,null);
  assert.equal(await db.createPendingAccount(
    "other@example.invalid","PLAYER_ONE",Buffer.alloc(16),Buffer.alloc(64),
    Buffer.alloc(32,5),6000,2000
  ),false);
  assert.equal(await db.verifyEmail(Buffer.alloc(32,3),2000),null);
  assert.equal(await db.verifyEmail(tokenHash,5001),null);
  assert.equal(await db.verifyEmail(tokenHash,4000),email);
  assert.equal((await db.getAccountByLogin("player_one")).verified_at,4000);
  assert.equal(await db.verifyEmail(tokenHash,4001),null);
});

test("socket password reset emails a one-time link and replaces the account password",{timeout:30000},async t=>{
  const previousEnv = Object.fromEntries(
    ["ALLOWED_ORIGINS","PUBLIC_APP_URL","RESEND_API_KEY","AUTH_EMAIL_FROM"]
      .map(key=>[key,process.env[key]])
  );
  Object.assign(process.env,{
    ALLOWED_ORIGINS:"https://game.example",
    PUBLIC_APP_URL:"https://game.example",
    RESEND_API_KEY:"test-api-key",
    AUTH_EMAIL_FROM:"BANG! BANG! BANG! <reset@example.com>"
  });
  t.after(()=>{
    for (const [key,value] of Object.entries(previousEnv)) {
      if (value===undefined) delete process.env[key];
      else process.env[key]=value;
    }
  });

  const originalFetch = globalThis.fetch;
  const sentEmails = [];
  globalThis.fetch = async (url,options)=>{
    sentEmails.push({url,options,body:JSON.parse(options.body)});
    return new Response(null,{status:200});
  };
  t.after(()=>{ globalThis.fetch=originalFetch; });

  const server = createServer();
  await attachGame(server,":memory:");
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  const client = io(`http://127.0.0.1:${server.address().port}`,{
    path:"/table",forceNew:true,reconnection:false
  });
  t.after(()=>{
    client.disconnect();
    server.close();
  });
  await once(client,"connect");

  const request = (data,type)=>new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{
      client.off("message",handle);
      reject(new Error(`Timed out waiting for ${type}`));
    },5000);
    function handle(message) {
      if (message.type!==type) return;
      if (type==="account" && !message.email) return;
      clearTimeout(timer);
      client.off("message",handle);
      resolve(message);
    }
    client.on("message",handle);
    client.send(data);
  });
  const email = "reset-flow@example.invalid";
  const oldPassword = "old-test-password";
  const newPassword = "new-test-password";
  assert.equal((await request({
    type:"register",email,username:"resetuser",password:oldPassword
  },"registration-pending")).type,"registration-pending");
  const verificationToken=sentEmails[0].body.text.match(/https:\/\/game\.example\/#verify=([A-Za-z0-9_-]{43})/)[1];
  assert.equal((await request({
    type:"verify-email",token:verificationToken
  },"email-verified")).type,"email-verified");
  assert.equal((await request({
    type:"password-reset-request",email:email.toUpperCase()
  },"password-reset-requested")).type,"password-reset-requested");
  const sentEmail=sentEmails[1];
  assert.equal(sentEmail.url,"https://api.resend.com/emails");
  assert.equal(sentEmail.options.headers.Authorization,"Bearer test-api-key");
  assert.deepEqual(sentEmail.body.to,[email]);
  const match=sentEmail.body.text.match(/https:\/\/game\.example\/#reset=([A-Za-z0-9_-]{43})/);
  assert.ok(match);
  const token=match[1];

  assert.equal((await request({
    type:"password-reset-complete",token,password:newPassword
  },"password-reset-complete")).type,"password-reset-complete");
  assert.equal((await request({
    type:"login",identifier:"resetuser",password:oldPassword
  },"error")).message,"帳號或密碼錯誤");
  assert.equal((await request({
    type:"login",identifier:"resetuser",password:newPassword
  },"account")).email,email);
  assert.match((await request({
    type:"password-reset-complete",token,password:"another-password"
  },"error")).message,/無效或已過期/);
});
