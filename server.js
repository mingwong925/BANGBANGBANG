import { Server } from "socket.io";
import { DatabaseSync } from "node:sqlite";
import { randomBytes,randomInt,scrypt,timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { homedir } from "node:os";
import { join } from "node:path";
import { Match } from "./match.js";
import { catalog,rewards } from "./fashion.js";

const derive = promisify(scrypt);
const send = (client,data) => {
  if (client?.connected) client.emit("message",data);
};
const error = (client,message) => send(client,{type:"error",message});
const nicknames = ["薄荷汽水","追風仔","橙皮糖","麥田夜貓","黑糖波波","奶茶少冰","鹿仔","小熊餅","阿霧","流星雨","路過的貓","早晨咖啡","小栗子","砂糖","風鈴","木棉","Sunny","Mocha","Kiki","Toby","Seven","Hana","Jasper","Maple"];
function bot(names) {
  const pool = nicknames.filter(name=>!names.has(name));
  const name = pool[randomInt(pool.length)];
  names.add(name);
  const equipped = {};
  for (const slot of ["shirt","hat","scarf","glasses","skin"]) {
    if (slot!=="shirt" && randomInt(3)!==0) continue;
    const options = catalog.filter(item=>item.slot===slot);
    equipped[slot] = options[randomInt(options.length)].id;
  }
  return {name,equipped};
}

export function attachGame(server,filename=join(homedir(),".bangbangbang.sqlite")) {
  const db = new DatabaseSync(filename);
  db.exec(`CREATE TABLE IF NOT EXISTS accounts (
    email TEXT PRIMARY KEY, salt BLOB NOT NULL, hash BLOB NOT NULL,
    games INTEGER DEFAULT 0, wins INTEGER DEFAULT 0)`);
  db.exec(`CREATE TABLE IF NOT EXISTS wallets (
    owner TEXT PRIMARY KEY, coins INTEGER NOT NULL DEFAULT 0 CHECK(coins>=0),
    owned TEXT NOT NULL DEFAULT '[]', equipped TEXT NOT NULL DEFAULT '{}')`);
  const owner = c => c.email ?? c.guest;
  function wallet(c) {
    const row = db.prepare("SELECT coins,owned,equipped FROM wallets WHERE owner=?").get(owner(c));
    return row ? {coins:row.coins,owned:JSON.parse(row.owned),equipped:JSON.parse(row.equipped)}
      : {coins:0,owned:[],equipped:{}};
  }
  function fashion(c,{type,id}) {
    if (c.room) return error(c,"請先離開房間");
    const data = wallet(c);
    if (type==="inventory") return send(c,{type:"wallet",data});
    const item = catalog.find(entry=>entry.id===id);
    if (!item) return error(c,"找不到時裝");
    const owned = data.owned.includes(id);
    if (type==="buy") {
      if (owned) return error(c,"已經擁有這件時裝");
      if (data.coins<item.price) return error(c,"金幣不足");
      data.coins -= item.price;
      data.owned.push(id);
    } else if (!owned) return error(c,"尚未擁有這件時裝");
    if (type==="unequip") delete data.equipped[item.slot];
    else data.equipped[item.slot] = id;
    db.prepare(`INSERT OR REPLACE INTO wallets(owner,coins,owned,equipped) VALUES(?,?,?,?)`)
      .run(owner(c),data.coins,JSON.stringify(data.owned),JSON.stringify(data.equipped));
    send(c,{type:"wallet",data,action:type});
  }
  const stats = client => client.email ?
    db.prepare("SELECT games,wins FROM accounts WHERE email=?").get(client.email) : null;
  const attempts = new Map();
  async function account(client,{type,email,password}) {
    if (client.room || client.busy) return error(client,"請先離開房間");
    if (type==="logout") {
      client.email = null;
      return send(client,{type:"account",email:null,wallet:wallet(client)});
    }
    if (typeof email!=="string" || email.length>254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
        typeof password!=="string" || password.length<8 || password.length>128)
      return error(client,"請輸入有效 Email 及 8 至 128 字密碼");
    const key = client.address;
    const now = Date.now();
    for (const [ip,item] of attempts) if (item.until<=now) attempts.delete(ip);
    if (!attempts.has(key)) attempts.set(key,{until:now+60000,count:0});
    if (++attempts.get(key).count>12) return error(client,"操作過多，請稍後再試");
    client.busy = true;
    try {
      email = email.toLowerCase();
      const row = db.prepare("SELECT salt,hash FROM accounts WHERE email=?").get(email);
      const salt = row?.salt ?? randomBytes(16);
      const hash = await derive(password,salt,64,{N:32768,maxmem:64*1024*1024});
      if (type==="register") {
        const result = db.prepare("INSERT OR IGNORE INTO accounts(email,salt,hash) VALUES(?,?,?)").run(email,salt,hash);
        if (!result.changes) return error(client,"此 Email 已註冊");
      } else if (!row || !timingSafeEqual(hash,row.hash)) return error(client,"Email 或密碼錯誤");
      client.email = email;
      send(client,{type:"account",email,stats:stats(client),wallet:wallet(client)});
    } finally {
      client.busy = false;
    }
  }

  const rooms = new Map();
  const matchWindow = 10000;
  let queue = null;
  function matchmake(room) {
    if (room.clients.length===3 || Date.now()>=room.until) return start(room);
    for (const client of room.clients)
      send(client,{type:"queue",ms:room.until-Date.now(),count:room.clients.length});
  }
  function lobby(room) {
    const members = room.clients.map(c=>c.profile);
    room.clients.forEach((c,i)=>{
      if (!c.onResults) send(c,{type:"lobby",code:room.code,members,host:i===0,
        ready:room.clients.every(member=>!member.onResults)});
    });
  }
  function next(room) {
    clearTimeout(room.timer);
    const game = room.game;
    const frame = game.frames.shift();
    const seq = ++room.seq;
    room.waiting = null;
    room.preview = 0;
    if (frame) {
      room.waiting = new Set(room.clients.filter(Boolean));
      room.clients.forEach((c,i)=>send(c,{type:"frame",seq,...frame[i]}));
      room.timer = setTimeout(()=>next(room),frame[0].kind==="shoot" ? 10000 : 4200);
      return;
    }
    if (game.phase==="ended") {
      const winner = game.players.findIndex(p=>p.alive);
      const save = db.prepare("UPDATE accounts SET games=games+1,wins=wins+? WHERE email=?");
      room.accounts.forEach((email,i)=>{ if (email) save.run(Number(i===winner && !!room.clients[i]),email); });
      const credit = db.prepare(`INSERT INTO wallets(owner,coins) VALUES(?,?)
        ON CONFLICT(owner) DO UPDATE SET coins=coins+excluded.coins`);
      room.clients.forEach((c,i)=>{
        if (!c) return;
        const place = i===winner ? 1 : game.players[i].place;
        const earned = rewards[place];
        if (earned) credit.run(owner(c),earned);
        send(c,{type:"state",seq,state:game.view(i),ms:game.remaining,stats:stats(c),
          wallet:wallet(c),earned,place});
      });
      room.game = null;
      room.clients = room.clients.filter(Boolean);
      for (const c of room.clients) c.onResults = true;
      return;
    }
    room.started = Date.now();
    room.clients.forEach((c,i)=>{
      if (c) send(c,{type:"state",seq,state:game.view(i),ms:game.remaining,stats:null,earned:0});
    });
    const cpu = !room.clients[game.current];
    room.timer = setTimeout(()=>{
      const action = cpu ? game.botAction(room.levels[game.current]) : game.phase==="discard" ?
        {action:"discard",index:room.preview} : {action:"shoot"};
      if (!cpu && game.phase==="target") {
        game.phase = "action";
        game.targeting = null;
      }
      game.act(action);
      next(room);
    },cpu ? randomInt(750,2151) : game.remaining);
  }
  function start(room) {
    clearTimeout(room.timer);
    if (room===queue) {
      queue = null;
      while (room.clients.length<3) room.clients.push(null);
      for (let i=2;i>0;i--) {
        const j = randomInt(i+1);
        [room.clients[i],room.clients[j]] = [room.clients[j],room.clients[i]];
      }
    }
    room.accounts = room.clients.map(c=>c?.email);
    const names = new Set(room.clients.filter(Boolean).map(c=>c.profile.name));
    const seats = [0,1,2].map(i=>room.clients[i]?.profile ?? bot(names));
    const levels = [0,1,2];
    room.levels = seats.map(()=>levels.splice(randomInt(levels.length),1)[0]);
    room.game = new Match(seats);
    room.clients.forEach((c,id)=>send(c,{type:"start",id,random:room.random}));
    next(room);
  }
  function leave(c) {
    const room = c.room;
    if (!room) return;
    c.room = null;
    c.onResults = false;
    const index = room.clients.indexOf(c);
    if (room.game) {
      room.clients[index] = null;
      room.waiting?.delete(c);
    } else room.clients.splice(index,1);
    if (!room.clients.some(Boolean)) {
      clearTimeout(room.timer);
      if (room===queue) queue = null;
      rooms.delete(room.code);
    } else if (room===queue) matchmake(room);
    else if (!room.game) {
      if (!room.random) lobby(room);
    } else if (room.waiting?.size===0 || (!room.waiting && room.game.current===index)) next(room);
  }
  function receive(c,msg) {
    const {type} = msg;
    if (["login","register","logout"].includes(type)) return account(c,msg);
    if (type==="leave") return leave(c);
    if (type==="cancel") {
      if (queue && c.room===queue) {
        leave(c);
        send(c,{type:"cancelled"});
      }
      return;
    }
    if (c.busy) return error(c,"登入處理中");
    if (["inventory","buy","equip","unequip"].includes(type)) return fashion(c,msg);
    if (["random","create","join"].includes(type)) {
      if (c.room) return error(c,"已在房間內");
      const {name} = msg;
      if (typeof name!=="string" || !name.trim() || name.length>10) return error(c,"角色資料無效");
      let room = rooms.get(msg.code);
      c.profile = {name:name.trim(),equipped:wallet(c).equipped};
      if (type==="random") {
        if (queue && Date.now()>=queue.until) start(queue);
        if (!queue) {
          const pending = {random:true,clients:[],seq:0,until:Date.now()+matchWindow};
          pending.timer = setTimeout(()=>start(pending),matchWindow);
          queue = pending;
        }
        if (queue.clients.some(p=>owner(p)===owner(c))) return error(c,"同一玩家不能重複配對");
        c.room = queue;
        queue.clients.push(c);
        return matchmake(queue);
      }
      if (type==="join") {
        if (!room) return error(c,"找不到房間");
        if (room.game || room.clients.length>=3) return error(c,"房間已滿或已開局");
        if (room.clients.some(p=>owner(p)===owner(c))) return error(c,"同一玩家不能重複入座");
      } else {
        let code;
        do code = String(randomInt(100000,1000000)); while (rooms.has(code));
        room = {code,clients:[],random:false,seq:0};
        rooms.set(code,room);
      }
      c.room = room;
      room.clients.push(c);
      return lobby(room);
    }
    const room = c.room;
    if (!room) return error(c,"請先加入房間");
    if (type==="start" && !room.random && !room.game && room.clients[0]===c && room.clients.every(p=>!p.onResults)) return start(room);
    if (type==="lobby" && !room.random && !room.game) {
      c.onResults = false;
      return lobby(room);
    }
    const game = room.game;
    if (!game || msg.seq!==room.seq) return;
    if (type==="ready") {
      if (room.waiting?.delete(c) && !room.waiting.size) next(room);
      return;
    }
    if (room.waiting || room.clients[game.current]!==c) return;
    if (type==="preview" && game.phase==="discard") {
      room.preview = Number.isInteger(msg.index) && game.actor.hand[msg.index] ? msg.index : 0;
      return;
    }
    const remaining = game.remaining-(Date.now()-room.started);
    if (remaining<=0) return;
    const turn = game.turn;
    const phase = game.phase;
    if (type!=="act" || !game.act(msg)) return error(c,"此操作無效");
    if (game.turn===turn && (game.phase===phase || game.phase==="target" || game.phase==="action")) game.remaining = remaining;
    next(room);
  }

  const sockets = new Server(server,{
    path:"/table",serveClient:false,maxHttpBufferSize:4096,destroyUpgrade:false,
    allowRequest(req,done) {
      const {origin,host} = req.headers;
      done(null,!origin || origin===`http://${host}` || origin===`https://${host}`);
    }
  });
  sockets.on("connection",c=>{
    c.address = c.handshake.address;
    const key = c.handshake.auth?.guest;
    c.guest = `guest:${typeof key==="string" && /^[0-9a-f]{48}$/.test(key) ? key : randomBytes(24).toString("hex")}`;
    c.on("disconnect",()=>leave(c));
    c.on("error",err=>console.error("Game socket:",err.message));
    c.on("message",async msg=>{
      if (!msg || typeof msg.type!=="string") return error(c,"訊息格式錯誤");
      try { await receive(c,msg); }
      catch (err) { console.error(err); error(c,"伺服器處理失敗"); }
    });
  });
  server.on("close",()=>{
    if (queue) clearTimeout(queue.timer);
    for (const room of rooms.values()) clearTimeout(room.timer);
    sockets.disconnectSockets(true);
    db.close();
  });
}
