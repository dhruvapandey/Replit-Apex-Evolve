import * as THREE from 'three';
import type {CoverBlock} from '../game/arenas';
import {BREACH_RADIUS} from '../game/breaching';
import type {OnlineBuilding} from './protocol';
import {Batch, type Point} from './delhiGeometry';
import {createScars} from './delhiDamage';
import {overlapsHideout} from './delhiHideoutArt';

function surface(scars:ReturnType<typeof createScars>,texture?:THREE.Texture) {
  const material=new THREE.MeshLambertMaterial({map:texture??null,vertexColors:true});
  const cuts = { value:Array.from({length:8},()=>new THREE.Vector4()) };
  const count = {value:0};
  material.onBeforeCompile = shader => {
    shader.uniforms.cuts=cuts;
    shader.uniforms.cutCount=count;
    shader.uniforms.scars=scars.points;
    shader.uniforms.scarCount=scars.count;
    shader.vertexShader = 'varying vec3 wallPoint;\n' + shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nwallPoint=position;');
    shader.fragmentShader = 'varying vec3 wallPoint; uniform vec4 cuts[8], scars[12]; uniform int cutCount, scarCount;\n'+
      shader.fragmentShader.replace('#include <clipping_planes_fragment>',`
      #include <clipping_planes_fragment>
      float edge=0.;
      for (int i=0;i<8;i++) {
        if(i>=cutCount) break;
        vec3 d=wallPoint-cuts[i].xyz;
        float r=length(vec2(d.y,mix(d.z,d.x,cuts[i].w)));
        if(r<${BREACH_RADIUS.toFixed(3)})discard;
        edge=max(edge,1.-smoothstep(.72,1.42,r));
      }`).replace('#include <opaque_fragment>',`
      // Apply to the wall and its trim together, so holes conform to relief
      // and never bleed across corners or obscure a completed breach.
      outgoingLight*=1.-edge*.88;
      for(int i=0;i<12;i++){
        if(i>=scarCount) break;
        vec3 delta=(wallPoint-scars[i].xyz)/abs(scars[i].w);
        if(dot(delta,delta)>4.) continue;
        vec3 cell=fract(floor(delta*38.)*vec3(.1743,.1242,.0951));
        cell+=dot(cell,cell.yzx+17.1);
        float grain=fract((cell.x+cell.y)*cell.z);
        vec2 p=vec2(dot(delta.xz,vec2(1.)),delta.y);
        float a=atan(p.y,p.x+.0001);
        float r=length(delta)+.065*sin(a*9.)+.043*cos(17.*a)+grain*.076;
        outgoingLight*=.32+.68*smoothstep(.73,1.6,r);
        // Uneven exposed aggregate, inner shadow, radiating cracks in glass.
        bool glass=scars[i].w<0.;
        float rim=smoothstep(.48,.75,r)*(1.-smoothstep(.8,.99,r));
        vec3 finish=glass ? vec3(.36,.55,.65) : vec3(.49,.295,.173);
        outgoingLight=mix(outgoingLight,finish*(.1+grain*grain)*(.65-.34*sin(a)),rim);
        outgoingLight*=smoothstep(.38,.73,r)*.97+.03;
        float crack=abs(sin(a*(glass?12.:5.)+sin(a*8.)*.85+sin(r*11.)*.18+grain*.16));
        if(crack<.065 && r>.68 && r<1.4+.2*cos(5.*a)) outgoingLight=glass?vec3(.59,.7,.72):vec3(.023);
      }
      #include <opaque_fragment>`);
  };
  return {material, sync(state?:OnlineBuilding) {
    material.color.setScalar(state ? .48+.52*state.health/state.maxHealth : 1);
    count.value = state ? Math.min(8,state.breaches.length):0;
    for(let i=0;i<count.value;i++){
      const {center,axis}=state!.breaches[i];
      cuts.value[i].set(center.x,center.y,center.z,axis==='x'?0:1);
    }
  }};
}

function shops([x,z,w,h,d]:CoverBlock, wall:Batch, trim:Batch, rng:()=>number, hideouts:boolean) {
  const ivory=0xdac29e,railing=0x392f29;
  // Work in façade-local space: lateral distance, height, distance from wall.
  for(const [nx,nz] of [[0,1],[0,-1],[1,0],[-1,0]]) {
    const span=nx?d:w, dist=(nx?w:d)/2;
    const pt=(u:number,y:number,q=0):Point=>[x+nx*(dist+q)+nz*u,y,z+nz*(dist+q)-nx*u];
    const ledge=(u:number,y:number,q:number,width:number,height:number,depth:number,color:number)=>
      trim.box(...pt(u,y,q),nx?depth:width,height,nx?width:depth,color);
    const segments=span>20?2:1, size=span/segments;
    for(let i=0;i<segments;i++) {
      const l=-span/2+i*size,r=l+size,id=Math.floor(rng()*8);
      const u=id%4*.25,v=id<4?.5:0;
      wall.quad(pt(l,0),pt(r,0),pt(r,h),pt(l,h),0xffffff,[u+.001,v+.001,u+.249,v+.499]);
      ledge(l+.1,h/2,.05,.21,h,.19,ivory);
      // Cloth shades, scalloped front valance, projected balconies and ironwork.
      for(let j=0;j<2;j++) {
        const a=l+j*size/2, awning=[0xb95232,0x1a6863,0x934139,0xcb8f39][Math.floor(rng()*4)];
        const [ax,,az]=pt(a+size/4,0,.52);
        if(rng()<.75 && !(hideouts && overlapsHideout(ax,az,nx?.52:size/4,nx?size/4:.52))) for(let k=0;k<12;k++){
          const s=a+size*k/24,t=a+size*(k+1)/24,top=h*.166;
          const tint=k%2?awning:0xe8cfab;
          trim.quad(pt(s,top-.3,1.04),pt(t,top-.3,1.04),pt(t,top),pt(s,top),tint);
          trim.quad(pt(s,top-.51,1.04),pt(t,top-.51,1.04),pt(t,top-.3,1.04),pt(s,top-.3,1.04),tint);
        }
        for(let f=0;f<4;f++){
          if(rng()>.34)continue;
          const mid=a+size/4,base=h*(.26+.189*f),length=size*.42;
          ledge(mid,base,.39,length,.14,.85,ivory);
          ledge(mid,base+.74,.77,length,.07,.07,railing);
          for(let k=-3;k<=3;k++)ledge(mid+length*k/6.3,base+.38,.77,.045,.73,.045,railing);
        }
      }
    }
    ledge(0,h*.237,.14,span+.1,.19,.37,ivory);
    ledge(0,h+.32,-.08,span,.72,.19,ivory);
  }
  trim.box(x,h,z,w+.64,.22,d+.64,ivory);
  trim.floor(x,h+.116,z,w-.4,d-.4,0x938478);
  const tx=x-w*.28,tz=z+d*.22;
  trim.box(tx,h+1.35,tz,5.6,2.7,4.4,0xbc997b);
  trim.box(tx,h+2.7,tz,6,.23,4.8,ivory);
  trim.spin(tx,h+2.83,tz,[[1,0],[1,1.6],[.77,1.8],[.46,1.8],[.46,1.94],[0,1.94]],0x3a4041);
  trim.box(tx+2,h+3.6,tz,.06,3.8,.06,railing);
  for(let k=0;k<5;k++) trim.box(tx+2,h+5.5-k*.22,tz,1.6-k*.16,.035,.04,railing);
}

export function streetBlock(scene:THREE.Scene,block:CoverBlock,tex:THREE.Texture,stone:THREE.Texture,
                           rubbleMat:THREE.Material,rng:()=>number,hideouts=false) {
  const [x,z,w,h,d]=block, pier=w===5;
  const wall=new Batch(),trim=new Batch(),rubble=new Batch(),root=new THREE.Group();
  if(pier) {
    wall.box(x,h/2,z,w,h,d,0xfce5cc,5);
    for(const [y,height,width,tint] of [[.5,1,5.86,0x935038],[1.6,1.3,5.45,0xb16c4b],[2.4,.24,5.6,0xce895a],
      [3,.96,5.22,0xb86745],[3.65,.33,5.4,0xf0b77c],[10.7,.22,5.2,0xbd804c],[11,.4,5.48,0xe9b682],[11.3,.15,5.3,0xb3744b]]) {
      trim.box(x,y,z,width,height,width,tint);
    }
    for(const s of [-1,1]) {
      trim.box(x,7.3,z+s*2.54,2.65,5.35,.1,0xd79868);
      trim.box(x,7.3,z+s*2.61,2.43,5.14,.06,0xe5ad77);
      for(let j=-6;j<=6;j++)trim.box(x,7.3+j*.31,z+s*2.65,1.6+.45*Math.cos(j*7),.052,.025,0xc4885c);
    }
  } else shops(block,wall,trim,rng,hideouts);
  const scars=createScars(block);
  const masonry=surface(scars,pier?stone:tex),details=surface(scars);
  wall.mesh(root,masonry.material);
  trim.mesh(root,details.material);
  scene.add(root);
  for(let i=0;i<22;i++)rubble.box(x+(rng()-.5)*w,.08,z+(rng()-.5)*d,.3+rng()*2,.2+rng()*.49,.34+rng(),i%2?0x986950:0xc4966e);
  const ruins=rubble.mesh(scene,rubbleMat);
  ruins.visible=false;
  let prior=-1, priorCuts=-1;
  return {root,scars,sync(b?:OnlineBuilding) {
    const hp=b?.health??-1, holes=b?.breaches.length??-1;
    if(hp===prior&&holes===priorCuts&&ruins.visible===!!b?.destroyed)return;
    prior=hp;
    priorCuts=holes;
    ruins.visible=!!b?.destroyed;
    root.visible=!ruins.visible;
    masonry.sync(b);
    details.sync(b);
  }};
}

// The arch is open below the spring line; only the two pillars are ground obstacles.
export function indiaGate(scene:THREE.Scene,x:number,z:number,stone:THREE.Material,plaque:THREE.Material,plain:THREE.Material) {
  const root=new THREE.Group(),arch=new Batch(),sign=new Batch(),trim=new Batch();
  const ivory=0xf3c895, red=0xba7147;
  arch.box(x,19.45,z,10,6.9,5,0xffe5cc,5);
  const pt=(t:number,r:number,offset:number):Point=>[x+r*Math.cos(t),11+r*Math.sin(t),z+offset];
  for(let i=0;i<28;i++){
    const a=i*Math.PI/28,b=(i+1)*Math.PI/28;
    arch.quad(pt(a,5,-2.5),pt(a,5,2.5),pt(b,5,2.5),pt(b,5,-2.5),0xf7dcc7);
    for(const side of [-1,1]){
      const u=side>0?a:b,v=side>0?b:a,q=side*2.5;
      const l=pt(v,5,q),r=pt(u,5,q);
      arch.quad(l,r,[r[0],16,q+z],[l[0],16,q+z],0xffe6cb);
      trim.quad(pt(v,5,q*1.03),pt(u,5,q*1.03),pt(u,5.87,q*1.03),pt(v,5.87,q*1.03),i%2?ivory:0xe8ae78);
      trim.quad(pt(v,5.87,q*1.04),pt(u,5.87,q*1.04),pt(u,6.04,q*1.04),pt(v,6.04,q*1.04),red);
    }
  }
  for(const [y,h,w,d,tint] of [[17.5,.2,20.4,5.36,red],[17.78,.28,20.8,5.76,ivory],[18.13,.37,21.44,6.14,ivory],
    [19.36,2.1,20.2,5.46,0xeeb789],[20.5,.23,20.6,5.9,red],[20.84,.46,21.02,6.24,ivory],
    [21.3,.51,21.7,6.67,ivory],[22.12,1.19,20.2,5.44,0xe6b27e],[22.8,.26,20.44,5.62,ivory],
    [23.48,1.15,16.6,5.18,0xdfa46c],[24.13,.26,16.94,5.52,ivory],[24.55,.62,12.6,4.84,red],
    [25,.33,13,5.22,ivory]])trim.box(x,y,z,w,h,d,tint);
  for(const s of [-1,1]){
    const q=z+s*2.8;
    sign.quad([x-s*4.24,18.35,q],[x+s*4.24,18.35,q],[x+s*4.24,20.44,q],[x-s*4.24,20.44,q]);
    for(let j=-14;j<=14;j++)trim.box(x+j*.7,20.53,z+s*2.91,.26,.27,.29,ivory);
    for(const a of [-1,1]) {
      trim.box(x+a*6.95,19.33,z+s*2.81,4.84,1.47,.2,0xdb9b65);
      for(let j=-2;j<=2;j++)trim.box(x+a*6.95,19.33+j*.2,z+s*2.93,3.5-.25*Math.abs(j),.054,.06,0xb6764e);
    }
  }
  trim.spin(x,25.16,z,[[1.23,0],[1.23,.31],[1.94,.74],[1.94,.96],[0,.96]],0xa85b39,20);
  arch.mesh(root,stone);
  sign.mesh(root,plaque,false);
  trim.mesh(root,plain);
  scene.add(root);
  return root;
}
