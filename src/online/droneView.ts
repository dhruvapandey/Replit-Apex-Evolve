import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { HIDEOUT_ROOF } from '../game/delhiHideouts';
import { ArmorBatch } from './armorGeometry';
import type { OnlineEvent, OnlineSnapshot, SurveillanceDrone } from './protocol';
import { DRONE_COUNT, droneFan, litSkylights } from './surveillance';

const SEARCH = 0xffd541, ROAMING = 0xc299ff, LOCKED = 0xff4021;

// The tips sweep a 1.15 m radius matching the collision hull. Batch the
// stationary fittings into the fuselage and reuse one propeller geometry.
function quadcopterFactory() {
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
  const blurMaterial = new THREE.MeshBasicMaterial({ color: dark, side: THREE.DoubleSide,
    transparent: true, opacity: .19, depthWrite: false });
  const hubs: THREE.Vector3[] = [];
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
      leds.drum(0xffffff, [x, .185, z], .105, .042, 'y', 10);
      frame.drum(silver, [x, .248, z], .041, .082, 'y', 10);
      leds.drum(0xffffff, [x, .022, z], .107, .046, 'y', 10);
      hubs.push(new THREE.Vector3(x, .249, z));
    }
  }
  // Share geometry and paint across the fleet, but each gimbal needs its own lock color.
  const shell = frame.finish(), lamps = leds.finish();
  const rings = hubs.map(h => new THREE.RingGeometry(.054, .34, 24).rotateX(-Math.PI / 2).translate(h.x, h.y, h.z));
  const blur = mergeGeometries(rings);
  rings.forEach(ring => ring.dispose());
  return () => {
    const body = new THREE.Group();
    body.name = 'Surveillance quadcopter';
    const blades = hubs.map(hub => {
      const motor = new THREE.Mesh(blade, paint);
      motor.position.copy(hub);
      body.add(motor);
      return motor;
    });
    const hull = new THREE.Mesh(shell, paint);
    hull.castShadow = true;
    const lights = new THREE.Mesh(lamps, new THREE.MeshBasicMaterial({ color: SEARCH, toneMapped: false }));
    body.add(hull, lights, new THREE.Mesh(blur, blurMaterial));
    return { body, lights, blades };
  };
}

// Share the clipped camera footprint with the map and detection logic. One
// pass for both the lit pavement and the air, plus a crisp perimeter line.
function searchlight() {
  const steps = 48, border = steps + 2;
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
  // Two roof openings fit in the same dynamic buffers as the main cone.
  // Each has a vivid floor patch and a softer shaft up to the ceiling.
  const footprint = indices.length, perimeter = edges.length;
  const windows = 2, stride = 12;
  for (let n = 0; n < windows; n++) {
    const start = apex + 1 + n * stride;
    indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
    for (const alpha of [.56, .045, .19]) {
      for (let i = 0; i < 4; i++) colors.push(1, 1, 1, alpha);
    }
    for (let corner = 0; corner < 4; corner++) {
      const i = start + corner, j = start + (corner + 1) % 4;
      edges.push(i, j);
      indices.push(i + 4, j + 4, i + 8, j + 4, j + 8, i + 8);
    }
  }
  const patchFaces = (indices.length - footprint) / windows, patchEdges = (edges.length - perimeter) / windows;
  const positions = new THREE.BufferAttribute(new Float32Array(colors.length / 4 * 3), 3)
    .setUsage(THREE.DynamicDrawUsage);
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
  const bounds = new THREE.Sphere();
  geo.boundingSphere = line.boundingSphere = bounds;
  beam.renderOrder = 4;
  outline.renderOrder = 5;
  beam.add(outline);
  return {
    beam,
    sync(state: OnlineSnapshot, drone: SurveillanceDrone, color: THREE.Color) {
      const fan = droneFan(state, drone, steps);
      beam.visible = fan.length === border;
      if (!beam.visible) return;
      bounds.center.set(drone.x, 0, drone.z);
      bounds.radius = Math.max(drone.y, drone.range) + 1;
      for (let i = 0; i < fan.length; i++) {
        const p = fan[i];
        positions.setXYZ(i, p.x, .045, p.z);
        positions.setXYZ(i + border, p.x, .045, p.z);
      }
      positions.setXYZ(apex, drone.x - .28 * Math.sin(drone.yaw), drone.y - .436,
        drone.z - .28 * Math.cos(drone.yaw));
      const patches = litSkylights(state, drone);
      geo.setDrawRange(0, footprint + patches.length * patchFaces);
      line.setDrawRange(0, perimeter + patches.length * patchEdges);
      patches.forEach(({ minX, maxX, minZ, maxZ }, n) => {
        const start = apex + 1 + n * stride;
        for (let i = 0; i < stride; i++) {
          const corner = i % 4;
          positions.setXYZ(start + i, corner === 1 || corner === 2 ? maxX : minX,
            i < 8 ? .205 : HIDEOUT_ROOF.bottom, corner >= 2 ? maxZ : minZ);
        }
      });
      positions.needsUpdate = true;
      beam.material.color.copy(color);
      outline.material.color.copy(color);
    },
  };
}

export function createDroneView(scene: THREE.Scene, emit: (event: OnlineEvent) => void,
  rotor: (distance?: number, pan?: number, tracking?: boolean) => void) {
  const quadcopter = quadcopterFactory();
  // A lost sector leaves an empty slot. Never shift the surviving models down
  // an index: a falling hull and the next responder may be visible together.
  function makeSlot() {
    const craft = quadcopter(), light = searchlight();
    craft.body.visible = light.beam.visible = false;
    scene.add(craft.body, light.beam);
    return { ...craft, ...light, fall: 0, drone: undefined as SurveillanceDrone | undefined };
  }
  const fleet = Array.from({ length: DRONE_COUNT }, makeSlot);
  let last: OnlineSnapshot | undefined;
  let wasPreview = false;
  return {
    silence: () => rotor(),
    update(state: OnlineSnapshot, dt: number, yaw: number, silent = false) {
      const drones = state.phase === 'playing' ? state.drones : undefined;
      const me = state.players[0];
      let nearest: SurveillanceDrone | undefined;
      let distance = Infinity;
      // Grow once per new generation. Keep the old slots for retries and
      // index directly by ID rather than searching the fleet for each model.
      for (const drone of drones ?? []) {
        while (fleet.length <= drone.id) fleet.push(makeSlot());
        fleet[drone.id].drone = drone;
      }
      fleet.forEach((slot, id) => {
        const { body, beam, lights, blades, drone } = slot;
        slot.drone = undefined;
        if (drone) {
          body.visible = lights.visible = true;
          slot.fall = 0;
          if (last !== state) {
            lights.material.color.setHex(drone.tracking ? LOCKED : id >= DRONE_COUNT ? ROAMING : SEARCH);
            slot.sync(state, drone, lights.material.color);
          }
          const bob = Math.sin(state.time * 5.5 + id);
          body.position.set(drone.x, drone.y + .035 * bob, drone.z);
          body.rotation.set(-.043 + .018 * bob, drone.yaw, .037 * Math.cos(state.time * 3.4 + id), 'YXZ');
          const gap = Math.hypot(drone.x - me.x, drone.y - me.y, drone.z - me.z);
          // Beyond this point only the combined rotor blur is discernible.
          for (const blade of blades) blade.visible = silent || gap < 65;
          if (dt > 0 && !silent && gap < distance) { nearest = drone; distance = gap; }
        } else {
          beam.visible = lights.visible = false;
          // Silent flyovers are previews, not real takedowns.
          if (silent || wasPreview || !drones || last?.round !== state.round) {
            body.visible = false;
            slot.fall = 0;
          } else if (body.visible) {
            slot.fall += dt;
            body.position.y -= 16 * slot.fall * dt;
            body.rotation.x += 6 * dt;
            body.rotation.z += 9 * dt;
            if (body.position.y <= .3) {
              body.visible = false;
              slot.fall = 0;
              emit({ id: -1, kind: 'blast', x: body.position.x, y: .24, z: body.position.z });
            }
          }
        }
        if (body.visible && blades[0].visible) blades.forEach((blade, i) => {
          blade.rotation.y += (i === 1 || i === 2 ? -1 : 1) * dt * (24 + 1.7 * i) / (1 + 3 * slot.fall);
        });
      });
      if (nearest) {
        const dx = nearest.x - me.x, dz = nearest.z - me.z;
        rotor(distance, (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / Math.max(1, distance), nearest.tracking);
      } else rotor();
      last = state;
      wasPreview = silent;
    },
  };
}
