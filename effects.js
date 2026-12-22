import * as T from "three";
import { drawDuration, playDuration, shuffleTiming, spinTiming, shotTiming } from "./animation-timing.js";
import musicUrl from "./- wwchase-115.mp3?url";

const ease = t => t*t*(3-2*t);
const range = (ms,start,length) => ease(T.MathUtils.clamp((ms-start)/length,0,1));
const vec = (x,y,z) => new T.Vector3(x,y,z);
const up = vec(0,1,0);

function audioEffects() {
  let audio, musicGain;
  let enabled = true;
  let effectsVolume = 1, musicVolume = 1;
  let musicEnabled = false, threatened = false;
  const music = new Audio();
  music.loop = true;
  music.preload = "none";
  music.src = musicUrl;
  function mix() {
    if (musicGain) musicGain.gain.setTargetAtTime(musicVolume*(threatened ? .03 : .15),audio.currentTime,threatened ? .06 : .15);
  }
  function playback() {
    if (!audio || !musicEnabled || document.hidden) {
      music.pause();
    } else if (music.paused && !music.error) {
      music.play().catch(error=>{
        if (error.name==="NotAllowedError") {
          console.info("瀏覽器限制自動播放，首次操作時會重試背景音樂");
        } else if (error.name!=="AbortError") console.error("背景音樂播放失敗",error);
      });
    }
  }
  document.addEventListener("visibilitychange",playback);
  function unlock() {
    if ((!enabled && !musicEnabled) || !window.AudioContext) return;
    if (!audio) {
      audio = new AudioContext();
      musicGain = audio.createGain();
      musicGain.gain.value = 0;
      audio.createMediaElementSource(music).connect(musicGain).connect(audio.destination);
      mix();
    }
    if (audio.state === "suspended" || audio.state === "interrupted") {
      audio.resume().catch(error=>console.error("音訊啟動失敗",error));
    }
    playback();
  }
  window.addEventListener("pointerdown",unlock,true);
  window.addEventListener("click",unlock,true);
  window.addEventListener("keydown",unlock,true);
  function sound(frequency, duration, volume, noisy = false) {
    if (!enabled || !effectsVolume || audio?.state !== "running") return;
    const now = audio.currentTime;
    const gain = audio.createGain();
    gain.gain.setValueAtTime(volume*effectsVolume,now);
    gain.gain.exponentialRampToValueAtTime(.0001,now+duration);
    gain.connect(audio.destination);
    let source;
    if (noisy) {
      const buffer = audio.createBuffer(1,Math.ceil(audio.sampleRate*duration),audio.sampleRate);
      const samples = buffer.getChannelData(0);
      for (let i=0; i<samples.length; i++) samples[i] = Math.random()*2-1;
      source = audio.createBufferSource();
      source.buffer = buffer;
      const filter = audio.createBiquadFilter();
      filter.frequency.value = frequency;
      source.connect(filter).connect(gain);
    } else {
      source = audio.createOscillator();
      source.type = "triangle";
      source.frequency.setValueAtTime(frequency,now);
      source.frequency.exponentialRampToValueAtTime(frequency*.38,now+duration);
      source.connect(gain);
    }
    source.start(now);
    source.stop(now+duration);
  }
  return {
    setVolume(effectsLevel,musicLevel) {
      effectsVolume = effectsLevel;
      musicVolume = musicLevel;
      mix();
    },
    setMusic(value) {
      if (musicEnabled===value) return;
      musicEnabled = value;
      if (value) unlock();
      else playback();
    },
    threat(value) {
      if (threatened===value) return;
      threatened = value;
      mix();
    },
    toggle() {
      enabled = !enabled;
      unlock();
      sound(690,.14,.1);
      return enabled;
    },
    paper() { sound(4900,.19,.13,true); },
    drop() { sound(183,.2,.19); sound(1100,.12,.22,true); },
    click() { sound(2140,.095,.12); sound(6200,.08,.2,true); },
    bang() { sound(134,.42,.34); sound(2700,.38,.35,true); sound(82,.62,.21); }
  };
}

export function effects({scene,camera,gun,shade,contact,actors,pov,cards,hands,deck,cardFace}) {
  const audio = audioEffects();
  let active;
  function run(duration,frame,cleanup) {
    if (active) active.finish(true);
    return new Promise((resolve,reject) => {
      active = {
        last: performance.now(),
        elapsed: 0,
        reject,
        frame,
        duration,
        finish(cancelled = false) {
          cleanup(cancelled);
          active = null;
          resolve();
        }
      };
      tick(active.last);
    });
  }
  function tick(time) {
    if (!active) return;
    // Do not skip a shot or deal when a background tab resumes.
    active.elapsed = Math.min(active.duration,active.elapsed+T.MathUtils.clamp(time-active.last,0,125));
    active.last = time;
    try {
      active.frame(active.elapsed);
    } catch (error) {
      active.reject(error);
      active.finish(true);
      return;
    }
    if (active.elapsed === active.duration) active.finish();
  }

  const handOf = id => id ? actors[id-1].cards.filter(c => c.visible) : cards;
  function inView(obj) {
    const center = camera.worldToLocal(obj.getWorldPosition(new T.Vector3()));
    const rotation = camera.getWorldQuaternion(new T.Quaternion()).invert()
      .multiply(obj.getWorldQuaternion(new T.Quaternion()));
    const size = obj.getWorldScale(new T.Vector3()).x;
    return {center,rotation,size};
  }
  function draw(id,opening,from) {
    const playerHand = handOf(id);
    const incoming = opening ? [0,1].flatMap(i => [cards[i],actors[0].cards[i],actors[1].cards[i]])
      .concat(playerHand[2]) : [playerHand.at(-1)];
    const origin = from === undefined ? deck : from ? actors[from-1].root : hands[0];
    const start = inView(origin);
    if (from) start.center.copy(camera.worldToLocal(actors[from-1].root.localToWorld(vec(0,1.64,.7))));
    const flights = incoming.map(card => {
      const fly = card.clone();
      camera.add(fly);
      card.visible = false;
      return {card,fly,end:inView(card),started:false,face:cards.includes(card)};
    });
    return run(drawDuration(flights.length),ms => {
      flights.forEach((flight,i) => {
        const {fly,end} = flight;
        const t = range(ms,i*102,480);
        fly.visible = t>0;
        if (t && !flight.started) {
          flight.started = true;
          audio.paper();
        }
        fly.position.lerpVectors(start.center,end.center,t);
        fly.position.y += .66*Math.sin(t*Math.PI);
        fly.quaternion.slerpQuaternions(start.rotation,end.rotation,t);
        fly.rotateZ(Math.sin(t*Math.PI)*.38);
        fly.scale.setScalar(T.MathUtils.lerp(flight.face ? .42 : 1,end.size,t));
      });
    },() => {
      for (const {card,fly} of flights) {
        camera.remove(fly);
        card.visible = true;
      }
    });
  }

  const halo = new T.Mesh(new T.RingGeometry(.94,1,64),new T.MeshBasicMaterial({
    transparent:true,depthWrite:false,blending:T.AdditiveBlending
  }));
  halo.visible = false;
  camera.add(halo);
  function play(id,index,info) {
    const available = handOf(id);
    const source = available[Math.min(index,available.length-1)];
    const start = inView(source);
    const fly = info ? cardFace(info) : source.clone();
    camera.add(fly);
    source.visible = false;
    const dest = camera.worldToLocal(vec(-.56,1.34,-.69));
    const flat = camera.quaternion.clone().invert().multiply(
      new T.Quaternion().setFromEuler(new T.Euler(-Math.PI/2,0,.15)));
    const size = Math.min(.31,.46*camera.aspect)*Math.tan(T.MathUtils.degToRad(camera.fov/2))*2;
    const duration = playDuration(!!info);
    halo.visible = true;
    if (info) halo.material.color.set(info.ink).lerp(new T.Color(0xffcf6e),.72);
    else halo.material.color.set(0xff5522);
    halo.position.set(0,-.05,-1.36);
    let landed = false;
    audio.paper();
    return run(duration,ms => {
      const up = range(ms,0,info ? 305 : 175);
      const down = range(ms,duration-300,300);
      const ripple = range(ms,205,475);
      halo.material.opacity = .85*Math.sin(ripple*Math.PI);
      halo.scale.setScalar(size*(.56+ripple*.65));
      if (!landed && ms>=duration-115) {
        audio.drop();
        landed = true;
      }
      fly.position.lerpVectors(start.center,vec(0,-.05,-1.25),up).lerp(dest,down);
      fly.quaternion.slerpQuaternions(start.rotation,new T.Quaternion(),up).slerp(flat,down);
      fly.rotateY((id && info ? Math.PI : .36)*(1-up));
      fly.rotateZ(-.16*Math.sin(up*Math.PI));
      if (!info) fly.rotateZ(-.8*down);
      const scale = info || !id ? 1 : 1/.41;
      fly.scale.setScalar(T.MathUtils.lerp(
        T.MathUtils.lerp(id ? .35 : start.size,size,up),.42,down)*scale*(1-range(ms,duration-105,105)));
    },() => {
      halo.visible = false;
      camera.remove(fly);
    });
  }

  function shuffle() {
    const hands = [handOf(0),...actors.map(actor=>actor.cards.filter(card=>card.visible))];
    const sources = [];
    for (let i=0;i<Math.max(...hands.map(hand=>hand.length));i++)
      hands.forEach(hand=>{ if (hand[i]) sources.push(hand[i]); });
    const locked = actors.filter(actor=>actor.cards.some(card=>card.visible))
      .map(actor=>({actor,shooting:actor.shooting}));
    locked.forEach(({actor})=>{ actor.shooting = true; });
    const moving = sources.map((source,index)=>{
      const start = inView(source);
      const visible = source.visible;
      const fly = deck.clone(true);
      camera.add(fly);
      fly.position.copy(start.center);
      fly.quaternion.copy(start.rotation);
      fly.scale.setScalar(start.size*(source.parent===camera ? 1/.41 : 1));
      source.visible = false;
      return {
        source,visible,fly,index,start:start.center.clone(),homeRotation:start.rotation.clone(),
        center:vec((index-(sources.length-1)/2)*.026,0,-1.3-index*.002),
        phase:index*Math.PI*2/Math.max(1,sources.length)
      };
    });
    if (!moving.length) return Promise.resolve();
    const reducedMotion = document.body.classList.contains("gentle") ||
      matchMedia("(prefers-reduced-motion: reduce)").matches;
    const {pause,gatherDuration,dealStart,dealGap,dealDuration,duration} = shuffleTiming(moving.length,reducedMotion);
    const centerRotation = new T.Quaternion();
    audio.paper();
    return run(duration,ms => {
      const elapsed = ms-pause;
      if (elapsed<0) return;
      moving.forEach(({fly,start,homeRotation,center,phase,index})=>{
        const gathering = range(elapsed,0,gatherDuration);
        const cardDealStarts = dealStart+index*dealGap;
        if (elapsed<gatherDuration) {
          fly.position.lerpVectors(start,center,gathering);
          fly.quaternion.slerpQuaternions(homeRotation,centerRotation,gathering);
        } else if (elapsed<cardDealStarts) {
          const spin = (elapsed-gatherDuration)*.024+phase;
          fly.position.copy(center);
          fly.position.x += Math.sin(spin)*.018;
          fly.position.y += Math.cos(spin)*.018;
          fly.quaternion.copy(centerRotation)
            .multiply(new T.Quaternion().setFromAxisAngle(vec(0,0,1),Math.sin(spin)*.18));
        } else {
          const dealing = range(elapsed,cardDealStarts,dealDuration);
          fly.position.lerpVectors(center,start,dealing);
          fly.quaternion.slerpQuaternions(centerRotation,homeRotation,dealing);
        }
      });
    },cancelled=>{
      moving.forEach(({source,visible,fly})=>{
        source.visible = visible;
        camera.remove(fly);
      });
      locked.forEach(({actor,shooting})=>{ actor.shooting = shooting; });
      if (!cancelled) audio.drop();
    });
  }

  const flat = new T.Quaternion().setFromEuler(new T.Euler(-Math.PI/2,-.49,0,"YXZ"));
  gun.quaternion.copy(flat);
  const bounds = new T.Box3().setFromObject(gun,true);
  const rest = bounds.getCenter(new T.Vector3()).negate();
  rest.y = 1.285-bounds.min.y;
  const handle = vec(.58,-.52,0);
  const cylinder = gun.getObjectByName("Cylinder");
  const closed = cylinder.position.clone();
  const round = new T.Group();
  cylinder.add(round);
  const brass = new T.MeshStandardMaterial({color:0xffb328,metalness:.55,roughness:.28});
  const shell = new T.Mesh(new T.CylinderGeometry(.048,.048,.24,28),brass);
  shell.rotation.z = Math.PI/2;
  shell.position.x = -.115;
  const rim = new T.Mesh(new T.CylinderGeometry(.054,.054,.022,28),brass);
  rim.rotation.z = Math.PI/2;
  const cap = new T.Mesh(new T.CylinderGeometry(.024,.024,.008,24),
    new T.MeshStandardMaterial({color:0xffe6a9,metalness:.4}));
  cap.rotation.z = Math.PI/2;
  cap.position.x = .012;
  round.add(shell,rim,cap);

  const flash = new T.PointLight(0xffac43,0,5);
  gun.add(flash);
  flash.position.set(-1.1,.133,0);
  const bits = Array.from({length:18},(_,i) => {
    const spark = new T.Mesh(new T.OctahedronGeometry(1),new T.MeshBasicMaterial({
      color:i%2 ? 0xffb32c : 0xfff5bf, transparent:true, depthWrite:false
    }));
    scene.add(spark);
    return spark;
  });
  const puffGeometry = new T.SphereGeometry(1,16,12);
  const smoke = Array.from({length:6},() => {
    const puff = new T.Mesh(puffGeometry,new T.MeshBasicMaterial({
      color:0xffedda,transparent:true,depthWrite:false
    }));
    scene.add(puff);
    return puff;
  });
  const impact = new T.Group();
  scene.add(impact);
  const ring = new T.Mesh(new T.RingGeometry(.91,1,64),new T.MeshBasicMaterial({
    color:0xffdf91,transparent:true,depthWrite:false,blending:T.AdditiveBlending
  }));
  impact.add(ring);
  for (let i=0; i<18; i++) {
    const ray = new T.Mesh(new T.OctahedronGeometry(1),new T.MeshBasicMaterial({
      color:i%2 ? 0xffca59 : 0xfff7de,transparent:true,depthWrite:false
    }));
    const angle = i*Math.PI/9;
    ray.position.set(Math.cos(angle),Math.sin(angle),0);
    ray.rotation.z = angle;
    ray.scale.set(i%2 ? .25 : .5,.075,.06);
    impact.add(ray);
  }
  const tableScale = gun.scale.x;
  function park() {
    gun.scale.setScalar(tableScale);
    gun.position.copy(rest);
    gun.quaternion.copy(flat);
    shade.opacity = .52;
    contact.position.set(0,1.285,0);
    cylinder.position.copy(closed);
    round.visible = false;
    impact.visible = false;
    pov.root.visible = false;
    for (const {pose,root,home,yaw} of actors) {
      if (!root.userData.out) {
        root.position.copy(home);
        root.rotation.set(0,yaw,0,"YXZ");
        pose();
      }
    }
    flash.intensity = 0;
    bits.forEach(bit => bit.visible = false);
    smoke.forEach(puff => puff.visible = false);
    camera.rotation.z = 0;
    pov.root.rotation.y = Math.PI;
    hands.forEach(hand => hand.visible = !pov.root.userData.out && cards.length>0);
    cards.forEach(card => card.visible = !pov.root.userData.out);
  }
  park();
  // Viewed from the back, the active slot is at twelve o'clock. Slots run clockwise.
  const slotAngle = (current,loaded) => -((loaded-current+6)%6)*Math.PI/3;
  function alignCylinder(current,loaded) {
    cylinder.rotation.x = slotAngle(current,loaded);
  }
  function spin(mode,current,loaded,onSpin) {
    const opening = mode==="load";
    const peek = mode==="peek";
    const reroll = mode==="reroll";
    const {closeAt,start,duration} = spinTiming(mode);
    const stop = slotAngle(current,loaded);
    let inserted = false, started = false, tooth = -1;
    return run(duration,ms => {
      const lift = range(ms,0,430)*(1-range(ms,duration-420,420));
      const swing = reroll ? 0 : range(ms,210,320)*(1-range(ms,peek ? duration-590 : closeAt,270));
      const sideView = reroll ? 1 : peek ? 0 : range(ms,closeAt,350);
      const show = camera.localToWorld(vec(.35*(1-sideView),-.04,-Math.max(1.36,.88/camera.aspect)));
      const rotation = camera.quaternion.clone().multiply(
        new T.Quaternion().setFromEuler(new T.Euler(0,-Math.PI/2+sideView*1.13,0)));
      gun.position.lerpVectors(rest,show,lift);
      gun.quaternion.slerpQuaternions(flat,rotation,lift);
      shade.opacity = .52*(1-lift);
      cylinder.position.z = closed.z+.54*swing;
      const progress = T.MathUtils.clamp((ms-start)/900,0,1);
      const revolutions = (4-stop/(2*Math.PI))*(1-(1-progress)**3);
      cylinder.rotation.x = peek ? stop : -revolutions*Math.PI*2;
      round.visible = peek || (opening && ms>=425 && ms<closeAt+270);
      const load = opening ? range(ms,480,440) : 1;
      round.position.set(.263+(1-load)*.45,.133+(1-load)*.24,(1-load)*.19);
      if (opening && !inserted && ms>=920) {
        inserted = true;
        audio.click();
      }
      if (!peek && !started && ms>=start) {
        started = true;
        onSpin();
      }
      if (started && Math.floor(revolutions*6)>tooth) {
        tooth = Math.floor(revolutions*6);
        audio.click();
      }
    },cancelled => {
      alignCylinder(current,loaded);
      park();
      if (!cancelled) audio.drop();
    });
  }
  function shoot(actor,target,count,hit,cue) {
    const side = actor === 1 ? -1 : 1;
    const seat = actors[actor-1];
    const self = actor===target;
    const selfPose = seat && self;
    const localSeat = camera.position.clone().setY(0);
    const home = seat ? seat.home : localSeat;
    const yaw = seat ? seat.yaw : Math.PI;
    const targetSeat = target ? actors[target-1].home : localSeat;
    const offset = targetSeat.clone().sub(home);
    const heldScale = selfPose ? .42 : Math.min(tableScale,(offset.length()-1.81)/1.68);
    const turn = self ? (seat ? -side*.28 : 0)
      : T.MathUtils.euclideanModulo(Math.atan2(offset.x,offset.z)-yaw+Math.PI,2*Math.PI)-Math.PI;
    const pickup = seat ? home.clone().add(vec(0,rest.y,1.03).applyAxisAngle(up,yaw))
      : vec(0,rest.y,.86);
    const pickupRotation = new T.Quaternion().setFromEuler(
      new T.Euler(-Math.PI/2,yaw+2.21,0,"YXZ"));
    const aim = seat ? home.clone().add((selfPose ? vec(0,1.65,1) : vec(0,1.94,.92)).applyAxisAngle(up,yaw+turn))
      : camera.localToWorld(target ? vec(targetSeat.x*.29,-.09,-1.83) : vec(0,-.12,-1.84));
    const direction = target ? targetSeat.clone().setY(2.38) : camera.position.clone();
    if (seat) direction.y -= (flash.position.y-handle.y)*heldScale;
    direction.sub(aim).normalize();
    if (selfPose) direction.set(0,Math.sin(.88),-Math.cos(.88)).applyAxisAngle(up,yaw+turn);
    const right = direction.clone().negate();
    const lateral = right.clone().cross(up).normalize();
    const orientation = new T.Quaternion().setFromRotationMatrix(
      new T.Matrix4().makeBasis(right,lateral.clone().cross(right),lateral));
    const {delay,firstShot,shotInterval,lastShot,returnAt,end} = shotTiming(actor!==0,count,hit,self);
    const reduceMotion = document.body.classList.contains("gentle") || matchMedia("(prefers-reduced-motion: reduce)").matches;
    let fired = 0;
    let aiming = false, returning = false, picked = false;
    let burst = -Infinity, dryShot = -Infinity;
    const muzzle = new T.Vector3();
    const lowered = (seat ? seat.cards : [...cards,...hands]).map(obj => ({
      obj,home:obj.position.clone(),rotation:obj.quaternion.clone()
    }));
    const fatalSelf = self && hit;
    if (seat) seat.shooting = true;
    return run(end,elapsed => {
      const ms = elapsed-delay;
      audio.threat(target===0 && ms>=450 && ms<lastShot);
      const drop = fatalSelf ? range(ms,lastShot+90,640) : 0;
      const hide = range(elapsed,0,300)*(1-range(elapsed,end-300,300));
      const lift = range(ms,190,585)*(1-range(ms,returnAt,510));
      const shooter = seat ?? pov;
      shooter.root.rotation.y = yaw+turn*lift*(1-drop);
      const reach = range(ms,-delay*.55,delay*.55+190)*(1-range(ms,returnAt+510,delay*.55+170));
      const stand = range(elapsed,120,400)*(1-range(elapsed,end-530,400));
      const bend = range(elapsed,315,delay*.72)*(1-lift)*(1-range(elapsed,end-770,460));
      if (!picked && ms>=190) {
        picked = true;
        audio.click();
      }
      if (!aiming && ms>=640) {
        aiming = true;
        cue("aim");
      }
      // Slide the grip into reach first. During the lift, rotate around the hands.
      const slide = range(elapsed,0,delay)*(1-range(elapsed,end-delay,delay));
      // Keep the muzzle clear of both faces when the seats move closer together.
      if (seat) gun.scale.setScalar(T.MathUtils.lerp(tableScale,heldScale,lift*(1-drop)));
      const handleOffset = handle.clone().multiply(gun.scale);
      const destination = seat ? aim : aim.clone().add(handleOffset.clone().applyQuaternion(orientation));
      const origin = rest.clone().add(handleOffset.clone().applyQuaternion(flat));
      gun.quaternion.slerpQuaternions(flat,pickupRotation,slide).slerp(orientation,lift);
      gun.position.lerpVectors(origin,pickup,slide).lerp(destination,lift)
        .sub(handleOffset.applyQuaternion(gun.quaternion));
      gun.position.y += Math.sin(lift*Math.PI)*(seat ? .23 : .39);
      if (!reduceMotion && ms>500 && ms<lastShot+280) {
        const t = ms*.001;
        const sway = range(ms,500,300)*(1-range(ms,lastShot,280))*
          (1-.55*range(ms,firstShot-320,300))*(selfPose ? .55 : 1);
        const breath = Math.sin(t*4.1);
        const drift = Math.sin(t*3.2+side)+.15*Math.sin(t*17);
        gun.position.addScaledVector(lateral,.016*sway*drift);
        gun.position.y += .021*sway*(breath+.1*Math.sin(t*21));
        gun.rotateZ(.009*sway*breath);
        gun.rotateY(.008*sway*drift);
      }
      if (drop) {
        gun.position.lerp(rest,drop);
        gun.position.y += Math.sin(drop*Math.PI)*.16;
        gun.quaternion.slerp(flat,drop);
      }
      contact.position.set(gun.position.x-rest.x,1.285,gun.position.z-rest.z);
      shade.opacity = .52*(1-lift*(1-drop));
      if (fired<count && ms>=firstShot+fired*shotInterval) {
        const loaded = hit && fired===count-1;
        if (loaded) {
          audio.bang();
          burst = ms;
          flash.getWorldPosition(muzzle);
          impact.position.copy(target ? actors[target-1].root.localToWorld(vec(0,2.33,.86))
            : camera.localToWorld(vec(0,0,-1.26)));
          impact.quaternion.copy(camera.quaternion);
        } else {
          audio.click();
          flash.getWorldPosition(muzzle);
          dryShot = ms;
        }
        cue(loaded ? "砰！命中" : `喀！空膛${count>1 ? ` ${fired+1}/${count}` : ""}`,fired);
        fired++;
      }
      const since = ms-burst;
      impact.visible = since<700;
      if (impact.visible) {
        const t = range(since,0,700);
        const expansion = reduceMotion ? .5 : 1-(1-Math.min(since/450,1))**3;
        impact.scale.setScalar((target ? 1 : .46)*(.38+1.22*expansion));
        impact.children.forEach(ray => ray.material.opacity = 1-t);
        ring.scale.setScalar(.63+.52*expansion);
        ring.material.opacity = .85*(1-range(since,90,410));
      }
      const click = fired && burst===-Infinity ? 1-range(ms-firstShot-(fired-1)*shotInterval,0,150) : 0;
      const recoil = range(since,0,45)*(1-range(since,45,280))*(reduceMotion ? .3 : 1);
      gun.position.addScaledVector(direction,-.105*recoil-.012*click);
      gun.rotateZ(-.095*recoil-.018*click);
      flash.intensity = 11*(1-range(since,0,145));
      camera.rotation.z = reduceMotion || !recoil ? 0 : recoil*(target ? .016 : .034)*Math.sin(since*.055);
      bits.forEach((bit,i) => {
        bit.visible = since<410;
        if (!bit.visible) return;
        const angle = i*2.4, t = since/410;
        const radius = (.18+.055*(i%6))*(.2+t*2);
        bit.position.copy(muzzle).addScaledVector(lateral,Math.cos(angle)*radius)
          .addScaledVector(up,Math.sin(angle)*radius-.15*t*t);
        bit.scale.set(.022,.065,.022).multiplyScalar(1-t);
        bit.rotation.z = angle;
        bit.material.opacity = 1-t;
      });
      const dryPuff = dryShot>burst;
      const puffSince = ms-Math.max(burst,dryShot);
      smoke.forEach((puff,i) => {
        puff.visible = puffSince>=0 && puffSince<(dryPuff ? 1800 : 710);
        if (!puff.visible) return;
        const t = puffSince/(dryPuff ? 1800 : 710);
        if (dryPuff) {
          puff.position.copy(muzzle).addScaledVector(lateral,Math.cos(i*4)*(.02+t*.08))
            .addScaledVector(up,.06+t*(.28+i*.03)).addScaledVector(direction,.08);
          puff.scale.setScalar(.05+t*.09);
          puff.material.opacity = .18*(1-t);
        } else {
          puff.position.copy(muzzle).addScaledVector(lateral,Math.cos(i*4)*t*.24)
            .addScaledVector(up,t*(.38+i*.085)).addScaledVector(direction,t*.17);
          puff.scale.setScalar(.07+t*.22);
          puff.material.opacity = .21*(1-t);
        }
      });
      const grip = gun.localToWorld(handle.clone());
      if (seat) {
        if (!seat.root.userData.out) seat.pose(stand,bend,grip,reach,selfPose ? lift : 0);
      } else {
        const hold = reach*(1-(fatalSelf ? range(ms,lastShot,380) : 0));
        pov.root.visible = hold>0;
        pov.pose(0,0,camera.localToWorld(vec(0,-1.5,-1.8)).lerp(grip,hold),hold);
      }
      for (const {obj,home,rotation} of lowered) {
        obj.position.copy(home);
        if (seat) {
          const place = seat.root.worldToLocal(vec(side*.64+home.x*.48,1.34+home.x*.115,1.5)
            .applyAxisAngle(up,yaw).add(seat.home));
          obj.position.lerp(place,hide);
          const faceDown = seat.root.quaternion.clone().invert().multiply(
            new T.Quaternion().setFromEuler(new T.Euler(-Math.PI/2,0,side*.26+home.x)));
          obj.quaternion.slerpQuaternions(rotation,faceDown,hide);
        } else obj.position.y -= hide*.6;
      }
      if (!fatalSelf && !returning && ms>=returnAt) {
        cue("return");
        returning = true;
      }
    },cancelled => {
      audio.threat(false);
      if (seat) seat.shooting = false;
      for (const {obj,home,rotation} of lowered) {
        obj.position.copy(home);
        obj.quaternion.copy(rotation);
      }
      park();
      if (!cancelled) audio.drop();
    });
  }
  return {
    tick,shoot,spin,alignCylinder,draw,play,shuffle,toggleSound:audio.toggle,setMusic:audio.setMusic,setVolume:audio.setVolume,
    skipAnimation() { active?.finish(true); },
    reset() {
      active?.finish(true);
      pov.root.userData.out = false;
      for (const actor of actors) {
        const {root,home,yaw} = actor;
        actor.relax = null;
        root.position.copy(home);
        root.rotation.set(0,yaw,0,"YXZ");
        root.userData.out = false;
        root.userData.hitAt = -Infinity;
      }
      park();
    },
    eliminate(id) {
      const victim = actors[id-1] ?? pov;
      victim.root.userData.out = true;
      if (id) {
        victim.root.userData.hitAt = performance.now();
        victim.relax = victim.release();
        victim.cards.forEach(card => card.visible = false);
      } else {
        for (const obj of [...cards,...hands]) obj.visible = false;
      }
    }
  };
}
