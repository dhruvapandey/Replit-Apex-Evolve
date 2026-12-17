import * as THREE from 'three';
import type {CoverBlock} from '../game/arenas';
import type {OnlineEvent, OnlineSnapshot, Point3} from './protocol';
import type {StreetPoles} from './delhiPoles';
import {FACADE_COLS,seededDelhi} from './delhiTextures';

// Per-block damage lives on the existing wall/trim materials. Never add a
// floating quad over a breach: the hole must stay clear from both directions.
export function createScars([x,z,w,h,d]:CoverBlock) {
  const count={value:0},points={value:Array.from({length:12},()=>new THREE.Vector4())};
  function hit(e:Point3,large:boolean,bullet=false) {
    const dx=e.x-x,dz=e.z-z;
    const ax=w/2-Math.abs(dx),az=d/2-Math.abs(dz),ay=h-e.y;
    if(e.y<.01||Math.min(ax,az,ay)<-.01||Math.min(ax,az,ay)>.01)return;
    const roof=ay<ax&&ay<az;
    const nx=!roof&&ax<az?Math.sign(dx):0,nz=!roof&&az<=ax?Math.sign(dz):0;
    const span=nx?d:w, u=(nz*dx-nx*dz)/span+.5;
    // The wall atlas has four rows of windows over the storefronts.
    const px=(u*(span>20?2:1)%1)*FACADE_COLS;
    const py=(1-e.y/h)*1024;
    const glass=!roof&&w!==5&&py<776&&py%194>42&&py%194<164&&px%1>.19&&px%1<.82;
    let size=bullet ? .085 : large ? 1.52 : 1.03;
    let index=0;
    while(index<count.value){
      const old=points.value[index];
      if((old.x-e.x)**2+(old.y-e.y)**2+(old.z-e.z)**2 < (bullet ? .0064 : .23)){
        size=bullet ? Math.min(.18,Math.abs(old.w)+.016) : Math.max(size,Math.min(1.9,Math.abs(old.w)+.22));
        break;
      }
      index++;
    }
    if(index<points.value.length){
      points.value[index].set(e.x,e.y,e.z,glass?-size:size);
      count.value=Math.max(count.value,index+1);
    }
    return {nx,nz,glass};
  }
  return {count,points,hit};
}

// One bounded draw call for tumbling masonry chips and thin glass fragments.
export function createDelhiDamage(scene:THREE.Scene, surfaces:ReturnType<typeof createScars>[], poles:StreetPoles) {
  const pieces=Array.from({length:128},()=>({
    p:new THREE.Vector3(),v:new THREE.Vector3(),scale:new THREE.Vector3(),active:false,age:0,
  }));
  const debris=new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1),
    new THREE.MeshLambertMaterial({flatShading:true}),pieces.length);
  debris.frustumCulled=false;
  debris.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  debris.count=0;
  scene.add(debris);
  const transform=new THREE.Object3D(),color=new THREE.Color();
  let next=0,lastEvent=-1;
  let previous:OnlineSnapshot|undefined;
  function impact(e:OnlineEvent) {
    const large=e.kind==='blast';
    const bullet=e.weapon==='rifle'||e.weapon==='pistol';
    if(!bullet)poles.strike(e,e,large?4.3:.41);
    for(const surface of surfaces) {
      const face=surface.hit(e,large,bullet);
      if(!face)continue;
      if(bullet)break; // Small chips are already emitted by the infantry impact effect.
      const rng=seededDelhi(e.id);
      for(let i=0;i<(large?22:13);i++){
        const slot=next++%pieces.length,piece=pieces[slot];
        const glass=face.glass&&i%4!==0;
        piece.active=true;
        piece.age=0;
        const speed=1.3+3*rng();
        piece.p.set(e.x+face.nx*.14,e.y,e.z+face.nz*.14);
        piece.v.set(face.nx*speed+(rng()-.5)*3,1+4*rng(),face.nz*speed+(rng()-.5)*3);
        piece.scale.set(.07+.12*rng(),.05+.08*rng(),glass ? .013 : .1);
        color.setHex(glass ? i%2?0xd2eeee:0x8eb4be : i%2 ? 0x855a3e:0xbc946f);
        debris.setColorAt(slot,color);
        debris.count=Math.max(debris.count,slot+1);
      }
      debris.instanceColor!.needsUpdate=true;
      break;
    }
  }
  function update(dt:number,state:OnlineSnapshot) {
    if(state!==previous){
      if(previous?.round!==state.round){
        if(previous)poles.reset();
        previous=undefined;
        lastEvent=-1;
        for(const surface of surfaces)surface.count.value=0;
        for(const piece of pieces)piece.active=false;
        next=debris.count=0;
      }
      for(const e of state.events){
        if(e.id<=lastEvent)continue;
        lastEvent=e.id;
        if(e.kind==='impact'||e.kind==='blast'){
          // A shell can cross a thin post and meet a wall in the same tick.
          // In that case it disappeared from projectiles before this snapshot.
          const last=previous?.projectiles.find(p=>p.owner===e.owner&&p.kind===e.weapon
            &&!state.projectiles.some(q=>p.id===q.id)
            &&Math.hypot(p.x-e.x,p.z-e.z,p.y-e.y)<8);
          if(last)poles.strike(last,e,.32);
          impact(e);
        }
      }
      if(!state.infantry)poles.contact(state,previous);
      previous=state;
    }
    poles.update(dt);
    for(let i=0;i<debris.count;i++){
      const piece=pieces[i];
      if(!piece.active)continue;
      piece.age+=dt;
      piece.v.y-=18*dt;
      piece.p.addScaledVector(piece.v,dt);
      if(piece.p.y<.17){
        piece.p.y=.17;
        piece.v.multiplyScalar(.38);
        piece.v.y=-piece.v.y;
        if(piece.v.y<1.4)piece.active=false;
      }
      transform.position.copy(piece.p);
      transform.rotation.set(piece.age*5,i+piece.age*8,piece.age*13);
      transform.scale.copy(piece.scale);
      transform.updateMatrix();
      debris.setMatrixAt(i,transform.matrix);
      debris.instanceMatrix.needsUpdate=true;
    }
  }
  return {update,dispose(){debris.dispose();}};
}
