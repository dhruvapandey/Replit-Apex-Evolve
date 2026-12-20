import * as THREE from 'three';
import { DELHI_LIMIT, DELHI_WATER, delhiWalls } from '../game/delhi';
import { tankPositionBlocked } from '../game/physics';
import { Uniform } from './infantryCloth';
import { contactShadow } from './armorGeometry';
import type { OnlineSnapshot } from './protocol';
import type { StreetCar } from './trafficPhysics';

// Visual-only bystanders. Pick the clearest escape from either door, not a
// straight line through a shop, a second car, or the edge of a bridge.
export function escapeLane(car: StreetCar, state: OnlineSnapshot) {
  const walls = [...delhiWalls(state.buildings, true), ...DELHI_WATER];
  let best: { x:number; z:number; dx:number; dz:number; yaw:number; length:number } | undefined;
  for (const side of [1,-1]) {
    const x = car.x + side * 1.1 * Math.cos(car.yaw), z = car.z - side * 1.1 * Math.sin(car.yaw);
    for (const turn of [0, 1, -1, 1.5, -1.5]) {
      const yaw = car.yaw + side * Math.PI / 2 + turn;
      const dx = Math.sin(yaw), dz = Math.cos(yaw);
      let length = 0;
      for (; length < 16; length += .4) {
        const p = { x:x + dx*length, z:z + dz*length };
        if (Math.max(Math.abs(p.x), Math.abs(p.z)) > DELHI_LIMIT - .35 || tankPositionBlocked(p,walls,.35)
          || state.cars?.some(c => c !== car && Math.hypot(c.x-p.x,c.z-p.z) < 2.3)) break;
      }
      if (length > 4 && length - .4 > (best?.length ?? 0)) best = { x,z,dx,dz,yaw,length:length-.4 };
      if (length >= 16) return best;
    }
  }
  return best;
}

// A civilian in blue denim, no rifle or combat uniform. Raised forearms,
// tucked head and a forward lean distinguish the silhouette at street scale.
export function fleeingDrivers(scene: THREE.Scene, capacity: number) {
  const torso = new Uniform(), leg = new Uniform();
  const shirt = 0xe5b675, skin = 0x976747, denim = 0x35435a;
  torso.sew(shirt, [0,0,0], [
    [.75,.39,.32,0,.7], [.89,.38,.30,.01], [1,.33,.27,.04,.8],
    [1.26,.44,.29,.12], [1.34,.42,.235,.13], [1.4,.2,.19,.15],
  ]);
  torso.sew(skin, [0,1.46,.22], [[-.11,.12,.14],[-.05,.17,.21],[.08,.18,.23],[.12,.15,.17]]);
  torso.sew(0x271e1b, [0,1.46,.21], [[-.025,.17,.17,-.05],[.073,.2,.26],[.15,.16,.19],[.17,.06,.08]]);
  torso.rail(0x986b47,[0,1.405,.28],[0,1.455,.342],.017);
  torso.rail(0x4a2723,[-.025,1.398,.314],[.025,1.398,.314],.004);
  torso.rail(0xb88b50,[0,.76,.161],[0,1.27,.267],.007);
  for (let i=0;i<5;i++) torso.drum(0xf7efe2,[0,.81+i*.108,.168+i*.024],.009,.006,'z',6);
  for (const s of [-1,1]) {
    torso.rail(0x341d15,[s*.018,1.481,.334],[s*.066,1.487,.313],.006);
    torso.rail(0x281a12,[s*.024,1.461,.332],[s*.058,1.464,.318],.004);
    torso.rail(0xc4935b,[s*.072,1.377,.197],[s*.043,1.293,.254],.036);
    torso.rail(0xca9655,[s*.15,1.22,.1],[s*.225,1.26,.226],.083);
    torso.rail(shirt,[s*.17,1.27,.11],[s*.245,1.32,.31],.068);
    torso.rail(skin,[s*.245,1.32,.31],[s*.137,1.47,.187],.048);
    torso.rail(skin,[s*.137,1.47,.187],[s*.075,1.55,.156],.043);
  }
  leg.sew(denim,[0,0,0],[[-.75,.113,.14,-.046],[-.4,.142,.154,.045],[-.25,.15,.18,.016],[0,.175,.21]]);
  leg.box(0x292724,[0,-.775,.003],[.126,.103,.224],undefined,.026);
  leg.box(0x5d5c57,[0,-.82,.003],[.13,.022,.228],undefined,.008);
  leg.drum(0x253342,[0,-.693,-.036],.071,.024);
  const cloth = new THREE.MeshLambertMaterial({vertexColors:true});
  const bodies = new THREE.InstancedMesh(torso.finish(),cloth,capacity);
  const legs = new THREE.InstancedMesh(leg.finish(),cloth,capacity*2);
  const shadow = contactShadow();
  const shadows = new THREE.InstancedMesh(shadow.geometry,shadow.material,capacity);
  for (const part of [bodies, legs, shadows]) {
    part.frustumCulled = false;
    part.castShadow = part !== shadows;
    part.count = 0;
    part.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    cloth.addEventListener('dispose', () => part.dispose());
    scene.add(part);
  }
  const paths = new Map<number, { start:number; path:ReturnType<typeof escapeLane> }>();
  const pose = new THREE.Matrix4(), step = new THREE.Matrix4(), world = new THREE.Matrix4();
  const size = new THREE.Vector3(.245,.155,1);
  let round = -1;
  return (state: OnlineSnapshot, time: number) => {
    if (round !== state.round) { paths.clear(); round = state.round; }
    bodies.count = legs.count = shadows.count = 0;
    state.cars?.forEach((car,index) => {
      if (!car.panic || car.speed || car.crashed) return;
      const entry = paths.get(index) ?? { start:time+.32, path:escapeLane(car,state) };
      paths.set(index,entry);
      const {path,start} = entry;
      const age = time - start, d = age * 4.7;
      if (!path || age < 0 || d > path.length) return;
      const stride = Math.sin(age * 14);
      const x = path.x+path.dx*d, z = path.z+path.dz*d;
      pose.makeRotationX(-Math.PI/2).scale(size).setPosition(x,.032,z);
      shadows.setMatrixAt(shadows.count++,pose);
      pose.makeRotationY(path.yaw).setPosition(x,Math.abs(stride)*.06,z);
      bodies.setMatrixAt(bodies.count++,pose);
      for (const side of [-1,1]) {
        step.makeRotationX(side*stride*.78).setPosition(side*.095,.825,0);
        legs.setMatrixAt(legs.count++,world.multiplyMatrices(pose,step));
      }
    });
    if (bodies.count) bodies.instanceMatrix.needsUpdate = legs.instanceMatrix.needsUpdate = shadows.instanceMatrix.needsUpdate = true;
  };
}
