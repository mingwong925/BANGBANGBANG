import { catalog,categories } from "./fashion.js";

const $ = id => document.getElementById(id);

export function saloon(scene,send) {
  const profile = {name:JSON.parse(localStorage.getItem("cowboy") || "null")?.name ??
    `牛仔${Math.floor(Math.random()*900+100)}`};
  localStorage.setItem("cowboy",JSON.stringify(profile));
  const guest = JSON.parse(localStorage.getItem("guestStats") || '{"wins":0,"games":0}');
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
      button.textContent = title;
      button.setAttribute("aria-pressed",key===slot);
      button.onclick = ()=>{ slot = key; selection = null; displayItems(); $("items").scrollTop = 0; };
      return button;
    }));
    const scroll = $("items").scrollTop;
    $("items").classList.toggle("empty",!item);
    $("items").replaceChildren(...items.map(entry=>{
      const button = document.createElement("button");
      button.setAttribute("aria-pressed",entry===item);
      const note = worn(entry) ? "✓ 穿戴中" :
        wallet.owned.includes(entry.id) ? "已擁有" : `★ ${entry.price}`;
      button.setAttribute("aria-label",`${entry.name} ${note}`);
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
      $("items").textContent = `尚未擁有${categories[slot] ?? "時裝"}`;
      $("price").textContent = "";
      $("purchase").disabled = false;
      $("purchase").textContent = "去逛逛";
      $("purchase").onclick = ()=>page("shop");
      return;
    }
    const action = worn(item) ? "unequip" :
      wallet.owned.includes(item.id) ? "equip" : "buy";
    const short = action==="buy" && wallet.coins<item.price;
    $("price").textContent = item.name;
    if (action==="buy") {
      const cost = document.createElement("small");
      cost.textContent = short ? `還差 ${item.price-wallet.coins} 金幣` : `★ ${item.price}`;
      $("price").append(cost);
    }
    $("purchase").textContent = {buy:"購買並穿戴",equip:"穿戴",unequip:"卸下"}[action];
    $("purchase").disabled = short;
    $("purchase").onclick = ()=>send({type:action,id:item.id});
  }
  function notify(message) {
    clearTimeout(noticeTimer);
    $("notice").textContent = message;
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
    $("sound").textContent = sound ? "音效：開" : "音效：關";
    const music = $("music").checked;
    volume();
    scene.setMusic(music);
    $("music-toggle").textContent = music ? "音樂：開" : "音樂：關";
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
  function page(id) {
    clearInterval(queueTimer);
    view = id;
    const store = id==="shop" || id==="bag";
    $("balance").hidden = !store && id!=="home";
    document.querySelectorAll(".switch button").forEach(b=>b.setAttribute("aria-pressed",b.dataset.page===id));
    document.body.className = $("gentle").checked ? "outside gentle" : "outside";
    for (const section of document.querySelectorAll("#saloon section")) section.hidden = section.id!==(store ? "boutique" : id);
    $("saloon").scrollTop = 0;
    $("notice").textContent = "";
    $("identity").textContent = `${profile.name} · ${account ? "已登入" : "訪客登入"}`;
    $("account-note").textContent = account ? account.email : "免登入也可遊玩。登入後戰績儲存於此伺服器。";
    $("credentials").hidden = !!account;
    $("logout").hidden = !account;
    $("password").value = "";
    $("nickname").value = profile.name;
    const {games,wins} = account?.stats ?? guest;
    $("record-scope").textContent = account ? account.email : "訪客 · 只計算此瀏覽器完成的對局";
    $("totals").textContent = `${games} 局　${wins} 勝　勝率 ${games ? Math.round(wins/games*100) : 0}%`;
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
    profile.name = name;
    localStorage.setItem("cowboy",JSON.stringify(profile));
    page("home");
  };
  $("credentials").onsubmit = e=>{
    e.preventDefault();
    send({type:e.submitter?.value || "login",email:$("email").value.trim(),password:$("password").value});
    $("password").value = "";
  };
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
  page($("code").value ? "rooms" : "home");
  return {
    page,notify,
    queue({ms,count}) {
      page("queue");
      const end = performance.now()+ms;
      const tick = ()=>$("queue-clock").textContent = `${Math.max(0,Math.ceil((end-performance.now())/1000))}s`;
      tick();
      queueTimer = setInterval(tick,150);
      $("queue-count").textContent = `已入座 ${count} / 3`;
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
      page("home");
      notify(account ? "已登入" : "已登出");
    },
    lobby(msg) {
      page("lobby");
      room = msg.code;
      $("room-number").textContent = room;
      $("invite").hidden = true;
      $("seats").replaceChildren(...[0,1,2].map(i=>{
        const li = document.createElement("li");
        const member = msg.members[i];
        const hatName = catalog.find(item=>item.id===member?.equipped.hat)?.name;
        li.textContent = member ? `${i===0 ? "★ 房主" : "玩家"}　${member.name}　${hatName ?? "無帽"}` : "空位 · 等待好友";
        return li;
      }));
      $("begin").disabled = !msg.host || !msg.ready;
      $("begin").textContent = !msg.ready ? "等待玩家返回" : msg.host ? "開始對局" : "等待房主開局";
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
      const result = won ? "冠軍" : `第 ${place} 名`;
      $("summary").textContent = `${turn} 回合　·　${result}${earned ? ` ★ +${earned} 金幣` : ""}　·　${total.wins} 勝 / ${total.games} 局`;
    }
  };
}
