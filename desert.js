import * as T from "three";

export function desert(shadowMap) {
  const scene = new T.Scene();
  scene.background = new T.Color(0xffc175);
  const camera = new T.OrthographicCamera(-4,4,4,-4,.1,60);
  const sunlight = new T.DirectionalLight(0xffedce,1.75);
  sunlight.position.set(5,8,5);
  scene.add(sunlight,new T.HemisphereLight(0xfffcff,0xffdaa0,2.05));
  const sand = new T.MeshLambertMaterial({color:0xffc175});
  const stone = new T.MeshLambertMaterial({color:0xcd6339});
  const cap = new T.MeshLambertMaterial({color:0xffac62});
  const leaf = new T.MeshLambertMaterial({color:0x399574});
  const cloud = new T.MeshBasicMaterial({color:0xfff5dc});
  const shade = new T.MeshBasicMaterial({color:0x8c4219,map:shadowMap,transparent:true,opacity:.52,depthWrite:false});
  function add(parent,geometry,material,x,y,z) {
    const obj = new T.Mesh(geometry,material);
    obj.position.set(x,y,z);
    parent.add(obj);
    return obj;
  }
  const sky = document.createElement("canvas");
  sky.width = 8;
  sky.height = 256;
  const ctx = sky.getContext("2d");
  const gradient = ctx.createLinearGradient(0,0,0,256);
  gradient.addColorStop(0,"#4ebce9");
  gradient.addColorStop(.55,"#99e2f1");
  gradient.addColorStop(1,"#ffe1ad");
  ctx.fillStyle = gradient;
  ctx.fillRect(0,0,8,256);
  const map = new T.CanvasTexture(sky);
  map.colorSpace = T.SRGBColorSpace;
  add(scene,new T.PlaneGeometry(60,8),new T.MeshBasicMaterial({map}),0,4,-18);
  add(scene,new T.PlaneGeometry(60,60),sand,0,.295,0).rotation.x = -Math.PI/2;
  const plane = new T.PlaneGeometry(1,1);
  function shadow(parent,x,z,w,d) {
    const obj = add(parent,plane,shade,x,.3,z);
    obj.rotation.x = -Math.PI/2;
    obj.scale.set(w,d,1);
  }
  shadow(scene,-.12,0,3.3,2.3);
  const sphere = new T.SphereGeometry(1,16,10);
  const cliff = new T.CylinderGeometry(.74,1,1,8);
  const slab = new T.CylinderGeometry(.84,.8,1,8);
  for (let i=-10;i<=10;i++) {
    const x = i*1.73;
    const h = 1.18+1.6*Math.abs(Math.sin(i*1.24));
    const z = -11+Math.cos(i*2);
    add(scene,cliff,stone,x,.28+h/2,z).scale.set(1.35,h,1);
    add(scene,slab,cap,x,.28+h,z).scale.set(1.32,.19,1.1);
    add(scene,cliff,cap,x,.46,z+1).scale.set(1.8,1.1,1.3);
    if (i%2) for (let j=-1;j<=1;j++) {
      add(scene,sphere,cloud,x+j*.56,3.6+.6*Math.sin(i*3.5),-15).scale.set(.64,j ? .18 : .4,.4);
    }
  }
  const stalk = new T.CapsuleGeometry(.19,1.8,5,10);
  const pebble = new T.DodecahedronGeometry(1);
  const wings = [-1,1].map(side=>{
    const group = new T.Group();
    scene.add(group);
    for (let i=0;i<4;i++) {
      const plant = new T.Group();
      group.add(plant);
      plant.position.set(side*i*2.9,.295,-1.3-i%2*3);
      plant.scale.setScalar((side<0 ? .89 : .67)+i%2*.4);
      add(plant,stalk,leaf,0,1,0);
      for (const sign of [-1,1]) {
        const y = sign===side ? .77 : 1.16;
        const arm = add(plant,stalk,leaf,sign*.28,y,0);
        arm.rotation.z = Math.PI/2;
        arm.scale.set(.78,.32,.78);
        add(plant,stalk,leaf,sign*.52,y+.31,0).scale.set(.8,.4,.8);
      }
      shadow(plant,-.18,0,2.6,1);
      add(plant,pebble,stone,.4,.14,.23).scale.set(.32,.21,.26);
      add(plant,pebble,cap,-.3,.08,.5).scale.set(.2,.14,.16);
    }
    return group;
  });
  for (let i=0;i<48;i++) {
    const x = 10*Math.sin(i*19.7);
    add(scene,pebble,i%2 ? cap : stone,x,.32,5*Math.cos(i*7)).scale.set(.07,.035,.055);
  }
  function fit(aspect,shop) {
    const landscape = shop && aspect>=1.1;
    camera.top = shop && !landscape ? 5.1 : Math.max(3.65,1.8/aspect);
    camera.bottom = -camera.top;
    camera.right = camera.top*aspect;
    camera.left = -camera.right;
    const x = landscape ? camera.right*.44 : 0;
    const y = shop && !landscape ? -.35 : 2.12;
    camera.position.set(x,y+3.1,24);
    camera.lookAt(x,y,0);
    camera.updateProjectionMatrix();
    wings.forEach((wing,i)=>wing.position.x=(i ? 1 : -1)*Math.min(4,Math.max(1.7,camera.right*.75)));
  }
  return {scene,camera,fit};
}
