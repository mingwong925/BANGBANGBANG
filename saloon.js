import { catalog,categories } from "./fashion.js";
import { getLanguage,setLanguage,t } from "./i18n.js";

const $ = id => document.getElementById(id);

export function saloon(scene,send) {
  const googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;
  const savedName = JSON.parse(localStorage.getItem("cowboy") || "null")?.name;
  const generatedName = /^(?:牛仔|Cowboy|カウボーイ)(\d+)$/.exec(savedName ?? "");
  const profile = {name:generatedName ? `${t("牛仔")}${generatedName[1]}` :
    savedName ?? `${t("牛仔")}${Math.floor(Math.random()*900+100)}`};
  localStorage.setItem("cowboy",JSON.stringify(profile));
  const guest = JSON.parse(localStorage.getItem("guestStats") || '{"wins":0,"games":0}');
  const hash = new URLSearchParams(location.hash.slice(1));
  let resetToken = hash.get("reset");
  if (!/^[A-Za-z0-9_-]{43}$/.test(resetToken ?? "")) resetToken = null;
  let emailVerificationToken = hash.get("verify");
  if (!/^[A-Za-z0-9_-]{43}$/.test(emailVerificationToken ?? "")) emailVerificationToken = null;
  let authMode = resetToken ? "reset-complete" : emailVerificationToken ? "verify-email" : "login";
  let account = null;
  let room = "";
  let noticeTimer;
  let queueTimer;
  let sound = true;
  let wallet = {coins:0,owned:[],equipped:{}};
  let view = "home",slot = "all",selection;
  const turn = $("turn-model");
  let angle = 0, lastX;
  function rotate(degrees) {
    angle = (degrees%360+360)%360;
    turn.setAttribute("aria-valuenow",Math.round(angle));
    scene.rotateModel(angle*Math.PI/180);
  }
  turn.onpointerdown = e=>{
    if (!e.isPrimary) return;
    turn.setPointerCapture(e.pointerId);
    lastX = e.clientX;
  };
  turn.onpointermove = e=>{
    if (!turn.hasPointerCapture(e.pointerId)) return;
    rotate(angle+(e.clientX-lastX)*360/turn.clientWidth);
    lastX = e.clientX;
  };
  turn.onkeydown = e=>{
    if (e.key==="ArrowLeft" || e.key==="ArrowRight") {
      e.preventDefault();
      rotate(angle+(e.key==="ArrowLeft" ? -15 : 15));
    }
  };
  function updateWallet(data) {
    wallet = data;
    $("coins").textContent = wallet.coins;
  }
  function displayItems(preview=view==="shop") {
    const shop = view==="shop";
    const items = catalog.filter(item=>(slot==="all" || item.slot===slot) && (shop || wallet.owned.includes(item.id)));
    const worn = entry=>wallet.equipped[entry.slot]===entry.id;
    const item = items.find(entry=>entry.id===selection) ?? items.find(worn) ?? items[0];
    selection = item?.id;
    $("filters").replaceChildren(...Object.entries({all:"全部",...categories}).map(([key,title])=>{
      const button = document.createElement("button");
      button.textContent = t(title);
      button.setAttribute("aria-pressed",key===slot);
      button.onclick = ()=>{ slot = key; selection = null; displayItems(); $("items").scrollTop = 0; };
      return button;
    }));
    const scroll = $("items").scrollTop;
    $("items").classList.toggle("empty",!item);
    $("items").replaceChildren(...items.map(entry=>{
      const button = document.createElement("button");
      button.setAttribute("aria-pressed",entry===item);
      const note = t(worn(entry) ? "✓ 穿戴中" :
        wallet.owned.includes(entry.id) ? "已擁有" : `★ ${entry.price}`);
      button.setAttribute("aria-label",`${t(entry.name)} ${note}`);
      const image = new Image();
      image.alt = "";
      image.src = scene.thumbnail(entry);
      const tag = document.createElement("small");
      tag.textContent = note;
      button.append(image,tag);
      button.onclick = ()=>{ selection=entry.id; displayItems(true); };
      return button;
    }));
    $("items").scrollTop = scroll;
    const equipped = {...wallet.equipped};
    if (item && preview) equipped[item.slot] = item.id;
    scene.home({...profile,equipped},true);
    if (!item) {
      $("items").textContent = t("尚未擁有 {category}",{category:t(categories[slot] ?? "時裝")});
      $("price").textContent = "";
      $("purchase").disabled = false;
      $("purchase").textContent = t("去逛逛");
      $("purchase").onclick = ()=>page("shop");
      return;
    }
    const action = worn(item) ? "unequip" :
      wallet.owned.includes(item.id) ? "equip" : "buy";
    const short = action==="buy" && wallet.coins<item.price;
    $("price").textContent = t(item.name);
    if (action==="buy") {
      const cost = document.createElement("small");
      cost.textContent = short ? t("還差 {coins} 金幣",{coins:item.price-wallet.coins}) : `★ ${item.price}`;
      $("price").append(cost);
    }
    $("purchase").textContent = t({buy:"購買並穿戴",equip:"穿戴",unequip:"卸下"}[action]);
    $("purchase").disabled = short;
    $("purchase").onclick = ()=>send({type:action,id:item.id});
  }
  function notify(message) {
    clearTimeout(noticeTimer);
    $("notice").textContent = t(message);
    noticeTimer = setTimeout(()=>$("notice").textContent="",5000);
  }
  function volume() {
    const effects = $("effects-volume").valueAsNumber;
    const music = $("music-volume").valueAsNumber;
    $("effects-percent").value = `${effects}%`;
    $("music-percent").value = `${music}%`;
    scene.setVolume(effects/100,music/100);
  }
  function settings() {
    const reduce = $("gentle").checked;
    document.body.classList.toggle("gentle",reduce);
    scene.settings(Number($("quality").value),reduce);
    if (sound!==$("sounds").checked) sound = scene.toggleSound();
    $("sound").textContent = t(sound ? "音效：開" : "音效：關");
    const music = $("music").checked;
    volume();
    scene.setMusic(music);
    $("music-toggle").textContent = t(music ? "音樂：開" : "音樂：關");
    localStorage.setItem("options",JSON.stringify({sound,music,quality:$("quality").value,reduce,
      effectsVolume:$("effects-volume").valueAsNumber,musicVolume:$("music-volume").valueAsNumber}));
  }
  const saved = JSON.parse(localStorage.getItem("options") || "{}");
  $("sounds").checked = saved.sound ?? true;
  $("music").checked = saved.music ?? true;
  $("effects-volume").value = saved.effectsVolume ?? 100;
  $("music-volume").value = saved.musicVolume ?? 100;
  $("effects-volume").oninput = $("music-volume").oninput = volume;
  $("gentle").checked = saved.reduce ?? false;
  $("quality").value = saved.quality ?? "2";
  $("language").value = getLanguage();
  $("language").onchange = ()=>{
    setLanguage($("language").value);
    if (generatedName) {
      profile.name = `${t("牛仔")}${generatedName[1]}`;
      localStorage.setItem("cowboy",JSON.stringify(profile));
    }
    page(view);
  };
  $("options").onchange = settings;
  $("sound").onclick = ()=>{
    $("sounds").checked = !sound;
    settings();
  };
  $("music-toggle").onclick = ()=>{
    $("music").checked = !$("music").checked;
    settings();
  };
  settings();
  let roomChatOpen = false;
  function roomChat(active) {
    if (active && !roomChatOpen) {
      $("chat-messages").replaceChildren();
      $("chat-toasts").replaceChildren();
    }
    roomChatOpen = active;
    $("room-chat").hidden = !active;
    if (!active) {
      $("chat-panel").hidden = true;
      $("chat-toggle").setAttribute("aria-expanded","false");
      $("chat-toasts").replaceChildren();
    }
  }
  function page(id) {
    clearInterval(queueTimer);
    view = id;
    roomChat(false);
    const store = id==="shop" || id==="bag";
    $("balance").hidden = !store && id!=="home";
    document.querySelectorAll(".switch button").forEach(b=>b.setAttribute("aria-pressed",b.dataset.page===id));
    document.body.className = $("gentle").checked ? "outside gentle" : "outside";
    for (const section of document.querySelectorAll("#saloon section")) section.hidden = section.id!==(store ? "boutique" : id);
    $("saloon").scrollTop = 0;
    $("notice").textContent = "";
    $("identity").textContent = `${profile.name} · ${t(account ? "已登入" : "訪客登入")}`;
    $("account-note").textContent = account ? account.email :
      googleClientId ? t("使用 Google 登入；首次登入會自動建立帳號，不需確認信。") :
        t("Google 登入尚未設定，暫時無法建立或登入帳號。");
    $("credentials").hidden = true;
    $("registration").hidden = true;
    $("google-signin").hidden = !googleClientId || !!account;
    $("register-toggle").hidden = true;
    $("resend-verification").hidden = true;
    $("forgot-password").hidden = true;
    $("verification-email-request").hidden = true;
    $("password-reset-request").hidden = true;
    $("password-reset-complete").hidden = true;
    $("auth-status").hidden = true;
    $("auth-status").textContent = authMode==="verify-email" ? t("正在確認 Email...") : "";
    $("verify-back").hidden = true;
    $("logout").hidden = !account;
    $("login-password").value = "";
    $("register-password").value = "";
    $("reset-password").value = "";
    $("nickname").value = profile.name;
    const {games,wins} = account?.stats ?? guest;
    $("record-scope").textContent = account ? account.email : t("訪客 · 只計算此瀏覽器完成的對局");
    $("totals").textContent = t("{games} 局　{wins} 勝　勝率 {rate}%",{
      games,wins,rate:games ? Math.round(wins/games*100) : 0
    });
    if (id==="account" && !account && googleClientId)
      send({type:"google-nonce-request"});
    if (store) {
      slot = "all";
      selection = null;
      $("items").scrollTop = 0;
      rotate(0);
      displayItems();
    } else scene.home({...profile,equipped:wallet.equipped});
  }
  document.querySelectorAll("[data-page]").forEach(b=>b.onclick=()=>page(b.dataset.page));
  $("save-look").onclick = ()=>{
    const name = $("nickname").value.trim();
    if (!name) return notify("請輸入暱稱");
    if (account) {
      send({type:"profile-update",name});
      return;
    }
    profile.name = name;
    localStorage.setItem("cowboy",JSON.stringify(profile));
    page("home");
  };
  $("credentials").onsubmit = e=>{
    e.preventDefault();
    send({
      type:"login",identifier:$("login-identifier").value.trim(),password:$("login-password").value,
      guestStats:{games:guest.games,wins:guest.wins},displayName:profile.name
    });
    $("login-password").value = "";
  };
  $("registration").onsubmit = e=>{
    e.preventDefault();
    send({
      type:"register",
      username:$("register-username").value.trim(),
      email:$("register-email").value.trim(),
      password:$("register-password").value
    });
    $("register-password").value = "";
  };
  $("register-toggle").onclick = ()=>{
    authMode = "register";
    page("account");
  };
  const prefilledEmail = () => {
    const email = $("register-email").value.trim() || $("login-identifier").value.trim();
    return email.includes("@") ? email : "";
  };
  $("resend-verification").onclick = ()=>{
    $("verification-email").value = prefilledEmail();
    authMode = "verification-request";
    page("account");
  };
  $("forgot-password").onclick = ()=>{
    $("reset-email").value = prefilledEmail();
    authMode = "reset-request";
    page("account");
  };
  document.querySelectorAll(".auth-back").forEach(button=>button.onclick=()=>{
    if (authMode==="reset-complete") resetToken = null;
    if (authMode==="verify-email") emailVerificationToken = null;
    authMode = "login";
    history.replaceState(null,"",`${location.pathname}${location.search}`);
    page("account");
  });
  $("verification-email-request").onsubmit = e=>{
    e.preventDefault();
    send({type:"verification-email-request",email:$("verification-email").value.trim()});
  };
  $("password-reset-request").onsubmit = e=>{
    e.preventDefault();
    send({type:"password-reset-request",email:$("reset-email").value.trim()});
  };
  $("password-reset-complete").onsubmit = e=>{
    e.preventDefault();
    send({type:"password-reset-complete",token:resetToken,password:$("reset-password").value});
    $("reset-password").value = "";
  };
  $("google-signin").replaceChildren();
  $("logout").onclick = ()=>send({type:"logout"});
  $("quick").onclick = ()=>send({type:"random",...profile});
  $("cancel-queue").onclick = ()=>send({type:"cancel"});
  $("create-room").onclick = ()=>send({type:"create",...profile});
  $("join").onsubmit = e=>{
    e.preventDefault();
    send({type:"join",code:$("code").value,...profile});
  };
  $("leave").onclick = ()=>{
    send({type:"leave"});
    page("home");
  };
  $("begin").onclick = ()=>send({type:"start"});
  $("copy").onclick = async ()=>{
    const link = new URL(location.href);
    link.search = `?room=${room}`;
    $("invite").value = link.href;
    $("invite").hidden = false;
    $("invite").select();
    if (!navigator.clipboard) return notify("請手動複製邀請連結");
    try {
      await navigator.clipboard.writeText(link.href);
      notify(["localhost","127.0.0.1"].includes(link.hostname) ? "已複製本機連結，其他裝置請改用伺服器網址" : "已複製邀請連結");
    } catch (err) {
      console.warn(err);
      notify("瀏覽器不允許自動複製，請手動複製");
    }
  };
  const invitation = new URL(location.href).searchParams.get("room");
  if (/^\d{6}$/.test(invitation)) $("code").value = invitation;
  page(resetToken || emailVerificationToken ? "account" : $("code").value ? "rooms" : "home");
  if (resetToken) notify("請設定新密碼");
  if (emailVerificationToken) notify("正在確認 Email...");
  return {
    page,notify,roomChat,
    queue({ms,count}) {
      page("queue");
      const end = performance.now()+ms;
      const tick = ()=>$("queue-clock").textContent = `${Math.max(0,Math.ceil((end-performance.now())/1000))}s`;
      tick();
      queueTimer = setInterval(tick,150);
      $("queue-count").textContent = t("已入座 {count} / 3",{count});
    },
    stopQueue() { clearInterval(queueTimer); },
    wallet(msg) {
      updateWallet(msg.data);
      if (view==="shop" || view==="bag") displayItems(view==="shop" && msg.action!=="unequip");
      else if (view==="home") scene.home({...profile,equipped:wallet.equipped});
      if (msg.action) notify({buy:"購買成功，已穿戴",equip:"已穿戴",unequip:"已卸下"}[msg.action]);
    },
    account(msg) {
      updateWallet(msg.wallet);
      account = msg.email ? msg : null;
      if (account && typeof msg.displayName==="string") {
        profile.name = msg.displayName;
        localStorage.setItem("cowboy",JSON.stringify(profile));
      }
      if (account && msg.guestKey) {
        guest.games = 0;
        guest.wins = 0;
        localStorage.setItem("guestStats",JSON.stringify(guest));
      }
      page("home");
      notify(account ? msg.guestDataMerged ? "已登入，訪客資料已合併" : "已登入" : "已登出");
    },
    profile({name}) {
      profile.name = name;
      localStorage.setItem("cowboy",JSON.stringify(profile));
      page("home");
      notify("暱稱已同步至帳號");
    },
    googleNonce({nonce}) {
      const identity = window.google?.accounts?.id;
      if (!identity || !googleClientId) return notify("Google 登入尚未載入，請重新開啟帳號頁。");
      const button = $("google-signin");
      button.replaceChildren();
      identity.initialize({
        client_id:googleClientId,
        nonce,
        callback(response) {
          if (!response.credential) return notify("Google 登入未完成，請重試。");
          button.replaceChildren();
          send({
            type:"google-login",nonce,credential:response.credential,
            guestStats:{games:guest.games,wins:guest.wins},displayName:profile.name
          });
        }
      });
      identity.renderButton(button,{type:"standard",theme:"outline",size:"large",shape:"pill",
        locale:getLanguage()==="zh-Hant" ? "zh-TW" : getLanguage()});
    },
    registrationPending() {
      notify("帳號已建立，請開啟 Email 中的連結完成確認後再登入。");
    },
    verificationRequested() {
      notify("若此 Email 有待確認帳號，確認連結已寄出。請查看收件匣及垃圾郵件。");
    },
    verifyEmailIfPending() {
      if (emailVerificationToken) send({type:"verify-email",token:emailVerificationToken});
    },
    emailVerified() {
      emailVerificationToken = null;
      authMode = "login";
      history.replaceState(null,"",`${location.pathname}${location.search}`);
      page("account");
      notify("Email 已確認，請使用帳號名稱和密碼登入。");
    },
    passwordResetRequested() {
      notify("若此 Email 已註冊且寄送服務正常，請查看收件匣及垃圾郵件。");
    },
    passwordResetComplete() {
      resetToken = null;
      authMode = "login";
      history.replaceState(null,"",`${location.pathname}${location.search}`);
      page("account");
      notify("密碼已更新，請使用新密碼登入。");
    },
    lobby(msg) {
      page("lobby");
      room = msg.code;
      $("room-number").textContent = room;
      $("invite").hidden = true;
      $("seats").replaceChildren(...[0,1,2].map(i=>{
        const li = document.createElement("li");
        const member = msg.members[i];
        li.textContent = member ? `${t(i===0 ? "★ 房主" : "玩家")}　${member.name}` : t("空位 · 等待好友");
        return li;
      }));
      $("begin").disabled = !msg.host || !msg.ready;
      $("begin").textContent = t(!msg.ready ? "等待玩家返回" : msg.host ? "開始對局" : "等待房主開局");
    },
    result({stats,wallet:data,earned,place},won,turn) {
      updateWallet(data);
      if (account) account.stats = stats;
      else {
        guest.games++;
        if (won) guest.wins++;
        localStorage.setItem("guestStats",JSON.stringify(guest));
      }
      const total = stats ?? guest;
      const result = won ? t("冠軍") : t("第 {place} 名",{place});
      const reward = earned ? ` ${t("★ +{earned} 金幣",{earned})}` : "";
      $("summary").textContent = t("{turn} 回合　·　{result}{reward}　·　{wins} 勝 / {games} 局",{
        turn,result,reward,wins:total.wins,games:total.games
      });
    }
  };
}
