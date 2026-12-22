import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { io } from "socket.io-client";
import { attachGame } from "./server.js";
import { Match } from "./match.js";
import { catalog } from "./fashion.js";
import { frameDuration } from "./animation-timing.js";

const seats = ["A","B","C"].map(name=>({name}));

test("played card stays centered before returning to the hand",()=>{
  const state = {players:[{alive:true,hand:["play"]}],current:0};
  assert.equal(frameDuration({kind:"play",state}),1205);
  assert.equal(frameDuration({kind:"discard",state}),1205);
});

test("only the viewer sees their cards and peek, until a reroll",()=>{
  const game = new Match(seats);
  game.actor.hand = ["peek","rapid","rapid","reroll"];
  for (let i=0;i<3;i++) assert.ok(game.act({action:"play",index:0}));
  assert.equal(game.view(0).bullet,game.bullet);
  assert.equal(game.view(1).bullet,null);
  assert.deepEqual(game.view(2).players[0].hand,[null]);
  assert.ok(game.act({action:"play",index:0}));
  assert.equal(game.view(0).bullet,null);
  assert.equal(game.shots,3);
});

test("updated deck counts and shuffle redistributes living hands without changing hand sizes",()=>{
  const game = new Match(seats);
  const cards = [...game.deck,...game.players.flatMap(player=>player.hand)].sort();
  assert.equal(cards.length,38);
  assert.deepEqual(Object.fromEntries([...new Set(cards)].map(card=>[
    card,cards.filter(item=>item===card).length
  ])),{
    aim:2,draw:4,peek:2,rapid:4,reroll:6,reverse:6,shuffle:4,skip:6,steal:4
  });

  game.players[0].hand = ["shuffle","peek"];
  game.players[1].hand = ["aim","skip","draw"];
  game.players[2].hand = ["reroll"];
  const handSizes = game.players.map(player=>player.hand.length);
  const remaining = game.players.flatMap(player=>player.hand).filter(card=>card!=="shuffle").sort();
  assert.ok(game.act({action:"play",index:0}));
  assert.deepEqual(game.players.map(player=>player.hand.length),handSizes.map((size,i)=>size-(i===0?1:0)));
  assert.deepEqual(game.players.flatMap(player=>player.hand).sort(),remaining);
  assert.equal(game.frames.at(-1)[0].kind,"shuffle");
  assert.equal(game.phase,"action");
});

test("played cards are absent from the resumed hand state",()=>{
  const game = new Match(seats);
  game.actor.hand = ["peek","skip"];
  assert.ok(game.act({action:"play",index:0}));
  assert.deepEqual(game.view(0).players[0].hand,["skip"]);
});

test("stack survives reversal, hit stops shots and deals with elimination",()=>{
  const game = new Match(seats);
  game.bullet = 1;
  for (const card of ["draw","reverse","draw","aim"]) {
    game.actor.hand = [card];
    assert.ok(game.act({action:"play",index:0}));
  }
  assert.equal(game.act({action:"target",target:2}),false);
  assert.ok(game.act({action:"target",target:1}));
  const shot = game.frames.find(frame=>frame[0].kind==="shoot")[0];
  assert.equal(shot.state.shots,3);
  assert.equal(shot.count,2);
  assert.equal(game.players[1].alive,false);
  assert.equal(game.players[1].place,3);
  assert.equal(game.pending,1);
  assert.equal(game.frames.filter(f=>f[0].kind==="load").length,2);
  game.bullet = game.chamber;
  game.shoot(0);
  assert.equal(game.players[0].place,2);
  assert.equal(game.players[2].alive,true);
});

test("four cards remain playable until end of turn; discarding does not apply a card",()=>{
  const game = new Match(seats);
  game.players[1].hand = ["peek","aim","reverse"];
  game.actor.hand = ["skip"];
  game.act({action:"play",index:0});
  assert.equal(game.actor.hand.length,4);
  assert.equal(game.phase,"action");
  game.bullet = 4;
  game.act({action:"shoot"});
  assert.equal(game.remaining,10000);
  assert.equal(game.phase,"discard");
  assert.equal(game.act({action:"play",index:2}),false);
  game.act({action:"discard",index:2});
  assert.equal(game.current,2);
  assert.equal(game.direction,1);
  assert.equal(game.players[1].hand.length,3);
});

test("guest and account join one room, receive private views, finish with NPC and retain stats",{timeout:60000},async t=>{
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
  let verificationEmail;
  globalThis.fetch = async (url,options)=>{
    verificationEmail = JSON.parse(options.body);
    return new Response(null,{status:200});
  };
  t.after(()=>{ globalThis.fetch=originalFetch; });

  const server = createServer();
  await attachGame(server,":memory:");
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  const clients = seats.slice(0,2).map(()=>io(`http://127.0.0.1:${server.address().port}`,{
    path:"/table",forceNew:true,reconnection:false
  }));
  t.after(()=>{
    for (const c of clients) c.disconnect();
    server.close();
  });
  const [a,b] = clients;
  const request = async (client,data)=>{
    const response = once(client,"message");
    client.send(data);
    return (await response)[0];
  };
  const credentials = {
    username:"sample_player",email:"sample@example.invalid",password:"test-only-password"
  };
  assert.equal((await request(a,{type:"register",...credentials})).type,"registration-pending");
  const verificationToken=verificationEmail.text.match(
    /https:\/\/game\.example\/#verify=([A-Za-z0-9_-]{43})/
  )[1];
  assert.equal((await request(a,{type:"verify-email",token:verificationToken})).type,"email-verified");
  const account = await request(a,{type:"login",identifier:credentials.username,password:credentials.password});
  assert.equal(account.stats.games,0);
  const {code} = await request(a,{type:"create",...seats[0]});
  const joined = once(a,"message");
  const lobby = await request(b,{type:"join",code,...seats[1]});
  await joined;
  assert.equal(lobby.members.length,2);
  assert.equal(lobby.host,false);
  assert.deepEqual(await request(a,{type:"chat",text:"等待中"}),{
    type:"chat-error",message:"對局開始後才能聊天"
  });
  const results = clients.map((client,id)=>new Promise((resolve,reject)=>{
    function handle(msg) {
      try {
        if (msg.type==="start" || msg.type==="chat" || msg.type==="chat-error") return;
        assert.ok(msg.state.players[2].name);
        assert.ok(msg.state.players.every(p=>!("bot" in p) && !("level" in p)));
        assert.ok(msg.state.players[1-id].hand.every(card=>card===null));
        if (msg.type==="frame") client.send({type:"ready",seq:msg.seq});
        else if (msg.state.phase==="ended") {
          client.off("message",handle);
          resolve(msg);
        } else if (msg.state.current===id) {
          client.send({type:"act",seq:msg.seq,action:msg.state.phase==="discard" ? "discard" : "shoot",index:0});
        }
      } catch (err) { reject(err); }
    }
    client.on("message",handle);
  }));
  const starts = clients.map(client=>once(client,"message"));
  a.send({type:"start"});
  assert.deepEqual((await Promise.all(starts)).map(([msg])=>msg.type),["start","start"]);
  const chatFromHost = once(a,"message");
  const chatFromGuest = once(b,"message");
  a.send({type:"chat",text:"大家好"});
  assert.deepEqual((await chatFromHost)[0],{type:"chat",name:"A",text:"大家好"});
  assert.deepEqual((await chatFromGuest)[0],{type:"chat",name:"A",text:"大家好"});
  assert.deepEqual(await request(a,{type:"chat",text:"太快"}),{
    type:"chat-error",message:"發送太快，請稍後再試"
  });
  const [host,guest] = await Promise.all(results);
  assert.equal(host.stats.games,1);
  for (const [i,msg] of [host,guest].entries()) {
    const player = msg.state.players[i];
    assert.equal(msg.place,player.alive ? 1 : player.place);
    assert.equal(msg.wallet.coins,[550,510,500][msg.place-1]);
  }
  assert.equal(guest.stats,null);
  assert.equal(host.state.turn,guest.state.turn);
  assert.equal(host.state.players.filter(p=>p.alive).length,1);
  a.send({type:"leave"});
  await request(a,{type:"logout"});
  const login = await request(a,{type:"login",identifier:credentials.username,password:credentials.password});
  assert.deepEqual(login.stats,host.stats);
  assert.deepEqual(login.wallet,host.wallet);
});

test("random matchmaking starts early, cancels and fills seats with dressed opponents at 10s",{timeout:20000},async t=>{
    const server = createServer();
    await attachGame(server,":memory:");
    server.listen(0,"127.0.0.1");
    await once(server,"listening");
    const clients = seats.map(()=>io(`http://127.0.0.1:${server.address().port}`,{
      path:"/table",forceNew:true,reconnection:false
    }));
    t.after(()=>{
      for (const c of clients) c.disconnect();
      server.close();
    });
    const wait = (c,type)=>new Promise(resolve=>{
      function receive(msg) {
        if (msg.type!==type) return;
        c.off("message",receive);
        resolve(msg);
      }
      c.on("message",receive);
    });
    const join = i=>clients[i].send({type:"random",...seats[i]});
    const first = Date.now();
    const games = clients.map(c=>wait(c,"frame"));
    clients.forEach((_,i)=>join(i));
    const frames = await Promise.all(games);
    assert.ok(Date.now()-first<5000);
    for (const frame of frames) assert.deepEqual(frame.state.players.map(p=>p.name).sort(),["A","B","C"]);
    const load = wait(clients[0],"frame");
    const dealtAt = Date.now();
    clients.slice(0,2).forEach((client,i)=>client.send({type:"ready",seq:frames[i].seq}));
    assert.equal((await load).kind,"load");
    const elapsed = Date.now()-dealtAt;
    assert.ok(elapsed>=950 && elapsed<2000,`Stalled player held the deal for ${elapsed} ms`);
    clients.forEach(c=>c.send({type:"leave"}));
    const [a,b] = clients;
    const queued = wait(a,"queue");
    join(0);
    assert.equal((await queued).count,1);
    const cancelled = wait(a,"cancelled");
    a.send({type:"cancel"});
    await cancelled;
    const start = Date.now();
    const deal = wait(b,"frame");
    join(1);
    const {state} = await deal;
    assert.ok(Date.now()-start>=9950 && Date.now()-start<13000);
    assert.ok(state.players.some(p=>p.name==="B"));
    for (const player of state.players.filter(p=>p.name!=="B")) {
      assert.ok(catalog.some(item=>item.slot==="shirt" && item.id===player.equipped.shirt));
    }
    assert.equal(new Set(state.players.map(p=>p.name)).size,3);
    assert.ok(state.players.every(p=>!("bot" in p) && !("level" in p)));
  });

test("different skill levels choose different cards without peeking at hidden rounds",()=>{
    const game = new Match(seats);
    game.actor.hand = ["skip","aim","peek"];
    assert.deepEqual(game.botAction(0),{action:"shoot"});
    assert.deepEqual(game.botAction(1),{action:"play",index:2});
    game.actor.knows = true;
    game.bullet = game.chamber;
    assert.equal(game.botAction(1).index,0);
    assert.equal(game.botAction(2).index,1);
  });

  test("every fashion item costs at least 300 coins",()=>{
    assert.ok(catalog.length>0);
    assert.ok(catalog.every(item=>item.price>=300));
  });

test("first earns 50, second 10, third 0; purchases persist and equipment is server-owned",{timeout:10000},async t=>{
  const server = createServer();
  await attachGame(server,":memory:");
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  const connect = id=>io(`http://127.0.0.1:${server.address().port}`,{
    path:"/table",auth:{guest:String(id).repeat(48)},forceNew:true,reconnection:false
  });

  const clients = seats.map((_,i)=>connect(i));
  t.after(()=>{
    for (const client of clients) client.disconnect();
    server.close();
  });
  const request = async (client,data)=>{
    const response = once(client,"message");
    client.send(data);
    return (await response)[0];
  };
  const initialWallets = await Promise.all(clients.map(client=>request(client,{type:"inventory"})));
  assert.deepEqual(initialWallets.map(msg=>msg.data.coins),[500,500,500]);
  const host = clients[0];
  const {code,members} = await request(host,{type:"create",...seats[0],hat:1,tint:2,equipped:{skin:"mint"}});
  assert.deepEqual(members[0],{name:"A",equipped:{}});
  for (let i=1;i<3;i++) {
    const updates = clients.slice(0,i).map(c=>once(c,"message"));
    await request(clients[i],{type:"join",code,...seats[i]});
    await Promise.all(updates);
  }
  const results = clients.map((client,id)=>new Promise(resolve=>{
    function handle(msg) {
      if (msg.type==="frame") client.send({type:"ready",seq:msg.seq});
      if (msg.type!=="state") return;
      if (msg.state.phase==="ended") {
        client.off("message",handle);
        resolve(msg);
      } else if (msg.state.current===id) {
        client.send({type:"act",seq:msg.seq,action:msg.state.phase==="discard" ? "discard" : "shoot",index:0});
      }
    }
    client.on("message",handle);
  }));
  host.send({type:"start"});
  const final = await Promise.all(results);
  const winner = final.findIndex((msg,i)=>msg.state.players[i].alive);
  assert.equal(final[winner].earned,50);
  const ranked = [...final].sort((a,b)=>a.place-b.place);
  assert.deepEqual(ranked.map(msg=>msg.earned),[50,10,0]);
  assert.deepEqual(ranked.map(msg=>msg.wallet.coins),[550,510,500]);
  clients.forEach(c=>c.send({type:"leave"}));
  const c = clients[winner];
  const purchase = await request(c,{type:"buy",id:"mint"});
  assert.deepEqual(purchase.data,{coins:250,owned:["mint"],equipped:{skin:"mint"}});
  assert.equal((await request(c,{type:"buy",id:"mint"})).type,"error");
  assert.deepEqual((await request(c,{type:"unequip",id:"mint"})).data,{coins:250,owned:["mint"],equipped:{}});
  assert.deepEqual((await request(c,{type:"equip",id:"mint"})).data,purchase.data);
  assert.equal((await request(c,{type:"equip",id:"honey"})).type,"error");
  c.disconnect();
  const again = connect(winner);
  clients.push(again);
  assert.deepEqual((await request(again,{type:"inventory"})).data,purchase.data);
  const lobby = await request(again,{type:"create",...seats[winner],equipped:{shirt:"denim"}});
  assert.deepEqual(lobby.members[0].equipped,{skin:"mint"});
});

test("Socket.IO accepts configured frontend origins and rejects other origins",{timeout:10000},async t=>{
  const previous = process.env.ALLOWED_ORIGINS;
  process.env.ALLOWED_ORIGINS = "https://game.example";
  const server = createServer();
  await attachGame(server,":memory:");
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  const url = `http://127.0.0.1:${server.address().port}`;
  const client = origin=>io(url,{
    path:"/table",transports:["websocket"],extraHeaders:{Origin:origin},
    forceNew:true,reconnection:false
  });
  const allowed = client("https://game.example");
  const rejected = client("https://other.example");
  t.after(async()=>{
    allowed.disconnect();
    rejected.disconnect();
    await new Promise(resolve=>server.close(resolve));
    if (previous===undefined) delete process.env.ALLOWED_ORIGINS;
    else process.env.ALLOWED_ORIGINS = previous;
  });
  const connected = once(allowed,"connect");
  const denied = once(rejected,"connect_error");
  await connected;
  const [failure] = await denied;
  assert.ok(failure);
  assert.equal(allowed.connected,true);
});
