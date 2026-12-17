import * as THREE from 'three';
import { DELHI_LIMIT, DELHI_WATER, delhiWalls } from '../game/delhi';
import { tankPositionBlocked } from '../game/physics';
import { ArmorBatch, contactShadow } from './armorGeometry';
import type { OnlineEvent, OnlinePlayer, OnlineSnapshot, Point3 } from './protocol';

// Local +Z faces the grille. Keep the enamel separate so a whole street of
// differently coloured cars takes only two opaque draws plus contact shadows.
function hatchback() {
  const enamel = new ArmorBatch(), trim = new ArmorBatch();
  const glass = 0x425762, black = 0x151719, rim = 0x858887;
  const outline = (w: number, rear: number, nose: number, bevel: number): [number, number][] => [
    [bevel-w, rear], [w-bevel, rear], [w, rear+bevel], [w, nose-bevel],
    [w-bevel, nose], [bevel-w, nose], [-w, nose-bevel], [-w, rear+bevel],
  ];
  const sill = outline(.86, -1.9, 1.93, .22);
  const belt = outline(.84, -1.81, 1.73, .15);
  trim.plate(black, .2, .4, outline(.77, -1.78, 1.75, .17), sill);
  enamel.plate(0xffffff, .4, .74, sill, outline(.88, -1.9, 1.93, .19));
  enamel.plate(0xe3dede, .74, .92, outline(.88, -1.9, 1.93, .19), belt);
  const cabin = outline(.69, -1.31, .44, .15);
  trim.plate(glass, .92, 1.45, outline(.82, -1.72, 1.01, .16), cabin);
  // Pale reflected skyline under the roof; a thin chrome belt around the glass.
  trim.plate(0x677e87, 1.287, 1.427, outline(.736,-1.44,.623,.15), outline(.701,-1.335,.47,.15));
  trim.plate(rim, .908,.933, outline(.855,-1.75,1.041,.15), outline(.825,-1.716,1.003,.15));
  enamel.plate(0xffffff, 1.45, 1.51, cabin, outline(.62, -1.24, .39, .18));
  trim.box(black, [0,.57,1.938], [1.03,.29,.04]);
  for (let i = 0; i < 3; i++) trim.box(rim, [0,.5+i*.09,1.96], [.98,.016,.01]);
  for (const s of [-1, 1]) {
    trim.box(0xe5be55, [0,.58,s*1.96], [.46,.125,.045]);
    for (let i = -3; i <= 3; i++) trim.box(black, [i*.048,.58,s*1.985], [.024,.062,.009]);
    trim.box(0xffefd8, [s*.61,.742,1.899], [.34,.13,.055], [0,s*.26,0]);
    trim.box(0xd93b28, [s*.64,.801,-1.866], [.28,.23,.08], [0,-s*.27,0]);
    trim.box(0xffedd0, [s*.848,.73,1.72], [.065,.092,.223]);
    trim.box(0xff9212, [s*.869,.72,1.584], [.034,.058,.077]);
    trim.box(0xdb3824, [s*.848,.779,-1.68], [.075,.187,.207]);
    trim.box(black, [s*.876,.62,-.2], [.013,.307,.016]);
    trim.box(black, [s*.862,.823,-.2], [.012,.175,.016],[0,0,s*.216]);
    trim.box(black, [s*.867,.45,0], [.04,.082,1.93]);
    trim.box(rim, [s*.894,.479,0], [.018,.018,1.85]);
    trim.box(rim, [s*.858,.82,.02], [.026,.045,.197]);
    trim.box(rim, [s*.858,.82,-.9], [.026,.045,.197]);
    trim.box(black, [s*.94,.97,.69], [.26,.111,.16], [0,s*.25,0]);
    trim.box(0x94acb1, [s*.96,.97,.623], [.164,.08,.022], [0,s*.25,0]);
    for (const [a, b] of [[-1.56,-1.16],[-.21,-.26],[.84,.29]]) {
      trim.rail(black, [s*.819,.925,a], [s*.686,1.446,b], .048);
    }
    for (const z of [-1.22,1.26]) {
      trim.drum(black, [s*.78,.33,z], .324,.258,'x',14);
      trim.drum(rim, [s*.917,.33,z], .215,.027,'x',12);
      trim.drum(black, [s*.935,.33,z], .143,.024,'x',10);
      for (let i = 0; i < 3; i++) trim.box(rim,[s*.953,.33,z],[.014,.37,.043],[i*Math.PI/3,0,0]);
    }
  }
  return [enamel.finish(), trim.finish()].map(geometry => geometry.translate(0, -.75, 0));
}

// Rounded, disjoint left-hand lanes aligned with Delhi's street centres.
// Only the three actual bridge decks carry traffic across the Yamuna.
function loop(left: number, top: number, right: number, bottom: number) {
  const path = new THREE.Path();
  const r = 5;
  path.moveTo(left, top+r);
  path.lineTo(left, bottom-r); path.quadraticCurveTo(left, bottom, left+r, bottom);
  path.lineTo(right-r, bottom); path.quadraticCurveTo(right, bottom, right, bottom-r);
  path.lineTo(right, top+r); path.quadraticCurveTo(right, top, right-r, top);
  path.lineTo(left+r, top); path.quadraticCurveTo(left, top, left, top+r);
  return path;
}
const routes = [
  { path: loop(-77.2, 2.8, 77.2, 105.2), speed: 8.5, count: 5 },
  { path: loop(-77.2, -105.2, 77.2, -2.8), speed: 8, count: 5 },
  { path: loop(-125.6, -105.2, -82.4, 105.2), speed: 7, count: 4 },
  { path: loop(82.4, -105.2, 125.6, 105.2), speed: 7.5, count: 4 },
  { path: loop(-170.4, -110.6, 170.4, 110.6), speed: -10, count: 8 },
];
// The infantry courts occupy the curb lanes on both sides of the market.
// Run one lane there, move the local circuits one block out and give the
// two shopfronts on the north and south crossings a wider berth.
const infantryRoutes = [
  { path: loop(-78.8, 2.8, 78.8, 107.8), speed: 8.5, count: 5 },
  { path: loop(-78.8, -107.8, 78.8, -2.8), speed: 8, count: 5 },
  { path: loop(-165.3, -105.2, -130, 105.2), speed: 7, count: 4 },
  { path: loop(130, -105.2, 165.3, 105.2), speed: 7.5, count: 4 },
  { path: loop(-170.4, -113.2, 170.4, 113.2), speed: -10, count: 8 },
];
const paints = [0xd8dcda, 0x9b3026, 0x48748c, 0xc3a67b, 0x576060, 0x999faa];
const boundaries = [...delhiWalls([]), ...DELHI_WATER];
const next = new THREE.Vector2();

function fleet(infantry: boolean) {
  return (infantry ? infantryRoutes : routes).flatMap(({path, count, speed}, lane) => Array.from({length: count}, (_, i) => ({
    path, speed, start: (i + .32 + (lane % 4) * .12) / count, position: new THREE.Vector2(),
    yaw: 0, side: 0, distance: 0, wreckAge: 0,
  })));
}
type Car = ReturnType<typeof fleet>[number];

// Approximate the hull with two overlapping circles, so cars can pass a
// stationary player without crashing just because they share the street.
function bumped(car: Car, player: OnlinePlayer) {
  const dx = player.x - car.position.x, dz = player.z - car.position.y;
  if (player.lives <= 0 || player.y > 1.5 || dx*dx + dz*dz > 25) return false;
  const c = Math.cos(car.yaw), s = Math.sin(car.yaw);
  const relative = player.bodyYaw - car.yaw;
  for (let end = -1; end <= 1; end += 2) {
    const x = Math.abs(dx*c - dz*s + end*Math.sin(relative)) - .88;
    const z = Math.abs(dx*s + dz*c + end*Math.cos(relative)) - 1.94;
    if (Math.max(0,x)**2 + Math.max(0,z)**2 < 1.57**2) return true;
  }
  return false;
}

function drive(car: Car, time: number) {
  const progress = THREE.MathUtils.euclideanModulo(car.start + time*car.speed/car.path.getLength(), 1);
  car.path.getPoint(progress, car.position);
  car.path.getPoint(THREE.MathUtils.euclideanModulo(progress + Math.sign(car.speed)*.0005, 1), next);
  car.yaw = Math.atan2(next.x - car.position.x, next.y - car.position.y);
}

// Swept contacts in the moving car's axes. A fast projectile can otherwise
// skip the entire cabin between successive 30 Hz solo snapshots.
const bounds = new THREE.Box3(new THREE.Vector3(-.88,.16,-1.94), new THREE.Vector3(.88,1.5,1.94));
const ray = new THREE.Ray(), hit = new THREE.Vector3();
function touches(car: Car, from: Point3, to: Point3) {
  const {x, y:z} = car.position;
  if (Math.min(from.y, to.y) > 1.5 || Math.max(from.x, to.x) < x-2.2 || Math.min(from.x, to.x) > x+2.2
    || Math.max(from.z, to.z) < z-2.2 || Math.min(from.z, to.z) > z+2.2) return false;
  const c = Math.cos(car.yaw), s = Math.sin(car.yaw);
  ray.origin.set((from.x-x)*c - (from.z-z)*s, from.y, (from.x-x)*s + (from.z-z)*c);
  if (bounds.containsPoint(ray.origin)) return true;
  ray.direction.set((to.x-x)*c - (to.z-z)*s, to.y, (to.x-x)*s + (to.z-z)*c).sub(ray.origin);
  const lengthSq = ray.direction.lengthSq();
  ray.direction.normalize();
  return !!lengthSq && !!ray.intersectBox(bounds, hit) && hit.distanceToSquared(ray.origin) <= lengthSq;
}

export function createDelhiTraffic(scene: THREE.Scene, effect?: (event: OnlineEvent) => void, infantry = false) {
  const cars = fleet(infantry);
  const [body, trim] = hatchback();
  const paint = new THREE.MeshStandardMaterial({vertexColors:true, metalness:.13, roughness:.35});
  // On foot the cars are scenery, not cover. Dither close surfaces away
  // before they fill the camera, without giving away an enemy's position.
  if (infantry) paint.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <clipping_planes_fragment>', `
      #include <clipping_planes_fragment>
      float visibility = smoothstep(2.5, 6.5, length(vViewPosition));
      if (visibility < fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(.06711, .00583))))) discard;
    `);
  };
  const shadow = contactShadow();
  function batch(geometry: THREE.BufferGeometry, material: THREE.Material, solid: boolean) {
    const mesh = new THREE.InstancedMesh(geometry, material, cars.length);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.castShadow = mesh.receiveShadow = solid;
    mesh.frustumCulled = false;
    material.addEventListener('dispose', () => mesh.dispose());
    scene.add(mesh);
    return mesh;
  }
  const panels = batch(body, paint, true), details = batch(trim, paint, true);
  const shadows = batch(shadow.geometry, shadow.material, false);
  const matrix = new THREE.Matrix4(), angles = new THREE.Euler(), scale = new THREE.Vector3();
  const color = new THREE.Color();
  let round = 0, time = 0, eventId = 0;
  let previous: OnlineSnapshot | undefined;

  function crash(car: Car, i: number, contact: Point3, blast: boolean) {
    const {x, y:z} = car.position;
    const c = Math.cos(car.yaw), s = Math.sin(car.yaw);
    car.side = (x-contact.x)*c - (z-contact.z)*s < 0 ? -1 : 1;
    // Stop the slide before the curb, water or a building.
    for (let step=.25; step<=3.5; step+=.25) {
      const p = {x:x+step*c*car.side, z:z-step*s*car.side};
      if (Math.max(Math.abs(p.x), Math.abs(p.z)) > DELHI_LIMIT-2 || tankPositionBlocked(p,boundaries,2)) break;
      car.distance = step;
    }
    panels.setColorAt(i, color.setHex(blast ? 0x302c29 : 0x645d56));
    details.setColorAt(i, color.setHex(blast ? 0x565453 : 0x9b9592));
    panels.instanceColor!.needsUpdate = details.instanceColor!.needsUpdate = true;
    effect?.({id: -1-i, kind:blast ? 'blast':'impact', x, y:.7, z});
  }

  function update(snapshot: OnlineSnapshot, dt: number) {
    const moving = snapshot.phase === 'playing' || (infantry && snapshot.phase === 'countdown');
    if (round !== snapshot.round) {
      round = snapshot.round;
      previous = undefined;
      eventId = 0;
      time = infantry ? snapshot.time : 0;
      cars.forEach((car,i) => {
        car.wreckAge = car.side = car.distance = 0;
        panels.setColorAt(i, color.setHex(paints[i%paints.length]));
        details.setColorAt(i, color.setHex(0xffffff));
      });
      panels.instanceColor!.needsUpdate = details.instanceColor!.needsUpdate = true;
    } else if (dt <= 0 || !moving) return;
    const elapsed = moving ? dt : 0;
    // Stay on the match clock on foot, coasting briefly between network
    // packets without reversing when the next packet is slightly late.
    if (infantry) time = THREE.MathUtils.clamp(time + elapsed, snapshot.time, snapshot.time + .08);
    else time += elapsed;
    cars.forEach((car,i) => {
      if (!car.side) drive(car,time);
      const {x, y:z} = car.position;
      if (!infantry && !car.side && elapsed && previous !== snapshot) {
        for (const p of snapshot.players) {
          if (bumped(car,p)) {
            crash(car,i,p,false);
            break;
          }
        }
        if (!car.side) for (const p of snapshot.projectiles) {
          if (p.kind !== 'cannon' && p.kind !== 'mortar') continue;
          const from = previous?.projectiles.find(old => old.id === p.id) ?? p;
          if (touches(car,from,p)) { crash(car,i,from,true); break; }
        }
        if (!car.side) for (const e of snapshot.events) {
          if (e.id <= eventId || (e.kind !== 'blast' && e.kind !== 'impact')) continue;
          if ((x-e.x)**2 + (z-e.z)**2 + (.75-e.y)**2 < (e.kind === 'blast' ? 18 : 4)) {
            crash(car,i,e,true);
            break;
          }
        }
      }
      if (car.side) car.wreckAge += elapsed;
      const t = Math.min(1,car.wreckAge/.85);
      const slide = car.side*car.distance*(1-(1-t)**2);
      const cx = x+slide*Math.cos(car.yaw), cz = z-slide*Math.sin(car.yaw);
      const roll = -car.side*(t*Math.PI/2 + Math.sin(t*Math.PI)*.55);
      const yaw = car.yaw + car.side*t*.33;
      const elevation = .75 + .18*t + Math.sin(t*Math.PI)*.96;
      matrix.makeRotationFromEuler(angles.set(0,yaw,roll,'YXZ'));
      matrix.scale(scale.set(1,1-t*.29,1-t*.065)).setPosition(cx,elevation,cz);
      panels.setMatrixAt(i,matrix);
      details.setMatrixAt(i,matrix);
      matrix.makeRotationFromEuler(angles.set(-Math.PI/2,yaw,0,'YXZ'))
        .scale(scale.set(.54-t*.15,.69,1)).setPosition(cx,.033,cz);
      shadows.setMatrixAt(i,matrix);
    });
    previous = snapshot;
    eventId = snapshot.events.at(-1)?.id ?? eventId;
    panels.instanceMatrix.needsUpdate = details.instanceMatrix.needsUpdate = shadows.instanceMatrix.needsUpdate = true;
  }
  return { update };
}
