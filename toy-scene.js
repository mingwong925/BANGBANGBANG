import * as T from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { effects } from "./effects.js";
import { createDealer, mittenGeometry } from "./dealer.js";
import { drawCardIcon } from "./card-icons.js";
import { catalog } from "./fashion.js";
import { desert } from "./desert.js";
import dealerUrl from "./assets/models/dealer.glb?url";
import setUrl from "./assets/models/sundown.glb?url";
import streetUrl from "./assets/street-background.webp?url";

const cream = new T.MeshStandardMaterial({color:0xffe3ac});
const white = new T.MeshLambertMaterial({color:0xeee6e1});
const mitten = mittenGeometry(.58);
function roundedCard(width,height,radius,depth=0) {
  const x = width/2-radius, y = height/2-radius;
  const outline = new T.Shape();
  outline.absarc(x,y,radius,0,Math.PI/2);
  outline.absarc(-x,y,radius,Math.PI/2,Math.PI);
  outline.absarc(-x,-y,radius,Math.PI,Math.PI*1.5);
  outline.absarc(x,-y,radius,Math.PI*1.5,Math.PI*2);
  outline.closePath();
  const geometry = depth
    ? new T.ExtrudeGeometry(outline,{depth,bevelEnabled:false,curveSegments:6}).translate(0,0,-depth/2)
    : new T.ShapeGeometry(outline,6);
  const {position,uv} = geometry.attributes;
  for (let i=0;i<position.count;i++) {
    uv.setXY(i,position.getX(i)/width+.5,position.getY(i)/height+.5);
  }
  return geometry;
}
const back = roundedCard(.41,.61,.052,.014);
const face = roundedCard(.37,.57,.032);
const print = document.createElement("canvas");
print.width = 256;
print.height = 394;
const ink = print.getContext("2d");
ink.fillStyle = "#26395e";
ink.fillRect(0,0,print.width,print.height);
ink.fillStyle = "#ffbf49";
for (let i = 0; i < 10; i++) {
  const a = i*Math.PI/5, r = i%2 ? 39 : 86;
  ink.lineTo(128+Math.sin(a)*r,197-Math.cos(a)*r);
}
ink.fill();
const pattern = new T.CanvasTexture(print);
pattern.colorSpace = T.SRGBColorSpace;
pattern.anisotropy = 4;
const navy = new T.MeshLambertMaterial({map:pattern});

function mesh(parent, geometry, mat, x, y, z) {
  const obj = new T.Mesh(geometry, mat);
  obj.position.set(x, y, z);
  parent.add(obj);
  return obj;
}

function cardBack(parent, x, y, z) {
  const card = mesh(parent, back, cream, x, y, z);
  mesh(card,face,navy,0,0,.008);
  return card;
}

function surfaceTexture(wood) {
  const size = 512;
  const pixels = new Uint8Array(size*size*4);
  for (let y=0; y<size; y++) {
    for (let x=0; x<size; x++) {
      const u = x*2*Math.PI/size, v = y*2*Math.PI/size;
      const wave = Math.sin(13*v+1.8*Math.cos(u*2)+Math.sin(3*u+4*v));
      const grain = wood ? 14*wave+9*Math.sin(71*v+wave*6+Math.cos(u)) : 0;
      const shade = 222+grain+(Math.random()-.5)*(wood ? 18 : 59);
      const i = 4*(y*size+x);
      pixels[i] = pixels[i+1] = pixels[i+2] = shade;
      pixels[i+3] = 255;
    }
  }
  const texture = new T.DataTexture(pixels,size,size);
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.magFilter = T.LinearFilter;
  texture.minFilter = T.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

function finishSet(set) {
  const grain = surfaceTexture(true), fiber = surfaceTexture(false);
  set.updateMatrixWorld(true);
  const point = new T.Vector3();
  set.traverse(obj => {
    if (!obj.isMesh) return;
    const name = obj.material.name;
    const wood = /^(Oak|Walnut|Timber|Barn)/.test(name);
    if (!wood && !["Felt","Leather","Suede","Dust"].includes(name)) return;
    const positions = obj.geometry.attributes.position;
    const uv = new T.BufferAttribute(new Float32Array(positions.count*2),2);
    for (let i=0; i<positions.count; i++) {
      point.fromBufferAttribute(positions,i).applyMatrix4(obj.matrixWorld);
      const {x,y,z} = point;
      uv.setXY(i,(x+z*.3)*.55,(z+y*1.6+x*.08)*.55);
    }
    obj.geometry.setAttribute("uv",uv);
    obj.material.map = wood ? grain : fiber;
  });
}

function cardMaterial(label, icon, ink) {
  const sheet = document.createElement("canvas");
  sheet.width = 768;
  sheet.height = 1120;
  const ctx = sheet.getContext("2d");
  ctx.scale(2,2);
  const paper = ctx.createLinearGradient(0,0,384,560);
  paper.addColorStop(0,"#fffbec");
  paper.addColorStop(.6,"#fff1da");
  paper.addColorStop(1,"#efd3ad");
  ctx.fillStyle = paper;
  ctx.fillRect(0,0,384,560);
  ctx.strokeStyle = "#c89860";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.roundRect(18,18,348,524,30);
  ctx.stroke();
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(26,26,332,508,22);
  ctx.stroke();
  for (let i=0; i<32; i++) {
    const a = Math.PI*i/16;
    ctx.beginPath();
    ctx.moveTo(192+Math.sin(a)*116,280+Math.cos(a)*116);
    ctx.lineTo(192+Math.sin(a)*(i%2 ? 125 : 141),280+Math.cos(a)*(i%2 ? 125 : 141));
    ctx.stroke();
  }
  ctx.textAlign = "center";
  ctx.fillStyle = ink;
  ctx.font = '700 84px "Microsoft JhengHei", "Noto Sans TC", sans-serif';
  ctx.fillText(label,192,123,306);
  ctx.save();
  ctx.translate(67,155);
  ctx.scale(2.5,2.5);
  drawCardIcon(ctx,icon,ink);
  ctx.restore();
  ctx.font = "bold 36px Georgia";
  ctx.fillText("★   •   ★",192,485);
  const map = new T.CanvasTexture(sheet);
  map.colorSpace = T.SRGBColorSpace;
  const material = new T.MeshBasicMaterial({map});
  // Keep fine strokes legible when the hand is reduced to phone size.
  material.onBeforeCompile = shader=>{
    shader.fragmentShader = shader.fragmentShader.replace("#include <map_fragment>",
      "diffuseColor *= texture2D(map, vMapUv, -0.65);");
  };
  return material;
}

function matteWinner(root) {
  root.traverse(obj => {
    if (!obj.isMesh) return;
    const {color,map} = obj.material;
    obj.material = new T.MeshLambertMaterial({color:color.clone().multiplyScalar(obj.isSkinnedMesh ? 1.02 : .76),map});
  });
}

function buildWinnerStage(stage,shadowMap) {
  const matte = color => new T.MeshLambertMaterial({color});
  const brass = matte(0xe29939);
  const velvet = matte(0x912138);
  const teal = matte(0x124652);
  const bulbs = new T.MeshBasicMaterial({color:0xffedaf});
  const bulb = new T.SphereGeometry(.052,10,8);
  const wood = surfaceTexture(true);
  const plank = new T.BoxGeometry(36,.12,.54);
  const boards = [0x773e29,0x82462b,0x6c3926].map(color => new T.MeshLambertMaterial({color,map:wood}));
  for (let i=0;i<18;i++) mesh(stage,plank,boards[i%3],0,-.45,-3+i*.55);

  function curtain(width,folds,depth) {
    const fabric = new T.PlaneGeometry(width,12,folds*12,24);
    const p = fabric.attributes.position;
    for (let i=0;i<p.count;i++) {
      const a = p.getX(i)*folds*2*Math.PI/width;
      p.setZ(i,depth*(Math.cos(a)+.16*Math.sin(2*a)));
    }
    fabric.computeVertexNormals();
    return fabric;
  }
  mesh(stage,curtain(36,50,.13),teal,0,5.5,-2.9);
  const wing = curtain(6,8,.22);
  const star = new T.Shape();
  star.moveTo(0,1);
  for (let i=1;i<10;i++) {
    const a = i*Math.PI/5, r = i%2 ? .45 : 1;
    star.lineTo(r*Math.sin(a),r*Math.cos(a));
  }
  star.closePath();
  const badge = new T.ExtrudeGeometry(star,{depth:.06,bevelSize:.035,bevelThickness:.03,bevelSegments:2});
  const sides = [-1,1].map(side => {
    const group = new T.Group();
    stage.add(group);
    mesh(group,wing,velvet,side*3,5.5,-1.9);
    mesh(group,new T.CylinderGeometry(.045,.045,10,12),brass,0,4.5,-1.66);
    for (let i=0;i<3;i++) {
      const ornament = mesh(group,badge,brass,side*(i===1 ? 1.1 : .53),1.35+i*1.48,-1.45);
      ornament.scale.setScalar(i===1 ? .51 : .31);
      ornament.rotation.z = side*.17;
    }
    return group;
  });
  const cord = [];
  for (let i=-36;i<=36;i++) {
    const x = i*.42;
    const y = 5.18-1.11*Math.sin(x*.68)**2;
    cord.push(new T.Vector3(x,y,-1.18));
    mesh(stage,bulb,bulbs,x,y-.07,-1.18).scale.setScalar(1.45);
  }
  mesh(stage,new T.TubeGeometry(new T.CatmullRomCurve3(cord),216,.018,6),brass,0,0,0);

  const disc = (radius,height,y,material) =>
    mesh(stage,new T.CylinderGeometry(radius,radius,height,80),material,0,y,0);
  disc(1.96,.12,-.33,brass);
  disc(1.89,.44,-.05,teal);
  disc(1.94,.1,.22,brass);
  disc(1.79,.03,.285,velvet);
  for (let i=-10;i<=10;i++) {
    mesh(stage,bulb,bulbs,1.89*Math.sin(i*.15),-.05,1.89*Math.cos(i*.15));
  }
  const shadow = mesh(stage,new T.PlaneGeometry(2.5,1.7),
    new T.MeshBasicMaterial({map:shadowMap,color:0x21081a,transparent:true,opacity:.72}),0,.305,0);
  shadow.rotation.x = -Math.PI/2;
  const glow = new T.PointLight(0xffbc58,12,7);
  glow.position.set(0,2,-1.6);
  stage.add(glow);
  return halfWidth => sides.forEach((group,i) => {
    group.position.x = (i ? 1 : -1)*T.MathUtils.clamp(.65*halfWidth,1.54,4);
  });
}

export async function createScene(onAssetLoaded) {
  const renderer = new T.WebGLRenderer({canvas:document.querySelector("canvas"), antialias:true});
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  const scene = new T.Scene();
  const room = new RoomEnvironment();
  const pmrem = new T.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(room).texture;
  scene.environmentIntensity = .44;
  room.dispose();
  pmrem.dispose();
  const camera = new T.PerspectiveCamera(66,1,.03,110);
  camera.position.set(0,2.85,2.58);
  camera.rotation.x = -.25;
  scene.add(camera, new T.HemisphereLight(0xfff1ff,0xffc1ab,1.52));
  const sun = new T.DirectionalLight(0xffe5ca,2.08);
  sun.position.set(6,8,3);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera,{left:-13,right:16,bottom:-10,top:16,far:45});
  sun.shadow.mapSize.set(2048,2048);
  sun.shadow.normalBias = .015;
  scene.add(sun);
  const loader = new GLTFLoader();
  const assets = [loader.loadAsync(setUrl),new T.TextureLoader().loadAsync(streetUrl),loader.loadAsync(dealerUrl)];
  const [{scene:set},street,{scene:dealer}] = await Promise.all(assets.map(async promise=>{
    const asset = await promise;
    onAssetLoaded();
    return asset;
  }));
  street.colorSpace = T.SRGBColorSpace;
  scene.background = street;
  finishSet(set);
  scene.add(set);
  const gun = set.getObjectByName("SixShooter");
  gun.traverse(obj => {
    if (obj.isMesh) obj.material = new T.MeshLambertMaterial({color:obj.material.color});
  });
  const pov = createDealer(dealer,null,camera);
  scene.add(pov.root);
  const stage = new T.Scene();
  stage.background = new T.Color(0x102635);
  stage.environment = scene.environment;
  stage.environmentIntensity = .44;
  const spotlight = sun.clone();
  spotlight.castShadow = false;
  const stageCamera = new T.OrthographicCamera(-4,4,4,-4,.1,30);
  stageCamera.position.set(0,4.25,10);
  stageCamera.lookAt(0,2.25,0);
  const hatMount = new T.Group();
  const champion = createDealer(dealer,hatMount);
  matteWinner(champion.root);
  champion.root.position.y = -.01;
  const names = ["Scout","Ace"];
  const hats = [null,...names.map(name=>{
    const hat = set.getObjectByName(name+"Hat").clone();
    matteWinner(hat);
    hat.position.set(0,0,0);
    hat.rotation.set(0,0,0);
    hat.scale.setScalar(1);
    return hat;
  })];
  const tints = new Map(catalog.filter(item=>item.slot==="skin").map(item=>[item.id,new T.Color(item.color)]));
  const whiteSkin = new T.Color(0xffffff);
  const tintOf = player=>tints.get(player.equipped?.skin) ?? whiteSkin;
  function newHat(item) {
    const hat = new T.Group();
    function piece(geometry,y,color=item.color,x=0,z=0) {
      const mesh = new T.Mesh(geometry,new T.MeshLambertMaterial({color}));
      mesh.position.set(x,y,z);
      hat.add(mesh);
      return mesh;
    }
    if (item.id==="top") {
      piece(new T.CylinderGeometry(.89,.88,.085,40),2.85);
      piece(new T.CylinderGeometry(.64,.58,.78,40),3.25);
      piece(new T.CylinderGeometry(.61,.60,.16,40),3,0xc63247);
      piece(new T.BoxGeometry(.2,.15,.055),3,0xffc43b,0,.61);
    } else if (item.id==="beanie") {
      piece(new T.SphereGeometry(.78,36,20,0,Math.PI*2,0,Math.PI/2),2.82).scale.y = .86;
      piece(new T.TorusGeometry(.69,.115,12,40),2.86,0xffedcd).rotation.x = Math.PI/2;
      piece(new T.SphereGeometry(.18,18,12),3.58,0xffedcd);
    } else {
      piece(new T.CylinderGeometry(.63,.55,.26,32),3.05);
      piece(new T.TorusGeometry(.57,.05,10,32),2.96,0xe18919).rotation.x = Math.PI/2;
      for (let i=0;i<8;i++) {
        const x = .55*Math.sin(i*Math.PI/4), z = .55*Math.cos(i*Math.PI/4);
        piece(new T.ConeGeometry(.25,.43,6),3.36,item.color,x,z);
        piece(new T.SphereGeometry(.066,12,8),3.57,0xffea93,x,z);
        piece(new T.OctahedronGeometry(.115),3.1,i%2 ? 0x198fc6 : 0xe22a41,x*1.13,z*1.13);
      }
    }
    return hat;
  }
  const premium = catalog.filter(item=>item.slot==="hat");
  for (const item of premium) {
    if (!item.model) {
      hats.push(newHat(item));
      continue;
    }
    const special = hats[item.model].clone();
    special.traverse(obj=>{
      if (!obj.isMesh) return;
      obj.material = obj.material.clone();
      const c = obj.material.color;
      if (c.r<.55 || c.g<.26) c.set(item.color);
    });
    hats.push(special);
  }
  function hatIndex(player) {
    const index = premium.findIndex(item=>item.id===player.equipped?.hat);
    return index<0 ? 0 : 3+index;
  }
  const skin = champion.root.getObjectByProperty("isSkinnedMesh",true).material;
  const originalSkin = skin.color.clone();
  const thumbnails = new Map();
  function thumbnail(item) {
    if (thumbnails.has(item.id)) return thumbnails.get(item.id);
    const equipped = {[item.slot]:item.id};
    champion.wear(equipped);
    const studio = new T.Scene();
    const light = new T.DirectionalLight(0xfff4d9,2.2);
    light.position.set(-3,5,4);
    studio.add(light,new T.HemisphereLight(0xffffff,0xffccbb,1.65));
    const camera = new T.OrthographicCamera(-1,1,1,-1,.01,30);
    camera.position.z = 10;
    let product;
    if (item.slot==="skin") {
      product = new T.Group();
      product.add(new T.Mesh(new T.SphereGeometry(.78,32,24),new T.MeshLambertMaterial({color:item.color})));
      for (const side of [-1,1]) {
        const eye = new T.Mesh(new T.SphereGeometry(.065,12,10),new T.MeshLambertMaterial({color:0x231c29}));
        eye.scale.y = 2;
        eye.position.set(side*.25,-.11,.725);
        product.add(eye);
      }
    } else if (item.slot==="shirt") {
      // Render only the fabric on the undeformed character mesh.
      const material = new T.MeshLambertMaterial();
      material.defines = {PRODUCT_ONLY:1};
      material.onBeforeCompile = skin.onBeforeCompile;
      product = new T.Mesh(champion.root.getObjectByProperty("isSkinnedMesh",true).geometry,material);
      product.scale.setScalar(2.58);
      product.position.y = -.96;
    } else {
      product = (item.slot==="hat" ? hats[hatIndex({equipped})] : champion.root.getObjectByName(item.slot)).clone();
      product.remove(...product.children.filter(child=>!child.visible));
      product.scale.setScalar(1);
      const bounds = new T.Box3().setFromObject(product,true);
      const size = bounds.getSize(new T.Vector3());
      product.position.sub(bounds.getCenter(new T.Vector3()));
      camera.zoom = 1.78/Math.max(size.x,size.y);
      camera.updateProjectionMatrix();
    }
    const pivot = new T.Group();
    pivot.rotation.set(item.slot==="shirt" ? .12 : .32,-.32,0);
    pivot.add(product);
    studio.add(pivot);
    const n = 160;
    const target = new T.WebGLRenderTarget(n,n,{colorSpace:T.SRGBColorSpace,samples:4});
    const pixels = new Uint8Array(n*n*4);
    const alpha = renderer.getClearAlpha();
    renderer.setClearAlpha(0);
    renderer.setRenderTarget(target);
    renderer.render(studio,camera);
    renderer.setRenderTarget(null);
    renderer.setClearAlpha(alpha);
    renderer.readRenderTargetPixels(target,0,0,n,n,pixels);
    target.dispose();
    if (item.slot==="shirt") product.material.dispose();
    if (item.slot==="skin") for (const mesh of product.children) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = n;
    const ctx = canvas.getContext("2d");
    const image = ctx.createImageData(n,n);
    for (let y=0;y<n;y++) image.data.set(pixels.subarray(y*n*4,(y+1)*n*4),(n-1-y)*n*4);
    ctx.putImageData(image,0,0);
    const url = canvas.toDataURL();
    thumbnails.set(item.id,url);
    return url;
  }
  let quality = 2;
  let gentle = false;
  stage.add(champion.root,spotlight,new T.HemisphereLight(0xfff1ff,0xffc1ab,1.52));
  let celebrationStart = null;
  const actors = names.map(name => {
    const hat = set.getObjectByName(name+"Hat");
    const {root,pose,rest,release,wear,setGray} = createDealer(dealer,hat);
    hat.clear();
    const wardrobe = hats.map(option=>option?.clone());
    hat.add(...wardrobe.slice(1));
    scene.add(root);
    const cards = [0,1,2,3].map(i => {
      const card = cardBack(root,0,1.66,1.04-i*.019);
      card.userData.offset = 0;
      card.scale.setScalar(.87);
      return card;
    });
    const colors = [];
    root.traverse(obj => {
      if (!obj.isMesh) return;
      obj.material = obj.material.clone();
      if (obj.isSkinnedMesh) {
        obj.material.roughness = 1;
        obj.material.metalness = 0;
        obj.material.roughnessMap = null;
        obj.material.envMapIntensity = .15;
        obj.material.color.multiplyScalar(.91);
      }
      const {color} = obj.material;
      const gray = new T.Color().setScalar(.21*color.r+.72*color.g+.07*color.b);
      colors.push({color,base:color.clone(),gray,skin:obj.isSkinnedMesh});
    });
    const chair = set.getObjectByName(name+"Seat");
    return {root,chair,cards,pose,rest,release,wear,setGray,colors,wardrobe,gray:0,home:root.position.clone(),yaw:root.rotation.y};
  });
  let deck;
  for (let i=0; i<5; i++) {
    deck = cardBack(scene,-1.09,1.30+i*.017,-.62);
    deck.rotation.set(-Math.PI/2,0,.23+i*.013);
  }
  gun.scale.setScalar(.72);
  const shade = new T.MeshBasicMaterial({color:0x1a0f20,transparent:true,depthWrite:false});
  const contact = mesh(scene,new T.PlaneGeometry(2.3,1.3),shade,.17,1.285,.68);
  contact.rotation.set(-Math.PI/2,0,-.52);
  const fade = document.createElement("canvas");
  fade.width = fade.height = 128;
  const brush = fade.getContext("2d");
  const gradient = brush.createRadialGradient(64,64,0,64,64,64);
  gradient.addColorStop(0,"#fff");
  gradient.addColorStop(1,"#fff0");
  brush.fillStyle = gradient;
  brush.fillRect(0,0,128,128);
  shade.map = new T.CanvasTexture(fade);
  const west = desert(shade.map);
  let atHome = false, shopping = false;
  function styleChampion(player) {
    const hat = hats[hatIndex(player)];
    hatMount.clear();
    if (hat) {
      hat.visible = true;
      hatMount.add(hat);
    }
    skin.color.copy(originalSkin).multiply(tintOf(player));
    champion.wear(player.equipped);
  }
  let fitStage;
  scene.traverse(obj => {
    if (obj.isMesh && obj !== contact) obj.castShadow = obj.receiveShadow = true;
  });
  const hands = [-1,1].map(() => mesh(camera, mitten, white,0,0,0));
  const cards = [];
  const textures = new Map();
  const geometry = roundedCard(1,1.46,.125,.045);
  const hand = document.querySelector("#hand");
  const players = document.querySelector("#players");
  const header = document.querySelector("header");
  function placeOpponents() {
    const halfWidth = camera.aspect*Math.tan(T.MathUtils.degToRad(camera.fov/2));
    const angle = T.MathUtils.degToRad(T.MathUtils.clamp(23+59*(halfWidth-.49),23,60));
    actors.forEach((actor,i) => {
      const {root,chair,home} = actor;
      const yaw = i ? -angle : angle;
      const delta = yaw-actor.yaw;
      home.applyAxisAngle(T.Object3D.DEFAULT_UP,delta);
      chair.position.applyAxisAngle(T.Object3D.DEFAULT_UP,delta);
      chair.rotation.y = yaw;
      root.position.copy(home);
      root.rotation.y = yaw;
      actor.yaw = yaw;
    });
  }
  function resize() {
    renderer.setPixelRatio(Math.min(devicePixelRatio,quality));
    renderer.setSize(innerWidth,innerHeight,false);
    camera.aspect = innerWidth/innerHeight;
    stageCamera.right = Math.max(1.95,3.75*camera.aspect);
    stageCamera.left = -stageCamera.right;
    stageCamera.top = stageCamera.right/camera.aspect;
    stageCamera.bottom = -stageCamera.top;
    stageCamera.updateProjectionMatrix();
    fitStage?.(stageCamera.right);
    west.fit(camera.aspect,shopping);
    camera.fov = Math.max(66,T.MathUtils.radToDeg(2*Math.atan(.49/camera.aspect)));
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    // Match the street's vanishing point to the projected horizon of the table.
    const horizon = .5 + Math.tan(camera.rotation.x)/(2*Math.tan(T.MathUtils.degToRad(camera.fov/2)));
    const ratio = camera.aspect*street.image.height/street.image.width;
    const span = Math.min(1/ratio,.46/(1-horizon));
    street.repeat.set(span*ratio,span);
    street.offset.set(T.MathUtils.clamp(.435-street.repeat.x/2,0,1-street.repeat.x),.46-span*(1-horizon-.04));
    placeOpponents();
    layout();
  }
  function layout() {
    const halfHeight = Math.tan(T.MathUtils.degToRad(camera.fov/2));
    // Keep the hand in front of the felt without changing its screen-space size.
    const handDepth = Math.min(.8,.74/halfHeight);
    const unit = 2*halfHeight/innerHeight;
    const headerBottom = header.getBoundingClientRect().bottom;
    actors.forEach(({root},i) => {
      const p = new T.Vector3(root.position.x,4.05,root.position.z).project(camera);
      const label = players.children[i];
      if (!label) return;
      const x = T.MathUtils.clamp((1+p.x)*50,23,77);
      label.style.left = `${x}%`;
      label.style.top = `max(${(1-p.y)*50}%, ${headerBottom+label.offsetHeight+10}px)`;
    });
    const rect = hand.getBoundingClientRect();
    const w = Math.min(rect.height/1.46,innerWidth*.84/Math.max(3,cards.length));
    const y = innerHeight/2 - rect.top - rect.height/2;
    cards.forEach((card,i) => {
      const offset = i-(cards.length-1)/2;
      const depth = handDepth*(1-i*.009);
      hand.children[i].style.width = `${w*.94}px`;
      card.position.set(offset*w*.94*unit*depth,(y-offset**2*w*.09)*unit*depth,-depth);
      card.rotation.z = -offset*.14;
      card.scale.setScalar(unit*w*depth);
    });
    hands.forEach((palm,i) => {
      palm.visible = cards.length>0;
      const size = w*unit*handDepth;
      palm.position.set((i?1:-1)*(.24+cards.length*.44)*size,(y-w*.55)*unit*handDepth,-.99*handDepth);
      palm.scale.setScalar(1.93*size);
      palm.rotation.z = i ? .51 : -.51;
    });
  }
  resize();
  window.addEventListener("resize",resize);
  function faceTexture({name,icon,ink}) {
    if (!textures.has(name)) textures.set(name,cardMaterial(name,icon,ink));
    return textures.get(name);
  }
  const cardFace = info => new T.Mesh(geometry,faceTexture(info));
  const ray = new T.Raycaster();
  const motion = effects({scene,camera,gun,shade,contact,actors,pov,cards,hands,deck,cardFace});
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  function animateHome(time) {
    const seconds = time*.001;
    const cycle = seconds%20;
    const reduced = gentle || reducedMotion.matches;
    const fade = (start,end)=>T.MathUtils.smoothstep(cycle,start,end);
    const rightLift = reduced ? 0 : fade(2,2.7)*(1-fade(4.1,4.9));
    const wave = reduced ? 0 : fade(6.4,7.1)*(1-fade(8.3,9));
    const glanceLeft = reduced ? 0 : fade(10,10.6)*(1-fade(11.4,12));
    const glanceRight = reduced ? 0 : fade(12.4,13)*(1-fade(14,14.6));
    const stretch = reduced ? 0 : fade(16,16.7)*(1-fade(17.5,18.2));
    champion.stand(reduced ? 0 : seconds);
    const sway = reduced ? 0 : Math.sin(seconds*.58);
    champion.root.position.x = .018*sway;
    champion.root.position.y = -.01+(reduced ? 0 : .012*Math.sin(seconds*1.3));
    champion.root.rotation.y = .025*sway;
    champion.root.rotation.x = reduced ? 0 : .008*Math.sin(seconds*.83);
    champion.root.rotation.z = reduced ? 0 : .006*Math.sin(seconds*.47);
    champion.root.updateMatrixWorld(true);
    const point = (x,y,z)=>champion.root.localToWorld(new T.Vector3(x,y,z));
    const rightLiftTarget = point(-.8,1.92,.88);
    const waveTarget = point(.96,2.08,.18);
    waveTarget.x += wave*.14*Math.sin(seconds*11);
    champion.gesture(-1,rightLiftTarget,rightLift);
    champion.gesture(1,waveTarget,wave);
    champion.gesture(-1,point(-.82,1.86,.9),stretch*.45);
    champion.gesture(1,point(.82,1.86,.9),stretch*.45);
    const cameraPoint = west.camera.getWorldPosition(new T.Vector3());
    const lookTarget = cameraPoint
      .lerp(point(-1.8,2.35,.2),glanceLeft)
      .lerp(point(1.8,2.35,.2),glanceRight)
      .lerp(rightLiftTarget,rightLift*.25);
    champion.lookAt(lookTarget);
    champion.root.updateMatrixWorld(true);
  }
  let current = 0, previousTime = performance.now();
  renderer.setAnimationLoop(time => {
    const dt = T.MathUtils.clamp((time-previousTime)/1000,0,.1);
    previousTime = time;
    if (atHome) {
      if (shopping) {
        champion.root.position.x = 0;
        champion.root.position.y = -.01;
        champion.root.rotation.x = 0;
        champion.root.rotation.z = 0;
        champion.stand(gentle || reducedMotion.matches ? 0 : time*.001);
      } else animateHome(time);
      renderer.render(west.scene,west.camera);
      return;
    }
    if (celebrationStart !== null) {
      champion.cheer(gentle || reducedMotion.matches ? 1.6 : 1.5*(time-celebrationStart)/1000);
      renderer.render(stage,stageCamera);
      return;
    }
    const focus = actors[current-1]?.home ?? camera.position;
    actors.forEach((actor,i) => {
      const {root,colors} = actor;
      const elapsed = time-root.userData.hitAt;
      const recoil = root.userData.out && elapsed>=0 && elapsed<420
        ? -.35*Math.sin(Math.PI/2*Math.min(elapsed/85,1))*(1-T.MathUtils.smoothstep(elapsed,85,420)) : 0;
      root.rotation.x = gentle || reducedMotion.matches ? 0 : recoil;
      const gray = root.userData.out ? T.MathUtils.clamp(elapsed/520,0,1) : 0;
      if (actor.gray !== gray) {
        actor.gray = gray;
        for (const {color,base,gray:muted} of colors) color.lerpColors(base,muted,gray);
        actor.setGray(gray);
      }
      root.position.y = 1.22*(1-Math.cos(root.rotation.x));
      const shift = -.62*Math.sin(root.rotation.x);
      root.position.x = actor.home.x+shift*Math.sin(actor.yaw);
      root.position.z = actor.home.z+shift*Math.cos(actor.yaw);
      if (!root.userData.out && !actor.shooting && !gentle && !reducedMotion.matches) {
        const thinking = current===i+1 && actor.cards.some(card => card.visible);
        const {raise,fan} = actor.rest(time,dt,focus,thinking);
        actor.cards.forEach(card => {
          card.position.y = 1.66+raise;
          card.position.x = card.userData.offset*(.17+.045*fan);
          card.rotation.z = -card.userData.offset*(.22+.09*fan);
        });
      } else if (actor.relax?.(elapsed)) actor.relax = null;
    });
    motion.tick(time);
    cards.forEach((card,i) => {
      const button = hand.children[i];
      const raised = button.matches(":enabled:is(:hover,:focus-visible)");
      card.rotation.x += ((raised ? -.23 : 0)-card.rotation.x)*.2;
    });
    renderer.render(scene,camera);
  });
  return {
    ...motion,
    thumbnail,
    settings(pixelRatio,reduce) {
      quality = pixelRatio;
      gentle = reduce;
      resize();
    },
    dress(players) {
      white.color.set(0xeee6e1).multiply(tintOf(players[0]));
      pov.root.children.filter(obj=>obj.isMesh).forEach(obj=>obj.material.color.copy(white.color));
      actors.forEach((actor,i)=>{
        const {equipped} = players[i+1];
        const hat = hatIndex(players[i+1]);
        actor.wardrobe.forEach((option,j)=>{ if (option) option.visible = j===hat; });
        actor.gray = 0;
        actor.setGray(0);
        for (const item of actor.colors) {
          if (item.skin) {
            item.original ??= item.base.clone();
            item.base.copy(item.original).multiply(tintOf(players[i+1]));
          }
          item.color.copy(item.base);
        }
        actor.wear(equipped);
      });
    },
    rotateModel(angle) { champion.root.rotation.y = angle; },
    home(player,shop=false) {
      if (!shop) champion.root.rotation.y = 0;
      atHome = true;
      shopping = shop;
      west.fit(camera.aspect,shopping);
      west.scene.add(champion.root);
      styleChampion(player);
    },
    celebrate(player) {
      champion.root.rotation.y = 0;
      atHome = false;
      stage.add(champion.root);
      fitStage ??= buildWinnerStage(stage,shade.map);
      fitStage(stageCamera.right);
      styleChampion(player);
      celebrationStart = performance.now();
    },
    reset() {
      atHome = false;
      celebrationStart = null;
      motion.reset();
    },
    layout,
    pickSeat(x,y) {
      ray.setFromCamera(new T.Vector2(x/innerWidth*2-1,1-y/innerHeight*2),camera);
      return actors.findIndex(({root}) => !root.userData.out && ray.intersectObject(root).length)+1;
    },
    update(seats, handData,activeSeat) {
      current = activeSeat;
      pov.root.userData.out = !seats[0].alive;
      actors.forEach(({root,cards},i) => {
        if (!seats[i+1].alive && !root.userData.out) root.userData.hitAt = -Infinity;
        root.userData.out = !seats[i+1].alive;
        const count = root.userData.out ? 0 : Math.min(cards.length,seats[i+1].hand.length);
        cards.forEach((card,j) => {
          card.visible = j<count;
          const offset = j-(count-1)/2;
          card.userData.offset = offset;
          card.position.x = offset*.17;
          card.rotation.z = -offset*.22;
        });
      });
      while (cards.length>handData.length) camera.remove(cards.pop());
      handData.forEach((info,i) => {
        if (!cards[i]) {
          const card = cardFace(info);
          cards.push(card);
          camera.add(card);
        }
        cards[i].visible = true;
        cards[i].material = faceTexture(info);
      });
      layout();
    }
  };
}
