import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { io } from "socket.io-client";
import { createDatabase } from "./database.js";
import { attachGame } from "./server.js";

test("Google identities link verified accounts without replacing credentials or creating accounts",async t=>{
  const db = await createDatabase(":memory:");
  t.after(()=>db.close());
  const email = "cowboy@example.invalid";
  const originalSalt = Buffer.alloc(16,1);
  const originalHash = Buffer.alloc(64,2);
  await db.createAccount(email,originalSalt,originalHash);
  assert.equal(await db.loginWithGoogle(email,"google-subject"),email);
  const account = await db.getAccount(email);
  assert.deepEqual([...account.salt],[...originalSalt]);
  assert.deepEqual([...account.hash],[...originalHash]);
  assert.equal(await db.loginWithGoogle("changed@example.invalid","google-subject"),
    email);
  assert.equal(await db.loginWithGoogle(email,"different-subject"),null);
  assert.equal(await db.loginWithGoogle("new@example.invalid","new-subject"),null);
  assert.equal(await db.getAccount("new@example.invalid"),undefined);
});

test("Google socket login requires a fresh nonce and verified email",{timeout:30000},async t=>{
  const keys = ["GOOGLE_CLIENT_ID","ALLOWED_ORIGINS","PUBLIC_APP_URL","RESEND_API_KEY","AUTH_EMAIL_FROM"];
  const previousEnv = Object.fromEntries(keys.map(key=>[key,process.env[key]]));
  Object.assign(process.env,{
    GOOGLE_CLIENT_ID:"test-google-client-id",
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
  let verificationEmail;
  globalThis.fetch = async (url,options)=>{
    verificationEmail=JSON.parse(options.body);
    return new Response(null,{status:200});
  };
  t.after(()=>{ globalThis.fetch=originalFetch; });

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
  const email = payload.email;
  const password = "original-test-password";
  assert.equal((await request({
    type:"register",username:"google_user",email,password
  },"registration-pending")).type,"registration-pending");
  const verificationToken=verificationEmail.text.match(
    /https:\/\/game\.example\/#verify=([A-Za-z0-9_-]{43})/
  )[1];
  const pendingNonce = (await request({type:"google-nonce-request"},"google-nonce")).nonce;
  payload.nonce = pendingNonce;
  assert.match((await request({
    type:"google-login",nonce:pendingNonce,credential:"test-id-token"
  },"error")).message,/無法連結/);
  assert.equal((await request({
    type:"verify-email",token:verificationToken
  },"email-verified")).type,"email-verified");
  const nonce = (await request({type:"google-nonce-request"},"google-nonce")).nonce;
  payload.nonce = nonce;
  assert.equal((await request({
    type:"google-login",nonce,credential:"test-id-token"
  },"account")).email,email);
  assert.equal((await request({
    type:"login",identifier:"google_user",password
  },"account")).email,email);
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
