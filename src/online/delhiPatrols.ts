import * as THREE from 'three';
import { DELHI_ARENA } from '../game/delhi';
import { ArmorBatch } from './armorGeometry';
import { delhiVisible } from './delhiNavigation';
import type { OnlineEvent, OnlineSnapshot, Point3 } from './protocol';

// Small optional encounters in Evolve. Troopers aren't additional tank seats:
// their tracer bursts bounce off armour, never taking any of the five lives.
type Patrol = Point3 & { block?: number; base: number; out: boolean; next: number; yaw: number };

function deployment(round: number) {
  const units: Patrol[] = [];
  const place = (x: number, y: number, z: number, block?: number) =>
    units.push({ x, y, z, block, base: x, out: false, next: 2 + units.length % 4, yaw: 0 });
  // Windows use the same two bays and six panes per bay as the shop atlas.
  for (const block of [11, 4, 9, 1, 2, 6]) {
    for (const i of [block, block + DELHI_ARENA.cover.length / 2]) {
      const [x,z,w,h,d] = DELHI_ARENA.cover[i];
      const sign = x < 0 ? 1 : -1;
      const pane = (i + round) % 2 ? 2 : 9;
      place(x + sign * w * ((pane + .5) / 12 - .5), h * .326 - 1.27, z + sign * (d/2 + .42), i);
    }
  }
  for (const [x,z] of [[-80,108],[-128,54],[-29,0],[-80,-54],[-128,-108]]) {
    place(x,0,z);
    place(-x,0,-z);
  }
  return units;
}

function intersects(unit: Patrol, a: Point3, b: Point3) {
  const dx = b.x-a.x, dz = b.z-a.z;
  const t = THREE.MathUtils.clamp(((unit.x-a.x)*dx + (unit.z-a.z)*dz) / (dx*dx+dz*dz || 1),0,1);
  const y = a.y+t*(b.y-a.y)-unit.y;
  return y >= 0 && y <= 2 && (unit.x-a.x-t*dx)**2 + (unit.z-a.z-t*dz)**2 < .53**2;
}

export function streetPatrols() {
  let units: Patrol[] = [];
  let previous: OnlineSnapshot | undefined;
  let serial = -1, start = 0, cleared = 0;
  function update(s: OnlineSnapshot, onClear: (unit: Patrol) => void) {
    if (previous === s) return units;
    if (!previous || s.round !== previous.round) {
      units = deployment(s.round);
      serial = -1; cleared = 0; start = s.time;
      previous = undefined;
    }
    const player = s.players[0];
    for (const [i, unit] of units.entries()) {
      if (unit.out) continue;
      const street = unit.block === undefined;
      if (street) {
        const phase = Math.max(0, s.time - start - 3) * .66 + i;
        unit.x = unit.base + Math.sin(phase)*9;
        unit.yaw = Math.sign(Math.cos(phase))*Math.PI/2;
      }
      const impact = s.events.some(e => {
        if (e.id <= serial || e.owner !== 'p1' || (e.kind !== 'impact' && e.kind !== 'blast')) return false;
        const r = e.kind === 'blast' ? 4 : 1.3;
        return (unit.x-e.x)**2 + (unit.y+1.1-e.y)**2 + (unit.z-e.z)**2 < r*r;
      });
      const hit = street && (Math.hypot(player.x-unit.x,player.z-unit.z)<1.92 ||
        s.projectiles.some(p => p.owner === 'p1' && (p.kind === 'cannon' || p.kind === 'mortar')
          && intersects(unit,previous?.projectiles.find(q=>q.id===p.id) ?? p,p)));
      if (impact || hit) {
        unit.out = true; cleared++; onClear(unit);
      } else if (!street && s.buildings.some(b=>b.id===unit.block && b.destroyed)) unit.out = true;
    }
    previous = s;
    serial = s.events.at(-1)?.id ?? serial;
    return units;
  }
  return {update, get cleared(){return cleared;}};
}

// Shared meshes for the helmet, cloth, vest, boots and red identification bands.
function uniform() {
  const body = new ArmorBatch(), leg = new ArmorBatch();
  const dark=0x202324, shell=0x475042, cloth=0x777356, band=0xe2331d;
  body.box(cloth,[0,1.14,0],[.51,.65,.33],[.09,0,0],.08);
  body.box(shell,[0,1.23,.07],[.54,.43,.32],undefined,.05);
  body.box(dark,[0,1.17,-.22],[.42,.55,.26],undefined,.05);
  body.box(band,[0,1.33,-.36],[.33,.12,.03]);
  body.box(band,[0,1.29,.24],[.38,.105,.025]);
  body.drum(dark,[0,1.58,.075],.163,.31);
  body.drum(shell,[0,1.74,.075],.21,.17);
  body.box(0xa65521,[0,1.61,.23],[.26,.084,.051]);
  for(const side of [-1,1]){
    body.rail(cloth,[.27*side,1.35,0],[.36*side,1.13,.16],.105);
    body.rail(band,[.30*side,1.28,.05],[.33*side,1.21,.10],.108);
    body.rail(shell,[.36*side,1.13,.16],[.09*side,1.28,.4],.083);
    body.box(dark,[.13*side,.96,.17],[.22,.17,.12]);
  }
  body.box(dark,[.06,1.32,.48],[.12,.14,.73],undefined,.025);
  leg.drum(cloth,[0,-.21,0],.119,.46);
  leg.drum(shell,[0,-.59,0],.104,.37);
  leg.box(dark,[0,-.77,.038],[.2,.22,.31],undefined,.04);
  return [body.finish(), leg.finish()];
}

export function createPatrolVisuals(scene: THREE.Scene, fx: (event: OnlineEvent) => void,
  cleared: (total: number) => void) {
  const patrol = streetPatrols();
  const [body, legs] = uniform();
  const count = deployment(1).length;
  const fabric = new THREE.MeshLambertMaterial({vertexColors:true});
  const models = new THREE.InstancedMesh(body,fabric,count);
  const boots = new THREE.InstancedMesh(legs,fabric,count*2);
  const bolts = new THREE.InstancedMesh(new THREE.BoxGeometry(.024,.024,1.2),
    new THREE.MeshBasicMaterial({color:0xffb352,toneMapped:false}),count);
  for (const mesh of [models,boots,bolts]) {
    mesh.frustumCulled=false;
    mesh.castShadow=mesh!==bolts;
    mesh.receiveShadow=mesh!==bolts;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.material.addEventListener('dispose',()=>mesh.dispose());
    scene.add(mesh);
  }
  const at = new THREE.Object3D(), end = new THREE.Vector3(), origin = new THREE.Vector3();
  const step = new THREE.Matrix4(), world = new THREE.Matrix4();
  const bursts = new Float32Array(count).fill(-10);
  let round = 0, time = 0;
  return (s: OnlineSnapshot, dt: number) => {
    if (s.round !== round) { round=s.round; time=0; bursts.fill(-10); cleared(0); }
    if (s.phase==='playing') time+=dt;
    const player = s.players[0];
    const units = patrol.update(s, u=>{
      fx({id:-1,kind:'impact',x:u.x,y:u.y+1.2,z:u.z});
      cleared(patrol.cleared);
    });
    models.count=boots.count=bolts.count=0;
    units.forEach((u,i)=>{
      const dx=player.x-u.x, dz=player.z-u.z;
      const distance=Math.hypot(dx,dz);
      if (u.out || distance>85) return;
      const runner = u.block===undefined;
      const stride = runner ? Math.sin(11*time+i) : 0;
      // The window sill conceals the lower body. Only the upper torso leans out.
      at.position.set(u.x,u.y+Math.abs(stride)*.06,u.z);
      at.rotation.set(0,runner ? u.yaw : u.x<0?0:Math.PI,0);
      at.updateMatrix();
      models.setMatrixAt(models.count++,at.matrix);
      if (runner) for (const side of [-1,1]) {
        step.makeRotationX(side*stride*.73).setPosition(side*.134,.89,0);
        boots.setMatrixAt(boots.count++,world.multiplyMatrices(at.matrix,step));
      }
      if (distance>42 || distance<3 || s.phase!=='playing' || (!runner && dz*Math.cos(at.rotation.y)<0)) return;
      if (time>=u.next) {
        u.next=time+3.8+i%4;
        if (delhiVisible(u,player,s.buildings,s.smokes)) {
          bursts[i]=time;
          fx({id:-1,kind:'shot',x:u.x,y:u.y+1.32,z:u.z});
        }
      }
      const age=time-bursts[i];
      if (age>.39 || age<0) return;
      origin.set(u.x,u.y+1.32,u.z);
      end.set(player.x,.66,player.z);
      at.position.lerpVectors(origin,end,(age%.195)/.195*.88);
      at.lookAt(end);
      at.updateMatrix();
      bolts.setMatrixAt(bolts.count++,at.matrix);
    });
    for(const mesh of [models,boots,bolts]) mesh.instanceMatrix.needsUpdate=true;
  };
}
