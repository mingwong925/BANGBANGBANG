import * as T from "three";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { catalog } from "./fashion.js";

const DEALER_SCALE = 2.58;
const vec = (x,y,z) => new T.Vector3(x,y,z);
const world = bone => bone.getWorldPosition(new T.Vector3());
const orientation = bone => bone.getWorldQuaternion(new T.Quaternion());

function joint(bone) {
  return {bone,bind:bone.quaternion.clone()};
}

function pointBone({bone,bind},direction) {
  const local = direction.clone().normalize().applyQuaternion(orientation(bone.parent).invert());
  const neutral = vec(0,1,0).applyQuaternion(bind);
  bone.quaternion.setFromUnitVectors(neutral,local).multiply(bind);
}

function reachHand(chain,target) {
  const {upper,lower,side,a,b} = chain;
  const shoulder = world(upper.bone);
  const axis = target.clone().sub(shoulder);
  const d = T.MathUtils.clamp(axis.length(),Math.abs(a-b)+.001,a+b-.001);
  axis.normalize();
  const pole = vec(side,.18,-.08).applyQuaternion(orientation(chain.root));
  pole.addScaledVector(axis,-pole.dot(axis)).normalize();
  const along = (a*a-b*b+d*d)/(2*d);
  const elbow = axis.clone().multiplyScalar(along).addScaledVector(pole,Math.sqrt(Math.max(0,a*a-along*along)));
  pointBone(upper,elbow);
  pointBone(lower,axis.multiplyScalar(d).sub(elbow));
}

export function mittenGeometry(length) {
  const profile = [[0,-length],[.178,-length],[.166,-.37],[.18,-.18],
    [.185,-.084],[.181,-.012],[.164,.055],[.127,.108],[.077,.138],[0,.151]];
  return new T.LatheGeometry(profile.map(([x,y]) => new T.Vector2(x,y)),40);
}

// Keep the rounded end at a fixed size when the distance to the wrist changes.
function addMitts(chains,root,camera) {
  const white = new T.MeshLambertMaterial({color:0xeee6e1});
  for (const chain of chains) {
    const {hand,side} = chain;
    const sleeve = new T.Mesh(mittenGeometry(1),white);
    sleeve.frustumCulled = false;
    root.add(sleeve);
    const positions = sleeve.geometry.attributes.position;
    const base = [];
    for (let i=0;i<positions.count;i++) if (positions.getY(i)===-1) base.push(i);
    chain.updateSleeve = () => {
      const wrist = root.worldToLocal(world(hand));
      const slope = Math.tan(T.MathUtils.degToRad(camera.fov/2));
      const depth = Math.min(.92,.84/(slope+Math.abs(camera.rotation.x)));
      const shoulder = root.worldToLocal(camera.localToWorld(vec(-side*.51,-depth*slope-.31,-depth)));
      sleeve.position.copy(wrist);
      const length = shoulder.distanceTo(wrist);
      for (const i of base) positions.setY(i,-length);
      positions.needsUpdate = true;
      sleeve.quaternion.setFromUnitVectors(vec(0,1,0),wrist.sub(shoulder).normalize());
    };
  }
}

function accessories(skin,head,chest) {
  function mount(bone) {
    const group = new T.Group();
    group.scale.setScalar(1/DEALER_SCALE);
    bone.add(group);
    return group;
  }
  const glasses = mount(head), scarf = mount(chest);
  glasses.name = "glasses";
  scarf.name = "scarf";
  function part(parent,geometry,x,y,z,color) {
    const obj = new T.Mesh(geometry,new T.MeshLambertMaterial({color}));
    obj.position.set(x,y,z);
    parent.add(obj);
    return obj;
  }
  function style(parent,name) {
    const group = new T.Group();
    group.name = name;
    parent.add(group);
    return group;
  }
  const round = style(glasses,"round"), pixel = style(glasses,"pixel");
  const star = style(glasses,"star"), visor = style(glasses,"visor");
  const shape = new T.Shape();
  for (let i=0;i<10;i++) {
    const a = Math.PI*i/5, r = i%2 ? .155 : .302;
    const x = Math.sin(a)*r, y = Math.cos(a)*r;
    if (i) shape.lineTo(x,y);
    else shape.moveTo(x,y);
  }
  shape.closePath();
  const starLens = new T.ExtrudeGeometry(shape,{depth:.025,bevelSize:.012,bevelThickness:.01,bevelSegments:1});
  for (const side of [-1,1]) {
    const lens = part(round,new T.CylinderGeometry(.235,.235,.042,32),side*.29,.39,.78,0x241e33);
    lens.rotation.x = Math.PI/2;
    lens.userData.dye = true;
    part(round,new T.TorusGeometry(.24,.022,8,32),side*.29,.39,.79,0xffbd53);
    part(glasses,new T.BoxGeometry(.46,.04,.045),side*.65,.41,.56,0x50312c).rotation.y = side*.85;
    part(round,new T.BoxGeometry(.09,.025,.012),side*.29-.065,.47,.808,0xffedc3).rotation.z = .65;
    part(star,starLens,side*.30,.39,.79,0xffce45);
    part(star,starLens,side*.30,.39,.82,0xa63794).scale.setScalar(.8);
    part(pixel,new T.BoxGeometry(.46,.25,.06),side*.29,.4,.8,0x222337);
    part(pixel,new T.BoxGeometry(.34,.07,.06),side*.29,.25,.8,0x222337);
    for (let i=0;i<3;i++) part(pixel,new T.BoxGeometry(.055,.055,.01),side*.29-.12+i*.055,.46-i*.055,.835,0xffffff);
  }
  part(pixel,new T.BoxGeometry(1.24,.065,.065),0,.54,.8,0x222337);
  part(visor,new T.CapsuleGeometry(.19,.8,8,24),0,.4,.76,0x292639).rotation.z = Math.PI/2;
  part(visor,new T.CapsuleGeometry(.145,.79,8,24),0,.4,.815,0x147c91).rotation.z = Math.PI/2;
  part(visor,new T.BoxGeometry(.68,.026,.012),0,.46,.953,0x96ffff);
  part(glasses,new T.BoxGeometry(.18,.04,.04),0,.4,.79,0xffbd53);
  const bandana = style(scarf,"bandana"), bow = style(scarf,"bow");
  const winter = style(scarf,"winter"), tie = style(scarf,"tie");
  const collar = part(bandana,new T.TorusGeometry(.415,.11,10,36),0,.155,.01,0xffffff);
  collar.rotation.x = Math.PI/2;
  const tail = part(bandana,new T.ConeGeometry(.255,.34,3),0,-.01,.435,0xffffff);
  tail.rotation.z = Math.PI;
  tail.scale.z = .4;
  for (const side of [-1,1]) {
    part(bow,new T.ConeGeometry(.15,.255,12),side*.14,.125,.47,0xa82754).rotation.z = side*Math.PI/2;
  }
  part(bow,new T.SphereGeometry(.095,16,12),0,.125,.5,0xffbd43);
  for (const y of [.09,.19]) part(winter,new T.TorusGeometry(.43,.095,12,32),0,y,.02,0x337dd9).rotation.x = Math.PI/2;
  part(winter,new T.BoxGeometry(.19,.5,.09),.19,-.13,.45,0x337dd9);
  for (const y of [-.26,-.33]) part(winter,new T.BoxGeometry(.192,.035,.095),.19,y,.45,0xfff0cb);
  part(tie,new T.CylinderGeometry(.05,.115,.39,4),0,-.08,.46,0x442b69);
  part(tie,new T.ConeGeometry(.115,.1,4),0,-.325,.46,0x442b69).rotation.z = Math.PI;
  part(tie,new T.OctahedronGeometry(.13),0,.15,.47,0x9955b9);

  // Bind-space fabric follows the skeleton without a second mesh crossing the skin.
  const shirtInk = {value:new T.Color()}, striped = {value:false}, shirtGray = {value:0};
  const headIndex = skin.skeleton.bones.indexOf(head);
  function tailor(shader) {
    shader.uniforms.shirtInk = shirtInk;
    shader.uniforms.striped = striped;
    shader.uniforms.shirtGray = shirtGray;
    // The unposed shop thumbnail uses the same weighted geometry without skinning.
    shader.vertexShader = `varying vec4 fabricPos;
      #ifndef USE_SKINNING
        attribute vec4 skinIndex;
        attribute vec4 skinWeight;
      #endif
      ${shader.vertexShader}`.replace(
      "#include <begin_vertex>",`#include <begin_vertex>
      fabricPos = vec4(position * ${DEALER_SCALE} + vec3(0.,.31,0.), skinIndex.x == ${headIndex}.0 ? skinWeight.x : 0.);`);
    shader.fragmentShader = `varying vec4 fabricPos;\nuniform vec3 shirtInk;\nuniform bool striped;\nuniform float shirtGray;\n${shader.fragmentShader}`.replace(
      "#include <color_fragment>",`#include <color_fragment>
      float x = abs(fabricPos.x), y = fabricPos.y;
      if (x < .89 && y > .80 && fabricPos.w < .8) {
        vec3 fabric = shirtInk;
        if (striped && mod(y-.86,.21)<.065) fabric = vec3(1.,.87,.61);
        if (x > .81 || y < .87 || x < .022) fabric = shirtInk*.55;
        if (fabricPos.z > .2 && length(vec2(x,mod(y-.02,.14)-.07)) < .021)
          fabric = vec3(1.,.73,.25);
        diffuseColor.rgb = mix(fabric,vec3(dot(fabric,vec3(.21,.72,.07))),shirtGray);
      }
      #ifdef PRODUCT_ONLY
        else discard;
      #endif`);
  }
  return {
    wear(equipped={}) {
      const item = slot=>catalog.find(entry=>entry.id===equipped[slot]);
      const lenses = item("glasses"), cloth = item("scarf"), shirt = item("shirt");
      glasses.visible = !!lenses;
      scarf.visible = !!cloth;
      for (const group of [glasses,scarf]) {
        const selected = group.getObjectByName(equipped[group.name] ?? "none") ?? (group===glasses ? round : bandana);
        for (const child of group.children) if (child.isGroup) child.visible = child===selected;
      }
      if (lenses) for (const p of round.children) if (p.userData.dye) p.material.color.set(lenses.color);
      if (cloth) for (const p of bandana.children) p.material.color.set(cloth.color);
      if (shirt) {
        shirtInk.value.set(shirt.color);
        striped.value = !!shirt.stripe;
      }
      const compile = shirt ? tailor : T.Material.prototype.onBeforeCompile;
      if (skin.material.onBeforeCompile!==compile) {
        skin.material.onBeforeCompile = compile;
        skin.material.needsUpdate = true;
      }
    },
    setGray(value) {
      shirtGray.value = value;
    }
  };
}

export function createDealer(template,hat,camera) {
  const model = clone(template);
  const root = new T.Group();
  root.add(model);
  model.scale.setScalar(DEALER_SCALE);
  model.position.y = .31;
  const skin = model.getObjectByProperty("isSkinnedMesh",true);
  skin.frustumCulled = false;
  const bone = name => skin.skeleton.getBoneByName(T.PropertyBinding.sanitizeNodeName(name));
  const hips = bone("hips"), spine = bone("spine"), chest = bone("chest"), head = bone("head");
  const hipRest = hips.position.clone();
  if (hat) {
    root.position.copy(hat.position);
    root.quaternion.copy(hat.quaternion);
    head.add(hat);
    hat.rotation.set(0,0,0);
    hat.scale.setScalar(1.07/DEALER_SCALE);
    hat.position.set(0,-.56-(.245+.10)/DEALER_SCALE,0);
  } else {
    skin.visible = false;
    root.rotation.y = Math.PI;
    root.visible = false;
  }
  const chains = [-1,1].map(side => {
    const suffix = side>0 ? ".L" : ".R";
    const upper = joint(bone("upper_arm"+suffix)), lower = joint(bone("forearm"+suffix));
    const hand = bone("hand"+suffix);
    return {root,side,upper,lower,hand,a:lower.bone.position.length()*DEALER_SCALE,b:hand.position.length()*DEALER_SCALE,
      thigh:joint(bone("thigh"+suffix)),shin:joint(bone("shin"+suffix))};
  });
  if (!hat) addMitts(chains,root,camera);
  const wardrobe = hat ? accessories(skin,head,chest) : null;
  const wear = wardrobe?.wear ?? (()=>{});
  const setGray = wardrobe?.setGray ?? (()=>{});

  const idle = {breath:0,sway:0,look:0,nod:0,raise:0,fan:0,tilt:0};
  function rest(time,dt,focus,thinking) {
    const left = root.position.x<0;
    const t = time*(left ? .001 : .00091)+(left ? 0 : 3.7);
    const phase = t%14;
    const gesture = (start,duration) =>
      Math.sin(Math.PI*T.MathUtils.clamp((phase-start)/duration,0,1))**2;
    const nod = gesture(.6,.84)+.45*gesture(1.45,.62);
    const glance = gesture(4,2.6);
    idle.fan = gesture(9,2.1);
    idle.tilt = (left ? 1 : -1)*glance;
    const study = thinking ? .7 : .55*idle.fan;
    const bearing = Math.atan2(focus.x-root.position.x,focus.z-root.position.z);
    const look = thinking ? 0 : T.MathUtils.clamp(bearing-root.rotation.y,-.48,.48);
    idle.look = T.MathUtils.damp(idle.look,look*(1-study)+.21*idle.tilt,5,dt);
    idle.nod = T.MathUtils.damp(idle.nod,study*.13+.115*nod,9,dt);
    idle.raise = T.MathUtils.damp(idle.raise,study*.032-.035*idle.fan,7,dt);
    idle.breath = .5+.5*Math.sin(t*1.85+.23*Math.sin(t*.71));
    idle.sway = Math.sin(t*.78)*.024+Math.sin(t*.41)*.014;
    pose();
    return {raise:idle.raise+.014*idle.breath,fan:idle.fan};
  }

  function handTarget(side,grip,reach,weight,raise) {
    const rest = root.localToWorld(vec(side*(.32+.075*idle.fan*weight),1.62+raise,.97));
    if (!grip) return rest;
    const goal = grip.clone().add(vec(side*.168,side*.03,-.035).applyQuaternion(root.quaternion));
    goal.y = Math.max(goal.y,1.56);
    if (!hat) return goal;
    rest.lerp(goal,reach);
    rest.y += .14*Math.sin(reach*Math.PI);
    return rest;
  }

  function pose(stand=0,bend=0,grip=null,reach=0,leanBack=0) {
    hips.position.copy(hipRest);
    const weight = 1-Math.max(stand,reach);
    const raise = weight*(idle.raise+.014*idle.breath);
    if (hat) {
      hips.position.add(vec(0,.2*stand-.08*bend+.019*idle.breath*weight).divideScalar(DEALER_SCALE));
      spine.rotation.set(.37*bend,0,idle.sway*weight);
      chest.rotation.x = .13*bend;
      head.rotation.set(-.28*bend-.065*stand-.29*leanBack+idle.nod*weight,
        idle.look*weight,(idle.sway*.7+.14*idle.tilt)*weight,"YXZ");
    } else {
      root.position.copy(grip).add(vec(0,-2.18,-.55).applyQuaternion(root.quaternion));
      root.position.y = Math.max(root.position.y,.11);
    }
    const goals = chains.map(({side})=>handTarget(side,grip,reach,weight,raise));
    for (const [i,chain] of chains.entries()) {
      reachHand(chain,goals[i]);
      chain.updateSleeve?.();
      if (hat) {
        const angle = 1.31-.44*stand;
        pointBone(chain.thigh,vec(0,-Math.cos(angle),Math.sin(angle)).applyQuaternion(root.quaternion));
        pointBone(chain.shin,vec(0,-1,.04).applyQuaternion(root.quaternion));
      }
    }
  }
  function gesture(side,target,amount=1) {
    const chain = chains.find(item=>item.side===side);
    if (!chain) return;
    amount = T.MathUtils.clamp(amount,0,1);
    if (amount<.001) return;
    const current = world(chain.hand);
    reachHand(chain,current.lerp(target,amount));
    chain.updateSleeve?.();
  }
  function release() {
    const wrists = chains.map(({hand}) => root.worldToLocal(world(hand)));
    const startTilt = head.rotation.clone();
    const startHip = hips.position.clone();
    const startSpine = spine.rotation.clone();
    return elapsed => {
      const t = T.MathUtils.smoothstep(elapsed,60,680);
      const settle = T.MathUtils.smoothstep(elapsed,680,940);
      const retract = T.MathUtils.smoothstep(elapsed,0,350);
      const lower = T.MathUtils.smoothstep(elapsed,220,850);
      spine.rotation.set(T.MathUtils.lerp(startSpine.x,-.92,t)+.05*settle,0,startSpine.z*(1-t));
      head.rotation.set(T.MathUtils.lerp(startTilt.x,-.13,t)+.06*settle,startTilt.y*(1-t),startTilt.z*(1-t));
      hips.position.lerpVectors(startHip,hipRest,t);
      for (const [i,chain] of chains.entries()) {
        const wrist = wrists[i].clone();
        wrist.x = T.MathUtils.lerp(wrist.x,chain.side*.83,retract);
        wrist.z = T.MathUtils.lerp(wrist.z,.15,retract)-.42*lower;
        wrist.y = T.MathUtils.lerp(wrist.y,.46,lower);
        reachHand(chain,root.localToWorld(wrist));
      }
      return settle===1;
    };
  }
  if (hat) pose();
  function cheer(t) {
    const phase = Math.PI*t/3.2;
    const shift = Math.sin(phase+.32);
    const raise = .5-.5*Math.cos(2*phase);
    const pump = .5-.5*Math.cos(4*phase-.55);
    const lean = .14*shift;
    spine.rotation.set(.06-.15*raise,.16*shift,lean,"YXZ");
    chest.rotation.set(-.07*pump,.09*Math.sin(phase),0);
    head.rotation.set(.08-.14*raise+.05*Math.sin(4*phase),-.14*shift,-.65*lean);
    for (const {side,upper,lower,thigh,shin} of chains) {
      const lift = Math.max(0,side*Math.sin(phase+.55))**4;
      pointBone(thigh,vec(side*.25*lift,-1,.85*lift));
      pointBone(shin,vec(0,-1,0));
      pointBone(upper,vec(side,-.72+1.55*raise+.34*pump,.25));
      pointBone(lower,vec(side*.46,.08+1.28*raise+.55*pump,.65));
    }
  }
  function stand(t) {
    const breath = Math.sin(t*1.8);
    const glance = Math.sin(t*.59);
    const facing = orientation(root);
    spine.rotation.set(.025+.015*breath,0,.03*Math.sin(t*.89));
    chest.rotation.set(.02*breath,.065*glance,0);
    head.rotation.set(.05+.035*Math.sin(t*1.19),.23*glance,.035*Math.cos(t*.9),"YXZ");
    for (const {side,upper,lower,thigh,shin} of chains) {
      thigh.bone.quaternion.copy(thigh.bind);
      shin.bone.quaternion.copy(shin.bind);
      pointBone(upper,vec(side*(.75+.065*breath),-1,-.1).applyQuaternion(facing));
      pointBone(lower,vec(side*.06,-1,.73+.12*Math.sin(t*1.34+side)).applyQuaternion(facing));
    }
  }
  function lookAt(target) {
    const local = target.clone().sub(world(head)).normalize()
      .applyQuaternion(orientation(root).invert());
    head.rotation.y = T.MathUtils.clamp(Math.atan2(local.x,local.z),-.62,.62);
    head.rotation.x = T.MathUtils.clamp(-Math.asin(T.MathUtils.clamp(local.y,-1,1)),-.45,.45);
  }
  return {root,pose,rest,release,cheer,stand,gesture,lookAt,wear,setGray};
}
