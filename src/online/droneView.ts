import * as THREE from 'three';
import { ArmorBatch } from './armorGeometry';
import type { OnlineEvent, OnlineSnapshot } from './protocol';
import { droneFan } from './surveillance';

const SEARCH = 0xffd541, LOCKED = 0xff4021;

// The tips sweep a 1.15 m radius matching the collision hull. Batch the
// stationary fittings into the fuselage and reuse one propeller geometry.
function quadcopter() {
  const body = new THREE.Group();
  body.name = 'Surveillance quadcopter';
  const frame = new ArmorBatch(), leds = new ArmorBatch(), prop = new ArmorBatch();
  const dark = 0x192126, metal = 0x667179, silver = 0xc5c8bd, stripe = 0xf2ac21;
  frame.box(dark, [0, 0, 0], [.58, .26, .91], undefined, .06);
  frame.box(metal, [0, .13, .04], [.48, .17, .77], undefined, .07);
  frame.box(silver, [0, .07, -.35], [.57, .15, .27], undefined, .04);
  frame.box(dark, [0, .14, .19], [.35, .16, .45], undefined, .03);
  frame.drum(silver, [0, .25, .14], .105, .06);
  // Camera gimbal, lens, focus ring, status lamp.
  frame.drum(metal, [0, -.15, -.27], .125, .19);
  frame.box(dark, [0, -.28, -.28], [.34, .25, .31], undefined, .055);
  frame.drum(metal, [0, -.28, -.45], .113, .075, 'z');
  frame.drum(0x102838, [0, -.28, -.49], .087, .019, 'z');
  frame.drum(0x58bed1, [-.023, -.261, -.505], .026, .013, 'z', 8);
  frame.drum(dark, [0, -.405, -.28], .127, .053);
  leds.drum(0xffffff, [0, -.436, -.28], .097, .018);
  leds.box(0xffffff, [0, 0, -.463], [.3, .042, .021]);
  for (let i = 0; i < 5; i++) frame.box(metal, [0, -.135, i * .068], [.35, .02, .023]);
  const paint = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: .37, roughness: .55 });
  const blur = new THREE.RingGeometry(.054, .34, 24).rotateX(-Math.PI / 2);
  const blurMaterial = new THREE.MeshBasicMaterial({ color: dark, side: THREE.DoubleSide,
    transparent: true, opacity: .19, depthWrite: false });
  const blades: THREE.Mesh[] = [];
  prop.box(dark, [0, 0, 0], [.68, .014, .06]);
  const sides = [-1, 1];
  for (const s of sides) prop.box(stripe, [s * .307, 0, 0], [.044, .017, .061]);
  const blade = prop.finish();
  for (const s of sides) {
    frame.rail(dark, [s * .17, .18, .29], [s * .23, .39, .41], .018);
    frame.rail(dark, [s * .37, -.49, -.35], [s * .37, -.49, .35], .035);
    frame.box(stripe, [s * .233, .078, -.477], [.062, .093, .019]);
    for (const f of sides) {
      const x = s * .65, z = f * .475;
      frame.rail(dark, [s * .21, -.08, f * .17], [s * .37, -.49, f * .25], .029);
      frame.rail(metal, [s * .18, .02, f * .11], [x, .125, z], .068);
      frame.rail(dark, [s * .17, .014, f * .33], [x, .125, z], .038);
      frame.drum(dark, [x, .121, z], .103, .21, 'y', 10);
      frame.drum(stripe, [x, .185, z], .105, .042, 'y', 10);
      frame.drum(silver, [x, .248, z], .041, .082, 'y', 10);
      leds.drum(0xffffff, [x, .022, z], .107, .046, 'y', 10);
      const motor = new THREE.Mesh(blade, paint);
      motor.position.set(x, .249, z);
      blades.push(motor);
      const halo = new THREE.Mesh(blur, blurMaterial);
      halo.position.copy(motor.position);
      body.add(motor, halo);
    }
  }
  const hull = new THREE.Mesh(frame.finish(), paint);
  hull.castShadow = true;
  const lights = new THREE.Mesh(leds.finish(), new THREE.MeshBasicMaterial({ color: SEARCH, toneMapped: false }));
  body.add(hull, lights);
  return { body, lights, blades };
}

// Share the clipped camera footprint with the map and detection logic. One
// pass for both the lit pavement and the air, plus a crisp perimeter line.
function searchlight() {
  const steps = 48, border = steps + 2;
  const positions = new THREE.BufferAttribute(new Float32Array((border * 2 + 1) * 3), 3)
    .setUsage(THREE.DynamicDrawUsage);
  const indices: number[] = [], edges: number[] = [], colors: number[] = [];
  const apex = 2 * border;
  for (let i = 0; i < border; i++) {
    const j = (i + 1) % border;
    if (i && j) indices.push(0, i, j);
    indices.push(apex, i + border, j + border);
    edges.push(i, j);
    colors.push(1, 1, 1, .24);
  }
  for (let i = 0; i < border; i++) colors.push(1, 1, 1, .034);
  colors.push(1, 1, 1, .27);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', positions);
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
  geo.setIndex(indices);
  const beam = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
    color: SEARCH, vertexColors: true, side: THREE.DoubleSide, depthWrite: false,
    transparent: true, forceSinglePass: true, toneMapped: false,
  }));
  const line = new THREE.BufferGeometry();
  line.setAttribute('position', positions);
  line.setIndex(edges);
  const outline = new THREE.LineSegments(line, new THREE.LineBasicMaterial({
    transparent: true, opacity: .88, color: SEARCH, toneMapped: false, depthWrite: false,
  }));
  beam.name = 'Camera sweep';
  beam.frustumCulled = outline.frustumCulled = false;
  beam.renderOrder = 4;
  outline.renderOrder = 5;
  beam.add(outline);
  return {
    beam,
    sync(state: OnlineSnapshot, color: THREE.Color) {
      const drone = state.drone!;
      const fan = droneFan(state, steps);
      beam.visible = fan.length === border;
      if (!beam.visible) return;
      for (let i = 0; i < fan.length; i++) {
        const p = fan[i];
        positions.setXYZ(i, p.x, .045, p.z);
        positions.setXYZ(i + border, p.x, .045, p.z);
      }
      positions.setXYZ(apex, drone.x - .28 * Math.sin(drone.yaw), drone.y - .436,
        drone.z - .28 * Math.cos(drone.yaw));
      positions.needsUpdate = true;
      beam.material.color.copy(color);
      outline.material.color.copy(color);
    },
  };
}

export function createDroneView(scene: THREE.Scene, emit: (event: OnlineEvent) => void,
  rotor: (distance?: number, pan?: number, tracking?: boolean) => void) {
  const { body, lights, blades } = quadcopter();
  const { beam, sync } = searchlight();
  body.visible = beam.visible = false;
  scene.add(body, beam);
  const amber = new THREE.Color(SEARCH), red = new THREE.Color(LOCKED);
  let last: OnlineSnapshot | undefined;
  let fall = 0;
  return {
    silence: () => rotor(),
    update(state: OnlineSnapshot, dt: number, yaw: number, silent = false) {
      const drone = state.drone;
      if (state.phase !== 'playing') {
        last = undefined;
        body.visible = beam.visible = false;
        fall = 0;
        rotor();
        return;
      }
      if (drone) {
        body.visible = lights.visible = true;
        fall = 0;
        if (last !== state) {
          lights.material.color.copy(amber).lerp(red, drone.tracking ? 1 : .7 * drone.lock / 2);
          sync(state, lights.material.color);
        }
        const bob = Math.sin(state.time * 5.5);
        body.position.set(drone.x, drone.y + .035 * bob, drone.z);
        body.rotation.set(-.043 + .018 * bob, drone.yaw, .037 * Math.cos(state.time * 3.4), 'YXZ');
        if (dt > 0 && !silent) {
          const me = state.players[0];
          const dx = drone.x - me.x, dz = drone.z - me.z;
          const distance = Math.hypot(dx, drone.y - me.y, dz);
          rotor(distance, (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / Math.max(1, distance), drone.tracking);
        } else rotor();
      } else {
        beam.visible = lights.visible = false;
        if (last?.drone) {
          rotor();
          body.visible = !!state.droneCooldown;
        }
        if (body.visible) {
          // A destroyed drone tumbles. A completed patrol simply departs.
          fall += dt;
          body.position.y -= 16 * fall * dt;
          body.rotation.x += 6 * dt;
          body.rotation.z += 9 * dt;
          if (body.position.y <= .3) {
            body.visible = false;
            emit({ id: -1, kind: 'blast', x: body.position.x, y: .24, z: body.position.z });
          }
        }
      }
      if (body.visible) {
        blades.forEach((blade, i) => {
          blade.rotation.y += (i === 1 || i === 2 ? -1 : 1) * dt * (24 + 1.7 * i) / (1 + 3 * fall);
        });
      }
      last = state;
    },
  };
}
