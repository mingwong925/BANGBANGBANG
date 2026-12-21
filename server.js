import { Server } from "socket.io";
import { createHash,randomBytes,randomInt,scrypt,timingSafeEqual } from "node:crypto";
import { OAuth2Client } from "google-auth-library";
import { promisify } from "node:util";
import { createDatabase,STARTING_COINS } from "./database.js";
import { Match } from "./match.js";
import { catalog,rewards } from "./fashion.js";
import { sendPasswordResetEmail,sendVerificationEmail } from "./password-reset-email.js";
import { translate,validLang } from "./i18n.js";

const derive = promisify(scrypt);
const send = (client,data) => {
  if (client?.connected) client.emit("message",data);
};
const error = (client,message) => send(client,{type:"error",message:translate(message,client?.lang)});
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

export async function attachGame(server,filename,{googleAuth:authOverride}={}) {
  const db = await createDatabase(filename);
  const googleClientId = process.env.GOOGLE_CLIENT_ID;
  const googleAuth = authOverride ?? (googleClientId ? new OAuth2Client(googleClientId) : null);
  const owner = c => c.email ?? c.guest;
  async function wallet(c) {
    const row = await db.getWallet(owner(c));
    return row ? {coins:row.coins,owned:JSON.parse(row.owned),equipped:JSON.parse(row.equipped)}
      : {coins:STARTING_COINS,owned:[],equipped:{}};
  }
  async function fashion(c,{type,id}) {
    if (c.room) return error(c,"請先離開房間");
    const data = await wallet(c);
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
    await db.saveWallet(owner(c),data);
    send(c,{type:"wallet",data,action:type});
  }
  const stats = client => client.email ? db.getStats(client.email) : null;
  function readGuestStats(value) {
    if (value===undefined) return {games:0,wins:0};
    if (!value || typeof value!=="object" || !Number.isSafeInteger(value.games) ||
        !Number.isSafeInteger(value.wins) || value.games<0 || value.games>1000000 ||
        value.wins<0 || value.wins>value.games) return null;
    return {games:value.games,wins:value.wins};
  }
  async function finishAccountLogin(client,email,guestStatsInput,displayNameInput) {
    const guestStats = readGuestStats(guestStatsInput);
    if (!guestStats) {
      error(client,"訪客戰績資料無效，請重新載入頁面再登入");
      return null;
    }
    const storedName = await db.getDisplayName(email);
    const proposedName = validDisplayName(displayNameInput) ? displayNameInput.trim() : null;
    const displayName = storedName ?? proposedName;
    const guestKey = randomBytes(24).toString("hex");
    const guestDataMerged = await db.mergeGuestData(client.guest,email,guestStats);
    if (storedName===null && displayName) await db.saveDisplayName(email,displayName);
    client.email = email;
    client.guest = `guest:${guestKey}`;
    const accountWallet = await wallet(client);
    if (displayName) {
      client.profile = {...client.profile,name:displayName,equipped:accountWallet.equipped};
    }
    return {
      email,
      displayName,
      stats:await stats(client),
      wallet:accountWallet,
      guestKey,
      guestDataMerged
    };
  }
  const attempts = new Map();
  const allowedOrigins = new Set((process.env.ALLOWED_ORIGINS || "")
    .split(",").map(origin=>origin.trim()).filter(Boolean));
  function allowAccountAttempt(client) {
    const key = client.address;
    const now = Date.now();
    for (const [ip,item] of attempts) if (item.until<=now) attempts.delete(ip);
    if (!attempts.has(key)) attempts.set(key,{until:now+60000,count:0});
    return ++attempts.get(key).count<=12;
  }
  const validEmail = email => typeof email==="string" && email.length<=254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  const validDisplayName = name => typeof name==="string" && !!name.trim() && name.trim().length<=10;
  const validUsername = username => typeof username==="string" && /^[A-Za-z0-9_]{3,20}$/.test(username);
  function appOrigin() {
    const configuredAppUrl = process.env.PUBLIC_APP_URL || [...allowedOrigins][0];
    if (!configuredAppUrl) throw new Error("PUBLIC_APP_URL is not configured");
    const url = new URL(configuredAppUrl);
    if (url.protocol!=="https:" || !allowedOrigins.has(url.origin))
      throw new Error("PUBLIC_APP_URL must be an allowed HTTPS origin");
    return url.origin;
  }
  async function account(client,{type,identifier,password,guestStats,displayName}) {
    if (client.room || client.busy) return error(client,"請先離開房間");
    if (type==="logout") {
      client.email = null;
      return send(client,{type:"account",email:null,wallet:await wallet(client)});
    }
    if (typeof identifier!=="string" || identifier.trim().length<3 || identifier.trim().length>254 ||
        typeof password!=="string" || password.length<8 || password.length>128)
      return error(client,"請輸入帳號及 8 至 128 字密碼");
    if (!allowAccountAttempt(client)) return error(client,"操作過多，請稍後再試");
    client.busy = true;
    try {
      const row = await db.getAccountByLogin(identifier.trim());
      const salt = row?.salt ?? randomBytes(16);
      const hash = await derive(password,salt,64,{N:32768,maxmem:64*1024*1024});
      if (row && row.verified_at==null) return error(client,"請先確認 Email，再登入。");
      if (!row || !timingSafeEqual(hash,row.hash)) return error(client,"帳號或密碼錯誤");
      const data = await finishAccountLogin(client,row.email,guestStats,displayName);
      if (data) send(client,{type:"account",...data});
    } finally {
      client.busy = false;
    }
  }
  async function updateProfile(client,{name}) {
    if (!client.email) return error(client,"請先登入帳號");
    if (client.room) return error(client,"請先離開房間再修改暱稱");
    if (!validDisplayName(name)) return error(client,"暱稱需為 1 至 10 個字");
    const displayName = name.trim();
    if (!await db.saveDisplayName(client.email,displayName)) return error(client,"儲存暱稱失敗，請重試");
    const equipped = (await wallet(client)).equipped;
    client.profile = {...client.profile,name:displayName,equipped};
    send(client,{type:"profile",name:displayName});
  }

  async function registerAccount(client,{username,email,password}) {
    if (client.room || client.busy) return error(client,"請先離開房間");
    if (typeof username==="string") username = username.trim();
    if (typeof email==="string") email = email.trim();
    if (!validUsername(username) || !validEmail(email) ||
        typeof password!=="string" || password.length<8 || password.length>128)
      return error(client,"帳號需為 3 至 20 位英數字或底線，並輸入有效 Email 和 8 至 128 字密碼");
    if (!allowAccountAttempt(client)) return error(client,"操作過多，請稍後再試");
    const apiKey = process.env.RESEND_API_KEY;
    const from = process.env.AUTH_EMAIL_FROM;
    if (!apiKey || !from) return error(client,"Email 寄送服務尚未設定，暫時不能註冊");
    let origin;
    try {
      origin = appOrigin();
    } catch (err) {
      console.error("Email verification app URL is invalid:",err.message);
      return error(client,"Email 驗證服務尚未正確設定");
    }
    client.busy = true;
    try {
      email = email.toLowerCase();
      const salt = randomBytes(16);
      const hash = await derive(password,salt,64,{N:32768,maxmem:64*1024*1024});
      const token = randomBytes(32).toString("base64url");
      const requestedAt = Date.now();
      const created = await db.createPendingAccount(
        email,username,salt,hash,createHash("sha256").update(token).digest(),
        requestedAt+24*60*60*1000,requestedAt
      );
      if (!created) return error(client,"帳號名稱或 Email 已使用");
      const link = new URL("/",origin);
      link.hash = new URLSearchParams({verify:token}).toString();
      try {
        await sendVerificationEmail({email,url:link.href,apiKey,from,lang:client.lang});
      } catch (err) {
        console.error("Registration verification email failed:",err);
        return error(client,"帳號已建立，但確認信寄送失敗；請稍後重寄確認信");
      }
      send(client,{type:"registration-pending"});
    } finally {
      client.busy = false;
    }
  }

  const rooms = new Map();
  const matchWindow = 10000;
  let queue = null;
  function requestGoogleNonce(client) {
    if (client.room || client.busy) return error(client,"請先離開房間");
    if (!googleClientId || !googleAuth) return error(client,"Google 登入尚未設定");
    if (!allowAccountAttempt(client)) return error(client,"操作過多，請稍後再試");
    client.googleNonce = randomBytes(32).toString("base64url");
    client.googleNonceExpires = Date.now()+5*60*1000;
    send(client,{type:"google-nonce",nonce:client.googleNonce});
  }
  async function googleLogin(client,{nonce,credential,guestStats,displayName}) {
    if (client.room || client.busy) return error(client,"請先離開房間");
    const expectedNonce = client.googleNonce;
    const expiresAt = client.googleNonceExpires;
    client.googleNonce = null;
    client.googleNonceExpires = 0;
    if (!expectedNonce || expectedNonce!==nonce || Date.now()>expiresAt ||
        typeof credential!=="string" || credential.length>8192)
      return error(client,"Google 登入要求已失效，請重試");
    if (!allowAccountAttempt(client)) return error(client,"操作過多，請稍後再試");
    client.busy = true;
    try {
      let payload;
      try {
        const ticket = await googleAuth.verifyIdToken({idToken:credential,audience:googleClientId});
        payload = ticket.getPayload();
      } catch (err) {
        console.error("Google ID token verification failed:",err.name);
        return error(client,"Google 登入驗證失敗，請重試");
      }
      if (payload?.nonce!==nonce || payload.email_verified!==true ||
          !validEmail(payload.email) || typeof payload.sub!=="string")
        return error(client,"Google 帳戶資料無效，請重試");
      const email = payload.email.toLowerCase();
      const linkedEmail = await db.loginWithGoogle(
        email,payload.sub,randomBytes(16),randomBytes(64),Date.now()
      );
      if (!linkedEmail) return error(client,"此 Google 帳戶無法連結，請使用原登入方式");
      const data = await finishAccountLogin(client,linkedEmail,guestStats,displayName);
      if (data) send(client,{type:"account",...data});
    } finally {
      client.busy = false;
    }
  }
  async function requestPasswordReset(client,{email}) {
    if (client.room || client.busy) return error(client,"請先離開房間");
    if (!validEmail(email)) return error(client,"請輸入有效 Email");
    if (!allowAccountAttempt(client)) return error(client,"操作過多，請稍後再試");
    const apiKey = process.env.RESEND_API_KEY;
    const from = process.env.AUTH_EMAIL_FROM;
    if (!apiKey || !from)
      return error(client,"密碼重設服務尚未設定，請稍後再試");
    let origin;
    try {
      origin = appOrigin();
    } catch (err) {
      console.error("Password reset app URL is invalid:",err.message);
      return error(client,"密碼重設服務尚未正確設定");
    }
    client.busy = true;
    try {
      email = email.toLowerCase();
      const token = randomBytes(32).toString("base64url");
      const tokenHash = createHash("sha256").update(token).digest();
      const requestedAt = Date.now();
      let shouldSend;
      try {
        shouldSend = await db.createPasswordReset(
          email,tokenHash,requestedAt+30*60*1000,requestedAt
        );
      } catch (err) {
        console.error("Password reset request failed:",err);
        return error(client,"目前無法處理密碼重設要求，請稍後再試");
      }
      if (shouldSend) {
        const link = new URL("/",origin);
        link.hash = new URLSearchParams({reset:token}).toString();
        try {
          await sendPasswordResetEmail({email,url:link.href,apiKey,from,lang:client.lang});
        } catch (err) {
          console.error("Password reset email delivery failed:",err);
        }
      }
      send(client,{type:"password-reset-requested"});
    } finally {
      client.busy = false;
    }
  }
  async function completePasswordReset(client,{token,password}) {
    if (client.room || client.busy) return error(client,"請先離開房間");
    if (typeof token!=="string" || !/^[A-Za-z0-9_-]{43}$/.test(token) ||
        typeof password!=="string" || password.length<8 || password.length>128)
      return error(client,"重設連結無效或密碼長度不正確");
    if (!allowAccountAttempt(client)) return error(client,"操作過多，請稍後再試");
    client.busy = true;
    try {
      const salt = randomBytes(16);
      const hash = await derive(password,salt,64,{N:32768,maxmem:64*1024*1024});
      const tokenHash = createHash("sha256").update(token).digest();
      const email = await db.resetPassword(tokenHash,salt,hash,Date.now());
      if (!email) return error(client,"重設連結無效或已過期，請重新申請");
      for (const room of new Set([...rooms.values(),...(queue ? [queue] : [])])) {
        if (Array.isArray(room.accounts))
          room.accounts = room.accounts.map(account=>account===email ? null : account);
      }
      for (const session of sockets.sockets.sockets.values()) {
        if (session.email!==email) continue;
        session.email = null;
        wallet(session).then(data=>send(session,{type:"account",email:null,wallet:data}))
          .catch(err=>console.error("Password reset session logout failed:",err));
      }
      send(client,{type:"password-reset-complete"});
    } finally {
      client.busy = false;
    }
  }
  async function requestEmailVerification(client,{email}) {
    if (client.room || client.busy) return error(client,"請先離開房間");
    if (!validEmail(email)) return error(client,"請輸入有效 Email");
    if (!allowAccountAttempt(client)) return error(client,"操作過多，請稍後再試");
    const apiKey = process.env.RESEND_API_KEY;
    const from = process.env.AUTH_EMAIL_FROM;
    if (!apiKey || !from) return error(client,"Email 寄送服務尚未設定，請稍後再試");
    let origin;
    try {
      origin = appOrigin();
    } catch (err) {
      console.error("Email verification app URL is invalid:",err.message);
      return error(client,"Email 驗證服務尚未正確設定");
    }
    client.busy = true;
    try {
      email = email.trim().toLowerCase();
      const token = randomBytes(32).toString("base64url");
      const requestedAt = Date.now();
      let shouldSend;
      try {
        shouldSend = await db.createEmailVerification(
          email,createHash("sha256").update(token).digest(),
          requestedAt+24*60*60*1000,requestedAt
        );
      } catch (err) {
        console.error("Email verification request failed:",err);
        return error(client,"目前無法處理確認信要求，請稍後再試");
      }
      if (shouldSend) {
        const link = new URL("/",origin);
        link.hash = new URLSearchParams({verify:token}).toString();
        try {
          await sendVerificationEmail({email,url:link.href,apiKey,from,lang:client.lang});
        } catch (err) {
          console.error("Verification email delivery failed:",err);
        }
      }
      send(client,{type:"verification-email-requested"});
    } finally {
      client.busy = false;
    }
  }
  async function verifyEmailLink(client,{token}) {
    if (client.room || client.busy) return error(client,"請先離開房間");
    if (typeof token!=="string" || !/^[A-Za-z0-9_-]{43}$/.test(token))
      return error(client,"確認連結無效或已過期，請重新寄送");
    if (!allowAccountAttempt(client)) return error(client,"操作過多，請稍後再試");
    client.busy = true;
    try {
      const email = await db.verifyEmail(
        createHash("sha256").update(token).digest(),Date.now()
      );
      if (!email) return error(client,"確認連結無效或已過期，請重新寄送");
      send(client,{type:"email-verified"});
    } finally {
      client.busy = false;
    }
  }
  function advance(room) {
    next(room).catch(err=>{
      console.error("Game advancement failed:",err);
      room.clients.forEach(client=>error(client,"伺服器暫時無法儲存資料，請稍後再試"));
    });
  }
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
  function roomChat(client,{text}) {
    const room = client.room;
    const reject = message=>send(client,{type:"chat-error",message:translate(message,client.lang)});
    if (!room || !room.clients.includes(client) || !room.game)
      return reject("對局開始後才能聊天");
    if (typeof text!=="string") return reject("聊天訊息格式無效");
    const message = text.trim();
    if (!message) return reject("請先輸入訊息");
    if (message.length>160) return reject("訊息最多 160 個字");
    const now = Date.now();
    if (now-(client.lastChatAt ?? 0)<1000) return reject("發送太快，請稍後再試");
    if (typeof client.profile?.name!=="string") return reject("角色資料無效，無法發送訊息");
    client.lastChatAt = now;
    const packet = {type:"chat",name:client.profile.name,text:message};
    room.clients.forEach(member=>{ if (member) send(member,packet); });
  }
  async function next(room) {
    clearTimeout(room.timer);
    const game = room.game;
    const frame = game.frames.shift();
    const seq = ++room.seq;
    room.waiting = null;
    room.preview = 0;
    if (frame) {
      room.waiting = new Set(room.clients.filter(Boolean));
      room.clients.forEach((c,i)=>send(c,{type:"frame",seq,...frame[i]}));
      room.timer = setTimeout(()=>advance(room),frame[0].kind==="shoot" ? 10000 : 4200);
      return;
    }
    if (game.phase==="ended") {
      const winner = game.players.findIndex(p=>p.alive);
      for (const [i,email] of room.accounts.entries())
        if (email) await db.recordGame(email,Number(i===winner && !!room.clients[i]));
      for (const [i,c] of room.clients.entries()) {
        if (!c) continue;
        const place = i===winner ? 1 : game.players[i].place;
        const earned = rewards[place];
        if (earned) await db.creditWallet(owner(c),earned);
        send(c,{type:"state",seq,state:game.view(i),ms:game.remaining,
          stats:await stats(c),wallet:await wallet(c),earned,place});
      }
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
      advance(room);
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
    advance(room);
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
    } else if (room.waiting?.size===0 || (!room.waiting && room.game.current===index)) advance(room);
  }
  async function receive(c,msg) {
    const {type} = msg;
    if (type==="register") return registerAccount(c,msg);
    if (["login","logout"].includes(type)) return account(c,msg);
    if (type==="google-nonce-request") return requestGoogleNonce(c);
    if (type==="google-login") return googleLogin(c,msg);
    if (type==="password-reset-request") return requestPasswordReset(c,msg);
    if (type==="password-reset-complete") return completePasswordReset(c,msg);
    if (type==="verification-email-request") return requestEmailVerification(c,msg);
    if (type==="verify-email") return verifyEmailLink(c,msg);
    if (type==="leave") return leave(c);
    if (type==="cancel") {
      if (queue && c.room===queue) {
        leave(c);
        send(c,{type:"cancelled"});
      }
      return;
    }
    if (c.busy) return error(c,"登入處理中");
    if (type==="profile-update") return updateProfile(c,msg);
    if (["inventory","buy","equip","unequip"].includes(type)) return fashion(c,msg);
    if (["random","create","join"].includes(type)) {
      if (c.room) return error(c,"已在房間內");
      const {name} = msg;
      if (typeof name!=="string" || !name.trim() || name.length>10) return error(c,"角色資料無效");
      let room = rooms.get(msg.code);
      const [savedName,data] = await Promise.all([
        c.email ? db.getDisplayName(c.email) : null,
        wallet(c)
      ]);
      c.profile = {name:savedName ?? name.trim(),equipped:data.equipped};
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
    if (type==="chat") return roomChat(c,msg);
    if (type==="start" && !room.random && !room.game && room.clients[0]===c && room.clients.every(p=>!p.onResults)) return start(room);
    if (type==="lobby" && !room.random && !room.game) {
      c.onResults = false;
      return lobby(room);
    }
    const game = room.game;
    if (!game || msg.seq!==room.seq) return;
    if (type==="ready") {
      if (room.waiting?.delete(c) && !room.waiting.size) advance(room);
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
    await next(room);
  }

  const sockets = new Server(server,{
    path:"/table",serveClient:false,maxHttpBufferSize:4096,destroyUpgrade:false,
    cors:{
      origin(origin,callback) {
        callback(null,!origin || allowedOrigins.has(origin));
      }
    },
    allowRequest(req,done) {
      const {origin,host} = req.headers;
      done(null,!origin || origin===`http://${host}` || origin===`https://${host}` || allowedOrigins.has(origin));
    }
  });
  sockets.on("connection",c=>{
    c.lang = validLang(c.handshake.auth?.lang);
    c.address = c.handshake.address;
    const key = c.handshake.auth?.guest;
    c.guest = `guest:${typeof key==="string" && /^[0-9a-f]{48}$/.test(key) ? key : randomBytes(24).toString("hex")}`;
    c.on("disconnect",()=>leave(c));
    c.on("error",err=>console.error("Game socket:",err.message));
    c.on("message",async msg=>{
      if (msg && typeof msg.lang==="string") c.lang = validLang(msg.lang);
      if (!msg || typeof msg.type!=="string") return error(c,"訊息格式錯誤");
      try { await receive(c,msg); }
      catch (err) { console.error(err); error(c,"伺服器處理失敗"); }
    });
  });
  server.on("close",()=>{
    if (queue) clearTimeout(queue.timer);
    for (const room of rooms.values()) clearTimeout(room.timer);
    sockets.disconnectSockets(true);
    db.close().catch(err=>console.error("Database close failed:",err));
  });
}
