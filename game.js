import { createScene } from "./toy-scene.js";
import { drawCardIcon } from "./card-icons.js";
import { saloon } from "./saloon.js";
import { catalog } from "./fashion.js";
import { io } from "socket.io-client";
import { initI18n, t } from "./i18n.js";

const CARD_INFO = {
  skip: { name: "跳過", ink: "#326b37", description: "跳過自己的開槍回合" },
  peek: { name: "透視", ink: "#006b71", description: "只讓你看到子彈的確切位置" },
  aim: { name: "對人開槍", ink: "#b12422", description: "選一名玩家承受本次所有槍數，命中即停" },
  draw: { name: "加一槍", ink: "#ac4a09", description: "跳過自己，下次開槍多一槍。可累積至 6 槍，跳過、反轉、重置不清除" },
  rapid: { name: "連射", ink: "#a12660", description: "本回合增加一槍，最多三槍" },
  reverse: { name: "反轉", ink: "#2857a0", description: "反轉順序並立即結束自己的回合；剩兩人時跳過自己" },
  reroll: { name: "重置", ink: "#754195", description: "重置指針並重新放置子彈" },
  shuffle: { name: "洗牌", ink: "#6b4b2a", description: "混合所有存活玩家的手牌，再按原手牌數重新分配" },
  steal: { name: "偷牌", ink: "#203251", description: "隨機拿走一名玩家的一張手牌，可立即使用" }
};
for (const [icon,info] of Object.entries(CARD_INFO)) info.icon = icon;
const $ = id => document.getElementById(id);
initI18n();
const preview = $("preview"), details = $("details"), use = $("use");
const homeCardGuide = $("home-card-guide");
function localizedCardInfo(card) {
  const info = CARD_INFO[card];
  if (!info) return undefined;
  return {...info,name:t(info.name),description:t(info.description)};
}
function renderCardGuide() {
  $("home-card-list").replaceChildren();
  for (const [card,info] of Object.entries(CARD_INFO)) {
    const localized = localizedCardInfo(card);
  const item = document.createElement("li");
  const name = document.createElement("strong");
  const description = document.createElement("p");
  const icon = document.createElement("canvas");
  item.className = "home-guide-card";
  icon.className = "home-guide-icon";
  icon.width = icon.height = 100;
  icon.setAttribute("aria-hidden","true");
  drawCardIcon(icon.getContext("2d"),info.icon,info.ink);
    name.textContent = localized.name;
    description.textContent = localized.description;
  item.append(icon,name,description);
  $("home-card-list").append(item);
  }
}
renderCardGuide();
document.addEventListener("app-language-change",renderCardGuide);


function hitEffect(localHit) {
  const canvas = $("scene-3d");
  const reduced = document.body.classList.contains("gentle") || matchMedia("(prefers-reduced-motion: reduce)").matches;
  $("impact").animate([
    {opacity:reduced ? .35 : localHit ? 1 : .75},
    {opacity:0}
  ],{duration:320,easing:"ease-out"});
  canvas.animate([
    {filter:"grayscale(0) contrast(1.12) brightness(1)",offset:0},
    {filter:"grayscale(1) contrast(1.2) brightness(.85)",offset:.32},
    {filter:"grayscale(1) contrast(1.06) brightness(.82)",offset:.56}
  ],{duration:900});
  if (reduced) return;
  const strength = localHit ? 1 : .55;
  canvas.animate([[0,0],[-1,.7],[.9,-.6],[-.65,-.4],[.5,.35],[-.3,.2],[.15,-.1],[0,0]]
    .map(([x,y])=>({transform:`translate(${x*strength}%,${y*strength}%) scale(1.025)`})),
    {duration:310});
}

function confetti() {
  const victory = $("victory");
  if (victory.querySelector("i")) return;
  const colors = ["#ffc735","#f85541","#50e4c6","#fff4cc","#a988ff","#ff84b7"];
  for (let i=0;i<90;i++) {
    const piece = document.createElement("i");
    piece.style.left = `${Math.random()*100}%`;
    piece.style.background = colors[i%colors.length];
    piece.style.animationDuration = `${2.6+Math.random()*2.4}s`;
    piece.style.animationDelay = `${-Math.random()*5}s`;
    piece.style.setProperty("--drift",`${Math.random()*24-12}vw`);
    victory.append(piece);
  }
}

async function init() {
  const progress = $("load-progress");
  const step = $("load-step");
  const wakeNote = $("server-wake-note");
  const scene = await createScene(()=>{
    progress.value++;
    step.textContent = progress.value===3 ? t("正在佈置牌桌…") :
      t("載入場景與角色　{progress} / 3",{progress:progress.value});
  });
  progress.value = 4;
  step.textContent = t("正在連接遊戲伺服器…");
  let guest = localStorage.getItem("guestWallet");
  if (!guest) {
    guest = Array.from(crypto.getRandomValues(new Uint8Array(24)),n=>n.toString(16).padStart(2,"0")).join("");
    localStorage.setItem("guestWallet",guest);
  }
  const socket = io(import.meta.env.VITE_SERVER_URL || undefined,
    {path:"/table",reconnection:true,reconnectionAttempts:20,reconnectionDelay:1000,
      reconnectionDelayMax:5000,timeout:10000,autoConnect:false,auth:{guest}});
  function send(data) {
    if (!socket.connected) return failure(t("無法連接遊戲伺服器"));
    socket.emit("message",data);
  }
  const menu = saloon(scene,send);
  const mobileChat = ()=>window.matchMedia("(max-width:700px), (pointer:coarse)").matches;
  function setChatOpen(open) {
    $("chat-panel").hidden = !open;
    $("chat-toggle").setAttribute("aria-expanded",String(open));
    if (open && mobileChat()) $("chat-input").focus();
  }
  $("chat-toggle").onclick = ()=>{
    setChatOpen($("chat-panel").hidden);
  };
  $("chat-close").onclick = ()=>setChatOpen(false);
  $("chat-form").onsubmit = event=>{
    event.preventDefault();
    const input = $("chat-input");
    const text = input.value.trim();
    if (!text) return;
    send({type:"chat",text});
    input.value = "";
    if (mobileChat()) setChatOpen(false);
  };
  function addChat(name,text,system=false) {
    const list = $("chat-messages");
    const item = document.createElement("li");
    const bubble = document.createElement("div");
    bubble.className = system ? "chat-toast chat-system" : "chat-toast";
    if (system) {
      item.className = "chat-system";
      item.textContent = text;
      bubble.textContent = text;
    } else {
      const sender = document.createElement("strong");
      sender.textContent = `${name}: `;
      item.append(sender,document.createTextNode(text));
      const bubbleSender = document.createElement("strong");
      bubbleSender.textContent = `${name}: `;
      bubble.append(bubbleSender,document.createTextNode(text));
    }
    list.append(item);
    if (list.children.length>60) list.firstElementChild.remove();
    list.scrollTop = list.scrollHeight;
    const toasts = $("chat-toasts");
    toasts.append(bubble);
    while (toasts.children.length>3) toasts.firstElementChild.remove();
    window.setTimeout(()=>bubble.remove(),9000);
  }
  let state,seat,seq,timer,deadline;
  let randomMatch = false,playing = false,epoch = 0;
  const local = id => (id-seat+3)%3;
  const remote = id => (id+seat)%3;
  const name = id => id===0 ? t("你") : state.players[id].name;
  const discard = ()=>state.current===0 && state.phase==="discard";
  const choices = card=>[1,2].filter(i=>state.players[i].alive &&
    (card!=="steal" || state.players[i].hand.length));
  let logStep = 0;
  function log(message) {
    const item = document.createElement("li");
    item.value = ++logStep;
    const number = document.createElement("span");
    number.className = "log-number";
    number.setAttribute("aria-hidden","true");
    number.textContent = `${item.value}.`;
    const text = document.createElement("span");
    text.textContent = message;
    item.append(number,text);
    $("log").append(item);
  }
  function failure(message) {
    clearInterval(timer);
    preview.close();
    details.close();
    $("loading").hidden = false;
    const retry = document.createElement("button");
    retry.className = "gold";
    retry.textContent = t("重新連線");
    retry.onclick = ()=>location.reload();
    $("loading").replaceChildren(message,retry);
  }
  function reset() {
    epoch++;
    clearInterval(timer);
    playing = false;
    preview.close();
    details.close();
    for (const id of ["impact","scene-3d","status"]) $(id).getAnimations().forEach(a=>a.cancel());
    document.body.className = $("gentle").checked ? "gentle" : "";
    scene.reset();
    $("log").replaceChildren();
    logStep = 0;
  }
  function exit(replay) {
    const returnToLobby = replay && !randomMatch;
    reset();
    if (returnToLobby) send({type:"lobby"});
    else {
      send({type:"leave"});
      menu.page("home");
      if (replay) $("quick").click();
    }
  }
  $("menu").onclick = ()=>details.showModal();
  $("home-card-guide-open").onclick = ()=>homeCardGuide.showModal();
  $("quit").onclick = $("exit-result").onclick = ()=>exit(false);
  $("shoot").onclick = ()=>state.phase==="ended" ? exit(true) : act("shoot");
  $("scene-3d").onclick = e=>{
    if (!playing || state?.phase!=="target") return;
    const id = scene.pickSeat(e.clientX,e.clientY);
    $("targets").querySelector(`[data-seat="${id}"]`)?.click();
  };
  function act(action,index,target) {
    send({type:"act",seq,action,index,target:target===undefined ? undefined : remote(target)});
    $("shoot").disabled = true;
    document.querySelectorAll("#hand button,#targets button").forEach(b=>b.disabled=true);
  }
  function showCard(index) {
    const card = state.players[0].hand[index];
    const info = localizedCardInfo(card);
    const ctx = preview.querySelector("canvas").getContext("2d");
    ctx.setTransform(3,0,0,3,0,0);
    ctx.clearRect(0,0,100,100);
    drawCardIcon(ctx,card,info.ink);
    preview.querySelector("h2").style.color = info.ink;
    preview.querySelector("h2").textContent = info.name;
    preview.querySelector("p").textContent = info.description;
    preview.querySelector("small").hidden = !discard();
    const order = seq;
    if (discard()) send({type:"preview",index,seq});
    preview.onclose = ()=>{
      if (playing && order===seq && discard()) send({type:"preview",index:0,seq});
    };
    use.textContent = discard() ? t("棄掉 ({timer})",{timer:$("timer").textContent}) : t("使用");
    use.onclick = e=>{
      e.preventDefault();
      preview.close();
      if (order!==seq) return;
      if (discard()) return act("discard",index);
      act("play",index);
    };
    preview.showModal();
  }
  function chambers() {
    const {chamber,bullet,pending} = state;
    $("chambers").replaceChildren();
    scene.alignCylinder(chamber,bullet ?? 0);
    for (let i=0;i<6;i++) {
      const cell = document.createElement("div");
      cell.className = "chamber";
      if (chamber===i) cell.classList.add("current");
      if (bullet===i) cell.classList.add("loaded","peek-mark");
      cell.textContent = i+1;
      $("chambers").append(cell);
    }
    $("chamber-note").textContent = t("目前 {chamber} · 子彈 {bullet}{pending}",{
      chamber:chamber+1,
      bullet:bullet===null ? "?" : bullet+1,
      pending:pending>1 ? t("第{number}槍",{number:pending}) : ""
    });
  }
  function render(cue="") {
    const {players,current,shots,turn,phase} = state;
    const ended = phase==="ended";
    const mine = !cue && !ended && current===0;
    const choosing = mine && phase==="target";
    const dropping = mine && discard();
    const action = mine && !choosing && !dropping;
    const [me] = players;
    document.body.classList.toggle("spectating",!me.alive && !ended);
    document.body.classList.toggle("animating",!!cue);
    document.body.classList.toggle("finished",ended);
    document.body.classList.toggle("choosing",choosing);
    document.body.classList.toggle("discarding",dropping);
    $("turn-order").textContent = t("回合 {turn}",{turn});
    $("status").textContent = cue || (ended ? t("{name} 獲勝",{name:name(players.findIndex(p=>p.alive))}) :
      choosing ? t("請選擇對手") : dropping ? t("回合結束 · 請棄牌") :
      mine ? t("輪到你行動") : t(phase==="discard" ? "{name} 棄牌中" : "{name} 行動中",{name:name(current)}));
    $("shoot").disabled = !(action || ended);
    $("shoot").textContent = ended ? t(randomMatch ? "再配一局" : "返回房間") :
      shots>1 ? t("對自己開槍（{shots} 槍）",{shots}) : t("對自己開槍");
    $("action-note").textContent = t("牌堆剩 {deck} 張 · {direction}",{
      deck:state.deck,direction:t(state.direction===1 ? "順時針" : "逆時針")
    });
    $("hand-note").textContent = cue || !me.alive || ended ? "" :
      choosing ? t("請選擇對手") :
        dropping ? t("選 {count} 張棄掉 · 不觸發效果",{count:me.hand.length-3}) :
        mine ? `${t(me.hand.length ? "點牌查看說明" : "沒有手牌")} · ${t("回合結束最多留 3 張")}` :
          t("等待你的回合");
    chambers();
    $("players").replaceChildren();
    players.slice(1).forEach((p,i)=>{
      const label = document.createElement("article");
      label.className = "player-card";
      if (current===i+1 && !ended) label.classList.add("active");
      if (!p.alive) label.classList.add("eliminated");
      const heading = document.createElement("div");
      const title = document.createElement("span");
      title.className = "player-name";
      title.textContent = p.name;
      const count = document.createElement("div");
      count.className = "card-count";
      count.textContent = p.alive ? t("♠ · {count} 張手牌",{count:p.hand.length}) : t("已出局");
      heading.append(title,count);
      label.append(heading);
      $("players").append(label);
    });
    const hand = me.alive && !ended ? me.hand : [];
    $("hand").replaceChildren();
    hand.forEach((card,index)=>{
      const button = document.createElement("button");
      button.className = "card-button";
      button.disabled = !dropping && (!action || (card==="rapid" && shots>=3) ||
        (card==="steal" && !choices(card).length));
      button.setAttribute("aria-label",localizedCardInfo(card).name);
      button.onclick = ()=>showCard(index);
      $("hand").append(button);
    });
    $("targets").replaceChildren();
    $("targets").hidden = !choosing;
    if (choosing) {
      const card = state.targeting;
      for (const target of choices(card)) {
        const button = document.createElement("button");
        button.className = "target-button";
        button.dataset.seat = target;
        button.textContent = card==="aim" ? t("瞄準 {name}",{name:name(target)}) : t("從 {name} 偷一張",{name:name(target)});
        button.onclick = ()=>act("target",undefined,target);
        $("targets").append(button);
      }
    }
    scene.update(players,hand.map(type=>localizedCardInfo(type)),ended ? 0 : current);
  }
  function clock(ms) {
    deadline = performance.now()+ms;
    const update = ()=>{
      const seconds = Math.max(0,Math.ceil((deadline-performance.now())/1000));
      $("timer").textContent = `${seconds}s`;
      $("timer").classList.toggle("urgent",seconds<=5);
      if (preview.open && discard()) use.textContent = t("棄掉 ({timer})",{timer:`${seconds}s`});
    };
    update();
    timer = setInterval(update,200);
  }
  function shoot({count,hit},target) {
    const actor = state.current;
    return scene.shoot(actor,target,count,hit,(step,index)=>{
      const emptyChamber = /^喀！空膛(?: (\d+)\/(\d+))?$/.exec(step);
      $("status").textContent = step==="aim" ?
        t("瞄準{name}（{shots} 槍）",{name:target===actor ? t("自己") : name(target),shots:state.shots}) :
        step==="return" ? t("{name}放回左輪",{name:name(actor)}) :
          emptyChamber ? emptyChamber[1] ?
            t("喀！空膛 {shot}/{count}",{shot:emptyChamber[1],count:emptyChamber[2]}) :
            t("喀！空膛") : t(step);
      if (index===undefined) return;
      state.pending = 1;
      const landed = hit && index===count-1;
      $("status").animate([{color:landed ? "#ff9878" : "#ffe0a1",transform:"scale(1.13)"},{color:"#fff7eb",transform:"scale(1)"}],{duration:380});
      if (landed) {
        state.players[target].alive = false;
        state.bullet = state.chamber;
        scene.eliminate(target);
        hitEffect(target===0);
        const text = t("{name}中槍出局",{name:name(target)});
        log(`${text} · ${t("第 {chamber} 格",{chamber:state.chamber+1})}`);
        render(text);
      } else {
        log(t("第 {chamber} 格是空的。",{chamber:state.chamber+1}));
        state.chamber = (state.chamber+1)%6;
        chambers();
      }
    });
  }
  async function animate(msg) {
    const {kind,index,card} = msg;
    const actor = state.current, target = local(msg.target);
    const who = name(actor);
    if (kind==="deal") scene.dress(state.players);
    const cue = {
      deal:t("發牌"),draw:t("{name} 抽牌",{name:who}),load:t("裝入一發"),reroll:t("重置彈巢"),peek:t("{name} 透視",{name:who}),
      shuffle:t("{name} 使用洗牌",{name:who}),
      play:t("{name} 使用 {card}",{name:who,card:localizedCardInfo(card)?.name}),
      discard:t("{name}棄牌 · 不觸發效果",{name:who}),
      steal:kind==="steal" ? t("{name} 從 {target} 偷牌",{name:who,target:name(target)}) : "",
      shoot:kind==="shoot" ? t("{name} 拿起左輪瞄準{target}",{name:who,target:name(target)}) : ""
    }[kind];
    log(cue);
    render(cue);
    switch (kind) {
      case "deal": case "draw": return scene.draw(actor,kind==="deal");
      case "steal": return scene.draw(actor,false,target);
      case "play": case "discard": return scene.play(actor,index,localizedCardInfo(card));
      case "shuffle": return scene.shuffle();
      case "shoot": return shoot(msg,target);
      case "peek":
        if (actor!==0) return;
        log(t("透視：子彈在第 {bullet} 格。",{bullet:state.bullet+1}));
        break;
    }
    return scene.spin(kind,state.chamber,state.bullet ?? 0,()=>{ $("status").textContent=t("旋轉彈巢"); });
  }
  async function receive(msg) {
    if (msg.type==="error") {
      if (!playing) menu.notify(t(msg.message));
      else { render(); $("status").textContent = t(msg.message); }
      return;
    }
    if (msg.type==="chat") return addChat(msg.name,msg.text);
    if (msg.type==="chat-error") return addChat(t("系統"),t(msg.message),true);
    if (msg.type==="account") {
      if (msg.email && typeof msg.guestKey==="string" && /^[0-9a-f]{48}$/.test(msg.guestKey)) {
        guest = msg.guestKey;
        localStorage.setItem("guestWallet",guest);
        socket.auth.guest = guest;
      }
      return menu.account(msg);
    }
    if (msg.type==="profile") return menu.profile(msg);
    if (msg.type==="google-nonce") return menu.googleNonce(msg);
    if (msg.type==="registration-pending") return menu.registrationPending();
    if (msg.type==="verification-email-requested") return menu.verificationRequested();
    if (msg.type==="email-verified") return menu.emailVerified();
    if (msg.type==="password-reset-requested") return menu.passwordResetRequested();
    if (msg.type==="password-reset-complete") return menu.passwordResetComplete();
    if (msg.type==="queue") return menu.queue(msg);
    if (msg.type==="cancelled") return menu.page("home");
    if (msg.type==="wallet") return menu.wallet(msg);
    if (msg.type==="lobby") {
      reset();
      return menu.lobby(msg);
    }
    if (msg.type==="start") {
      reset();
      seat = msg.id;
      menu.stopQueue();
      menu.roomChat(true);
      randomMatch = msg.random;
      playing = true;
      return;
    }
    if (!playing) return;
    // Restore temporary meshes before applying the newer hand and player state.
    scene.skipAnimation();
    clearInterval(timer);
    preview.close();
    seq = msg.seq;
    const version = epoch;
    state = msg.state;
    state.players = [0,1,2].map(i=>state.players[remote(i)]);
    state.current = local(state.current);
    if (msg.type==="frame") {
      await animate(msg);
      if (epoch===version && seq===msg.seq) send({type:"ready",seq:msg.seq});
      return;
    }
    if (state.phase==="ended") {
      details.close();
      const winner = state.players.findIndex(p=>p.alive);
      log(t("{name} 獲勝！子彈位置是第 {bullet} 格。",{name:name(winner),bullet:state.bullet+1}));
      menu.result(msg,winner===0,state.turn);
      scene.celebrate(state.players[winner]);
      confetti();
    } else clock(msg.ms);
    render();
  }
  socket.on("connect",()=>{
    socket.io.reconnection(false);
    wakeNote.hidden = true;
    progress.value = 5;
    send({type:"inventory"});
    menu.verifyEmailIfPending();
    $("loading").hidden = true;
  });
  socket.on("connect_error",err=>{
    if (socket.active) {
      step.textContent = t("伺服器正在喚醒，正在重試連線…");
      wakeNote.hidden = false;
      return;
    }
    failure(t("連線失敗：{error}",{error:err.message}));
  });
  socket.io.on("reconnect_failed",()=>failure(t("無法連接遊戲伺服器，請稍後再試")));
  socket.on("disconnect",()=>failure(t("連線已中斷，請重新連線")));
  socket.on("message",msg=>{
    receive(msg).catch(err=>{
      console.error(err);
      failure(t("對局中斷：{error}",{error:err.message}));
    });
  });
  socket.connect();
}

init().catch(error=>{
  console.error(error);
  $("loading").textContent = t("3D 場景無法啟動：{error}",{error:error.message});
});
