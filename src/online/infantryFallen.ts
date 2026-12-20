import * as THREE from 'three';
import { DELHI_ARENA, DELHI_LIMIT, DELHI_WATER, delhiWalls } from '../game/delhi';
import { segmentObstacleIntersection, type XzPoint } from '../game/physics';
import { intactHideouts } from '../game/delhiHideouts';
import type { createSoldier } from './infantryModels';
import type { OnlineBuilding, OnlinePlayer } from './protocol';

function ground(p: XzPoint, buildings: OnlineBuilding[]) {
  if (intactHideouts(buildings).some(h => {
    const vertical = h.facing === 'north' || h.facing === 'south';
    return Math.abs(h.x - p.x) < (vertical ? 4 : 3) && Math.abs(h.z - p.z) < (vertical ? 3 : 4);
  })) return 0.184;
  for (const [x, z, w, , d] of DELHI_ARENA.cover) {
    const apron = w === 5 ? 0.45 : 1.65;
    if (Math.abs(x - p.x) <= w / 2 + apron && Math.abs(z - p.z) <= d / 2 + apron) return 0.11;
  }
  return 0;
}

export function restingPose(position: XzPoint, yaw: number, buildings: OnlineBuilding[] = []) {
  const blocked = [...delhiWalls(buildings, true), ...DELHI_WATER].map(w => ({
    minX: w.minX - 0.35, maxX: w.maxX + 0.35, minZ: w.minZ - 0.35, maxZ: w.maxZ + 0.35,
  }));
  for (const shift of [0, 0.35, -0.35, 0.95, -0.95]) {
    for (let i = 0; i < 16; i++) {
      const turn = (i % 2 ? 1 : -1) * Math.ceil(i / 2) * Math.PI / 16;
      const at = (offset: number) => ({
        x: position.x + Math.sin(yaw + turn) * offset,
        z: position.z + Math.cos(yaw + turn) * offset,
      });
      const feet = at(shift - 1), head = at(shift + 1);
      if (Math.max(Math.abs(feet.x), Math.abs(feet.z), Math.abs(head.x), Math.abs(head.z)) > DELHI_LIMIT - 0.35
        || blocked.some(w => segmentObstacleIntersection(feet, head, w))) continue;
      return { ...at(shift), turn, y: ground(at(shift + 0.36), buildings) };
    }
  }
  return { x: position.x, z: position.z, turn: 0, y: ground(position, buildings) };
}

// Low, irregular stain beneath the shoulder. One plane of triangles, no
// texture loads or per-frame geometry, owned by the soldier's scene.
function bloodMark() {
  const points = [0, 0, 0], faces: number[] = [];
  const count = 36;
  for (let i = 0; i < count; i++) {
    const a = i * 2 * Math.PI / count;
    const r = 1 + 0.14 * Math.sin(a * 3) + 0.09 * Math.sin(a * 7) + 0.055 * Math.cos(a * 13);
    points.push(0.37 * r * Math.cos(a), 0, 0.29 * r * Math.sin(a));
    faces.push(0, (i + 1) % count + 1, i + 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geometry.setIndex(faces);
  const material = new THREE.MeshBasicMaterial({
    color: 0x691e19, transparent: true, opacity: 0.84, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1,
  });
  const mark = new THREE.Mesh(geometry, material);
  mark.renderOrder = 1;
  return mark;
}

export function createCasualty(model: ReturnType<typeof createSoldier>) {
  let rest: ReturnType<typeof restingPose> | undefined;
  let mark: ReturnType<typeof bloodMark> | undefined;
  let elapsed = 0;
  const { group } = model;
  return {
    update(player: OnlinePlayer, dt: number, buildings?: OnlineBuilding[]) {
      group.visible = true;
      if (elapsed >= 1.6) return;
      const side = Number(player.id.slice(1)) % 2 ? 1 : -1;
      if (!mark) {
        mark = bloodMark();
        group.add(mark);
      }
      if (!rest) {
        rest = restingPose(player, player.yaw, buildings);
        mark.position.set(0.13 * side, 0.021, 0.42);
      }
      const falling = elapsed < 0.68;
      elapsed += dt;
      if (falling) {
        const t = Math.min(1, elapsed / 0.68);
        const slide = THREE.MathUtils.smoothstep(t, 0.06, 0.88);
        group.rotation.y = player.yaw + rest.turn * slide;
        group.position.set(THREE.MathUtils.lerp(player.x, rest.x, slide),
          THREE.MathUtils.lerp(player.y, rest.y, slide), THREE.MathUtils.lerp(player.z, rest.z, slide));
        model.collapse(t, side, !!player.infantry?.crouch);
      }
      mark.visible = elapsed >= 0.58;
      mark.scale.setScalar(THREE.MathUtils.smoothstep(elapsed, 0.52, 1.6));
    },
    reset() {
      if (!rest) return;
      rest = undefined;
      elapsed = 0;
      if (mark) mark.visible = false;
      model.stand();
    },
  };
}
