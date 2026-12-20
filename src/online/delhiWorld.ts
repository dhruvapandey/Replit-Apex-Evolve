import * as THREE from 'three';
import {DELHI_ARENA} from '../game/delhi';
import type {OnlineBuilding,OnlineSnapshot} from './protocol';
import {Batch} from './delhiGeometry';
import {delhiTextures, seededDelhi} from './delhiTextures';
import {indiaGate,streetBlock} from './delhiArchitecture';
import {district,streetFurniture} from './delhiDistrict';
import {StreetPoles} from './delhiPoles';
import {createDelhiDamage} from './delhiDamage';
import {hideoutArt,overlapsHideout} from './delhiHideoutArt';
import { DELHI_HIDEOUTS } from '../game/delhiHideouts';

function atmosphere(scene:THREE.Scene) {
  scene.background = new THREE.Color(0xe9d7ba);
  scene.fog = new THREE.FogExp2(0xe4cfb3,.0058);
  scene.add(new THREE.HemisphereLight(0xd3e7ff,0xe7b990,1.64));
  const sun=new THREE.DirectionalLight(0xffdeaa,3.78);
  sun.position.set(-240,260,165);
  sun.castShadow=true;
  sun.shadow.mapSize.set(2048,2048);
  sun.shadow.normalBias=.105;
  sun.shadow.bias=-.00018;
  Object.assign(sun.shadow.camera,{left:-255,right:255,bottom:-210,top:210,near:60,far:715});
  sun.shadow.camera.updateProjectionMatrix();
  scene.add(sun);
  // Clip-space far plane keeps this sky stationary under translation, including
  // top view and portrait layouts. Wispy high clouds above a dusty horizon.
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1,32,18),new THREE.ShaderMaterial({
    side: THREE.BackSide,depthWrite:false,
    vertexShader:`
      varying vec3 dir;
      void main(){
        dir=position;
        vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);
        gl_Position=p.xyww;
      }`,
    fragmentShader:`
      varying vec3 dir;
      float hash(vec2 p){
        vec3 q=fract(p.xyx*vec3(.1031,.103,.0973)); q+=dot(q,q.yzx+33.33);
        return fract((q.x+q.y)*q.z);
      }
      float noise(vec2 p){
        vec2 i=floor(p),u=fract(p); u=u*u*(3.-2.*u);
        return mix(mix(hash(i),hash(i+vec2(1,0)),u.x),
                   mix(hash(i+vec2(0,1)),hash(i+1.),u.x),u.y);
      }
      void main() {
        vec3 d=normalize(dir);
        float h=max(0.,d.y);
        vec3 sky=mix(vec3(.84,.69,.48),vec3(.075,.3,.62),1.-exp(-h*4.8));
        vec2 p=d.xz/(h+.075)*2.2;
        float cloud=0., amp=.53;
        for(int i=0;i<5;i++){
          cloud+=amp*noise(p); p=mat2(1.78,-1.2,1.2,1.78)*p+12.;amp*=.49;
        }
        sky=mix(sky, vec3(1.,.91,.8),smoothstep(.5,.85,cloud)*.74*smoothstep(.02,.23,h));
        float light=max(dot(d,normalize(vec3(-240.,260.,165.))),0.);
        sky+=vec3(1.,.79,.47)*(.59*pow(light,8.)+2.1*pow(light,170.)+6.*smoothstep(.9997,.9999,light));
        gl_FragColor=vec4(sky,1.);
        #include <colorspace_fragment>
      }`
  }));
  sky.frustumCulled=false;
  sky.renderOrder=100;
  scene.add(sky);
}

function roads(ground:Batch,pavement:Batch,paint:Batch) {
  const {sectors,bridges,cover}=DELHI_ARENA;
  const rng=seededDelhi(3110);
  const curb=0xb4a38e,white=0xd5cdb3,yellow=0xd2a24a,black=0x393a38;
  for(const rect of [...sectors,...bridges]) {
    const w=rect.maxX-rect.minX,d=rect.maxZ-rect.minZ,x=rect.minX+w/2,z=rect.minZ+d/2;
    ground.floor(x,0,z,w,d,0xffffff,[0,0,w/22,d/22]);
    pavement.box(x,-1,z,w,1.97,d,0x786656);
    if(rect.kind!=='bridge')continue;
    for(const edge of [rect.minZ+.15,rect.maxZ-.15]){
      pavement.box(0,.15,edge,w,.32,.48,curb);
      for(let a=-18;a<=18;a+=2) pavement.box(a,.46,edge,.15,.64,.14,black);
      pavement.box(0,.78,edge,w,.09,.13,black);
    }
    for(let i=-16;i<=16;i+=4)paint.floor(i,.012,z,2,.16,white);
  }
  const avenues=[-168,-128,-80,-29,29,80,128,168];
  const cross=[-162,-108,-54,0,54,108,162];
  for(const x of avenues) {
    const half=Math.abs(x)===80?7:Math.abs(x)===29?7:4;
    for(let i=0;i<cross.length-1;i++){
      const z=cross[i]+27;
      for(let j=-3;j<=3;j++)paint.floor(x,.012,z+j*4.2,.15,2.2,white);
      for(const s of [-1,1]) {
        paint.floor(x+s*half,.012,z,.115,32,yellow);
        for(let j=-half+1;j<half;j++)paint.floor(x+j,.012,z+s*14.4,.5,2.25,white);
        paint.floor(x,.012,z+s*12.71,half*2,.18,white);
      }
    }
  }
  for(const z of cross) for(let x=-174;x<176;x+=4) {
    if(Math.abs(x)<=18||avenues.some(v=>Math.abs(v-x)<10))continue;
    paint.floor(x,.012,z,2,.14,white);
  }
  for(const [x,z,w,,d] of cover) {
    const width=w===5?.45:1.65;
    pavement.box(x,.035,z,w+width*2,.15,d+width*2,curb);
    if(w===5)continue;
    for(const s of [-1,1]){
      const count=Math.ceil(d/1.18);
      for(let j=0;j<count;j++)pavement.box(x+s*(w/2+width),.078,z-d/2+(j+.5)*d/count,
        .23,.19,d/count,j%2?black:yellow);
      pavement.box(x,.077,z+s*(d/2+width),w+width*2,.16,.18,0x756e62);
      const drain=x+s*(w/2+width+.4);
      paint.floor(drain,.013,z,.54,1.15,0x292b2b);
      for(let k=-5;k<=5;k++)paint.floor(drain,.016,z+k*.1,.58,.049,0x6c6359);
      for(let j=0;j<42;j++){
        const ox=drain+s*(rng()*rng()*1.9-.16),oz=z+(rng()-.5)*d;
        const length=.046+rng()*.16;
        paint.quad([ox-length,.019,oz],[ox,.025,oz+.04],[ox+length*.2,.019,oz],[ox,.03,oz-.055],
          [0x73522c,0xbc7b36,0x9d6a36,0xb6a475][j%4]);
      }
    }
  }
}

function streetLife(poles:StreetPoles,trees:Batch,rng:()=>number,hideouts:boolean) {
  const tree=(x:number,z:number,h:number)=>{
    const offset=rng()*Math.PI;
    if(hideouts && overlapsHideout(x,z,1.6))return;
    for(let j=0;j<3;j++){
      const a=offset+j*Math.PI/3,dx=Math.sin(a)*h*.49,dz=Math.cos(a)*h*.49;
      trees.quad([x-dx,0,z-dz],[x+dx,0,z+dz],[x+dx,h,z+dz],[x-dx,h,z-dz]);
    }
  };
  for(const [x,z,w,,d] of DELHI_ARENA.cover) {
    if(w===5)continue;
    for(const s of [-1,1]) {
      poles.lamp(x+s*(w*.5+1.4),z-s*d*.28,-s);
      tree(x+s*(w*.5+1.12),z+s*d*.3,6.8+4*rng());
      if(d>24)tree(x+s*(w*.5+1.1),z-.7,7+3*rng());
      tree(x-s*w*.26,z+s*(d*.5+1.13),7+3*rng());
    }
  }
  for(const s of [-1,1])for(let z=-171;z<174;z+=9) {
    if(DELHI_ARENA.bridges.some(b=>z>b.minZ-1&&z<b.maxZ+1))continue;
    tree(s*18.6,z,8+4*rng());
  }
}

export function createDelhiWorld(scene:THREE.Scene,hideouts=false) {
  atmosphere(scene);
  const tex=delhiTextures(),rng=seededDelhi(1411);
  const material=(map:THREE.Texture|null=null)=>new THREE.MeshLambertMaterial({vertexColors:true,map});
  const stone=material(tex.stone),plain=material(),plaque=material(tex.plaque);
  const asphalt=new Batch(),pavement=new Batch(),paint=new Batch(),trees=new Batch(),props=new Batch();
  roads(asphalt,pavement,paint);
  const poles=new StreetPoles(hideouts?overlapsHideout:undefined);
  streetLife(poles,trees,rng,hideouts);
  const skyline=new Batch(),outerWalls=new Batch();
  district(skyline,outerWalls,trees,rng);
  streetFurniture(props,poles);
  // Keep three draw calls for the whole district. Remove only the triangles
  // of a breached site, restoring the original indices on the next round.
  const artwork = [new Batch(), new Batch(), new Batch()];
  const offsets = (hideouts ? DELHI_HIDEOUTS : []).map(site => {
    hideoutArt(artwork[0], artwork[1], artwork[2], [site]);
    return artwork.map(batch => batch.indices.length);
  });
  const buffers = hideouts ? artwork.map((batch, i) => batch.mesh(scene,
    i === 0 ? stone : i === 1 ? material(tex.walls) : plain, i !== 1).geometry.index!) : [];
  const missing = new Set<number>();
  skyline.mesh(scene,plain,false,false);
  outerWalls.mesh(scene,material(tex.walls),false,false);
  poles.mesh(scene,plain,material(tex.signs));
  asphalt.mesh(scene,material(tex.road),false);
  pavement.mesh(scene,plain,false);
  paint.mesh(scene,plain,false);
  props.mesh(scene,plain);
  trees.mesh(scene,new THREE.MeshLambertMaterial({map:tex.tree,alphaTest:.39,side:THREE.DoubleSide,
    emissive:0x20210b}));
  const ripple=tex.road.clone();
  ripple.repeat.set(3,36);
  ripple.colorSpace=THREE.NoColorSpace;
  const water=new THREE.Mesh(new THREE.PlaneGeometry(48,780),
    new THREE.MeshStandardMaterial({color:0x517476,roughness:.3,bumpMap:ripple,bumpScale:.14}));
  water.position.y=-1.28;
  water.rotation.x=-Math.PI/2;
  scene.add(water);
  const blocks=DELHI_ARENA.cover.map(b=>streetBlock(scene,b,tex.walls,tex.stone,plain,rng,hideouts));
  const gates=[-1,1].map(s=>({
    root:indiaGate(scene,s*80,-s*79,stone,plaque,plain),
    piers:blocks.filter((_,i)=>DELHI_ARENA.cover[i][2]===5&&DELHI_ARENA.cover[i][1]===-s*79),
  }));
  const statesById=new Array<OnlineBuilding|undefined>(blocks.length);
  const damage=createDelhiDamage(scene,blocks.map(b=>b.scars),poles);
  return {
    syncBuildings(states:OnlineBuilding[]) {
      if (hideouts) DELHI_HIDEOUTS.forEach((site,i) => {
        const gone = states.some(s => s.id === site.walls[0].id && s.destroyed);
        if (gone === missing.has(i)) return;
        if (gone) missing.add(i); else missing.delete(i);
        buffers.forEach((buffer,j) => {
          const start = offsets[i-1]?.[j] ?? 0, end = offsets[i][j];
          if (gone) buffer.array.fill(0,start,end);
          else buffer.array.set(artwork[j].indices.slice(start,end),start);
          buffer.needsUpdate = true;
        });
      });
      statesById.fill(undefined);
      for(const b of states)if(b.id >= 0)statesById[b.id]=b;
      blocks.forEach((visual,i)=>visual.sync(statesById[i]));
      gates.forEach(g=>g.root.visible=g.piers.every(b=>b.root.visible));
    },
    update(dt:number,snapshot:OnlineSnapshot){ripple.offset.y+=dt*.026;damage.update(dt,snapshot);},
    dispose(){damage.dispose();Object.values(tex).forEach(texture=>texture.dispose());ripple.dispose();},
  };
}
