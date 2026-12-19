import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { io } from "socket.io-client";
import { createDatabase } from "./database.js";
import { attachGame } from "./server.js";

test("Google identities create accounts or link verified accounts without replacing credentials",async t=>{
  const db = await createDatabase(":memory:");
  t.after(()=>db.close());
  const email = "cowboy@example.invalid";
  const originalSalt = Buffer.alloc(16,1);
  const originalHash = Buffer.alloc(64,2);
  const now = 1000;
  assert.equal(await db.loginWithGoogle(email,"google-subject",originalSalt,originalHash,now),email);
  const created = await db.getAccountByLogin(email);
  assert.deepEqual([...created.salt],[...originalSalt]);
  assert.deepEqual([...created.hash],[...originalHash]);
  assert.equal(created.verified_at,now);
  assert.equal(await db.loginWithGoogle("changed@example.invalid","google-subject",
    Buffer.alloc(16,3),Buffer.alloc(64,4),now+1),email);

  const linkedEmail = "legacy@example.invalid";
  await db.createAccount(linkedEmail,originalSalt,originalHash);
  assert.equal(await db.loginWithGoogle(linkedEmail,"legacy-google-subject",
    Buffer.alloc(16,3),Buffer.alloc(64,4),now+2),linkedEmail);
  const linked = await db.getAccount(linkedEmail);
  assert.deepEqual([...linked.salt],[...originalSalt]);
  assert.deepEqual([...linked.hash],[...originalHash]);

  assert.equal(await db.loginWithGoogle(linkedEmail,"different-subject",
    Buffer.alloc(16,3),Buffer.alloc(64,4),now+3),null);
  assert.equal(await db.loginWithGoogle("new@example.invalid","new-subject",
    Buffer.alloc(16,3),Buffer.alloc(64,4),now+4),"new@example.invalid");
});

test("Google socket sign-in creates accounts without email delivery and requires fresh verified nonces",{timeout:30000},async t=>{
  const keys = ["GOOGLE_CLIENT_ID","ALLOWED_ORIGINS","PUBLIC_APP_URL","RESEND_API_KEY","AUTH_EMAIL_FROM"];
  const previousEnv = Object.fromEntries(keys.map(key=>[key,process.env[key]]));
  Object.assign(process.env,{
    GOOGLE_CLIENT_ID:"test-google-client-id",
    ALLOWED_ORIGINS:"https://game.example",
    PUBLIC_APP_URL:"https://game.example"
  });
  delete process.env.RESEND_API_KEY;
  delete process.env.AUTH_EMAIL_FROM;
  t.after(()=>{
    for (const [key,value] of Object.entries(previousEnv)) {
      if (value===undefined) delete process.env[key];
      else process.env[key]=value;
    }
  });
  const payload = {
    email:"google-user@example.invalid",
    email_verified:true,
    sub:"google-user-subject",
    nonce:""
  };
  const googleAuth = {
    async verifyIdToken({idToken,audience}) {
      assert.equal(idToken,"test-id-token");
      assert.equal(audience,"test-google-client-id");
      return {getPayload:()=>({...payload})};
    }
  };
  const server = createServer();
  await attachGame(server,":memory:",{googleAuth});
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

  const nonce = (await request({type:"google-nonce-request"},"google-nonce")).nonce;
  payload.nonce = nonce;
  const account = await request({
    type:"google-login",nonce,credential:"test-id-token"
  },"account");
  assert.equal(account.email,payload.email);
  assert.deepEqual(account.stats,{games:0,wins:0});
  assert.ok(account.wallet);

  assert.match((await request({
    type:"google-login",nonce,credential:"test-id-token"
  },"error")).message,/已失效/);
  const nextNonce = (await request({type:"google-nonce-request"},"google-nonce")).nonce;
  payload.nonce = nextNonce;
  payload.email_verified = false;
  assert.match((await request({
    type:"google-login",nonce:nextNonce,credential:"test-id-token"
  },"error")).message,/資料無效/);
});
