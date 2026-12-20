import { DELHI_LIMIT, delhiWalls } from '../game/delhi';
import { hasHideouts, intactHideouts } from '../game/delhiHideouts';
import { segmentObstacleIntersection, type ArenaObstacle, type XzPoint } from '../game/physics';
import { createSeededRandom } from '../simulation/random';
import type { OnlineSnapshot, SurveillanceDrone } from './protocol';

export const SEARCH_SECONDS = 30;
export const LOCK_SECONDS = 2;
export const LOST_SECONDS = 6;
const distance = (a: XzPoint, b: XzPoint) => Math.hypot(a.x - b.x, a.z - b.z);
const bearing = (a: XzPoint, b: XzPoint) => Math.atan2(a.x - b.x, a.z - b.z);
const delta = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));
const ahead = (p: XzPoint, yaw: number, d: number) => ({
  x: p.x - d * Math.sin(yaw), z: p.z - d * Math.cos(yaw),
});
const inside = (p: XzPoint) => Math.max(Math.abs(p.x), Math.abs(p.z)) <= DELHI_LIMIT - 2;

// Treat intact shelters as camera cover, even from above. Clip the rendered
// footprint and the actual sensor with the same street-level masks.
function masks(state: OnlineSnapshot): ArenaObstacle[] {
  const blocks = delhiWalls(state.buildings);
  if (!hasHideouts(state)) return blocks;
  return [...blocks, ...intactHideouts(state.buildings).map(h => {
    const sideways = h.facing === 'east' || h.facing === 'west';
    const w = (sideways ? h.depth : h.width) / 2;
    const z = (sideways ? h.width : h.depth) / 2;
    return { minX: h.x - w, maxX: h.x + w, minZ: h.z - z, maxZ: h.z + z };
  })];
}

function scanRay(state: OnlineSnapshot, drone: SurveillanceDrone, walls: ArenaObstacle[], yaw: number) {
  const end = ahead(drone, yaw, drone.range);
  let reach = drone.range;
  for (const wall of walls) {
    if (wall.maxX < Math.min(drone.x, end.x) || wall.minX > Math.max(drone.x, end.x)
      || wall.maxZ < Math.min(drone.z, end.z) || wall.minZ > Math.max(drone.z, end.z)) continue;
    const hit = segmentObstacleIntersection(drone, end, wall);
    if (hit) reach = Math.min(reach, hit.near * drone.range);
  }
  for (const cloud of state.smokes) {
    if (cloud.life <= 0) continue;
    const x = drone.x - cloud.x, z = drone.z - cloud.z;
    const along = x * Math.sin(yaw) + z * Math.cos(yaw);
    const disc = cloud.radius ** 2 - (x * Math.cos(yaw) - z * Math.sin(yaw)) ** 2;
    if (disc >= 0 && along + Math.sqrt(disc) >= 0) reach = Math.min(reach, Math.max(0, along - Math.sqrt(disc)));
  }
  return reach;
}

export function droneFan(state: OnlineSnapshot, steps = 48): XzPoint[] {
  const d = state.drone;
  if (!d) return [];
  const walls = masks(state);
  const fan = [{ x: d.x, z: d.z }];
  for (let i = 0; i <= steps; i++) {
    const angle = d.yaw + d.halfAngle * (2 * i / steps - 1);
    fan.push(ahead(d, angle, scanRay(state, d, walls, angle)));
  }
  return fan;
}

export function droneSees(state: OnlineSnapshot, point: XzPoint) {
  const d = state.drone;
  if (!d || distance(d, point) > d.range) return false;
  const angle = bearing(d, point);
  if (Math.abs(delta(angle - d.yaw)) > d.halfAngle) return false;
  return distance(d, point) < scanRay(state, d, masks(state), angle);
}

// Launch along a clear approach to the reported body, never to the shooter.
function launch(state: OnlineSnapshot, report: XzPoint) {
  const rng = createSeededRandom(state.code + ':drone:' + state.round + ':' + state.tick);
  const walls = masks(state);
  const start = rng.range(-Math.PI, Math.PI);
  for (const radius of [21, 12, 6, 3]) {
    for (let i = 0; i < 24; i++) {
      const yaw = start + i * Math.PI / 12;
      const position = ahead(report, yaw, -radius);
      if (!inside(position) || walls.some(wall => {
        const cross = segmentObstacleIntersection(position, report, wall);
        return cross && cross.far < 1 || segmentObstacleIntersection(position, position, wall);
      })) continue;
      return { ...position, yaw };
    }
  }
  return { x: report.x, z: report.z, yaw: start };
}

function dispatch(state: OnlineSnapshot, point: XzPoint) {
  const living = state.players.slice(1).filter(p => p.lives);
  const assigned = (state.hunters ?? []).filter(id => living.some(p => p.id === id));
  const count = Math.min(3, living.length);
  if (assigned.length < count) {
    living.sort((a, b) => distance(a, point) - distance(b, point));
    for (const p of living) {
      if (!assigned.includes(p.id)) assigned.push(p.id);
      if (assigned.length === count) break;
    }
  }
  state.hunters = assigned;
  state.squadHunter = assigned[0];
}

function standDown(state: OnlineSnapshot) {
  state.hunters = [];
  delete state.squadHunter;
}

export function droneModel(generation: number) {
  const upgraded = generation >= 3;
  return { speed: upgraded ? 6.8 : 4.8, halfAngle: (upgraded ? 31 : 24) * Math.PI / 180,
    range: upgraded ? 46 : 40 };
}

// Fly along open lanes. A blocked sweep turns into the clearest adjacent
// street instead of crossing a roof or circling inside a building.
function nextLane(state: OnlineSnapshot, d: SurveillanceDrone, goal: XzPoint, sweep: number) {
  const walls = masks(state);
  const desired = bearing(d, goal);
  let best = -Infinity, lane = d.yaw;
  for (const reach of [15, 6, 2]) {
    for (let i = 0; i < 24; i++) {
      const angle = desired + i * Math.PI / 12;
      const point = ahead(d, angle, reach);
      if (!inside(point) || walls.some(w => segmentObstacleIntersection(d, point, w))) continue;
      const score = -distance(point, goal) + 6 * Math.cos(angle - d.yaw) + 4 * Math.sin(angle + sweep);
      if (score > best) { best = score; lane = angle; }
    }
    if (best > -Infinity) break;
  }
  return lane;
}

/** Private, per-run flight memory. New deployments keep only completed
 * rounds' hiding habits. Neither live player positions nor radar steer a search. */
export function createSurveillance() {
  const visits = new Map<number, number>();
  const currentVisits = new Set<number>();
  let origin: XzPoint, heading = 0, nextTurn = 0, sweep = 0;
  let shot: (XzPoint & {time: number}) | undefined;
  let prediction: XzPoint | undefined;
  let favourite: XzPoint | undefined;
  let nextSample = 0;
  return {
    reset(state: OnlineSnapshot) {
      for (const id of currentVisits) visits.set(id, (visits.get(id) ?? 0) + 1);
      currentVisits.clear();
      shot = prediction = favourite = undefined;
      nextSample = 0;
      delete state.drone;
      delete state.droneCooldown;
      delete state.alarmFlashUsed;
      delete state.escapedAt;
      state.stealthBonus = 0;
      standDown(state);
    },
    hear(point: XzPoint, time: number) {
      shot = { x: point.x, z: point.z, time };
    },
    report(state: OnlineSnapshot, point: XzPoint) {
      if (state.drone) return;
      state.alarmFlashUsed = state.projectiles.some(p => p.owner !== 'p1' && p.kind === 'flash');
      if (state.droneCooldown) return;
      const generation = state.generation ?? 1;
      const { range, halfAngle } = droneModel(generation);
      origin = { x: point.x, z: point.z };
      const spawn = launch(state, point);
      state.drone = { ...spawn, y: 9, hp: 40, range, halfAngle,
        life: SEARCH_SECONDS, tracking: false, lock: 0 };
      heading = spawn.yaw;
      nextTurn = state.time + 2.5;
      sweep = spawn.yaw;
      prediction = undefined;
      favourite = generation >= 7 && hasHideouts(state) ? intactHideouts(state.buildings)
        .filter(h => visits.has(h.id) && distance(h, origin) <= 85)
        .sort((a, b) => visits.get(b.id)! - visits.get(a.id)! || distance(a, origin) - distance(b, origin))[0]?.entry
        : undefined;
    },
    update(state: OnlineSnapshot, dt: number) {
      const { time, drone: d, players: [player], generation = 1 } = state;
      if (state.droneCooldown) state.droneCooldown = state.droneCooldown <= dt + 1e-7 ? 0 : state.droneCooldown - dt;
      if (time >= nextSample && hasHideouts(state)) {
        nextSample = time + 0.5;
        for (const h of intactHideouts(state.buildings)) {
          if (distance(h, player) < 3) currentVisits.add(h.id);
        }
      }
      if (!d) return;
      d.life -= dt;
      if (d.life < 1e-7) {
        if (!d.contact && player.lives > 0) {
          state.stealthBonus = (state.stealthBonus ?? 0) + 500;
          state.escapedAt = time;
          player.smoke++;
        }
        delete state.drone;
        standDown(state);
        return;
      }
      const seen = droneSees(state, player);
      d.lock = seen ? Math.min(LOCK_SECONDS, d.lock + dt) : 0;
      if (d.lock >= LOCK_SECONDS - 1e-7) d.lock = LOCK_SECONDS;
      d.tracking = d.lock === LOCK_SECONDS;
      if (d.tracking) {
        const previous = d.contact;
        if (generation >= 9 && previous && time - previous.time <= dt + 1e-6) {
          const lead = Math.min(1.25 / dt, 14 / Math.max(0.001, distance(player, previous)));
          prediction = { x: player.x + (player.x - previous.x) * lead, z: player.z + (player.z - previous.z) * lead };
        }
        d.contact = { x: player.x, z: player.z, time };
        dispatch(state, d.contact);
      } else if (d.contact && time - d.contact.time >= LOST_SECONDS - 1e-7) {
        delete d.contact;
        standDown(state);
        prediction = undefined;
      } else if (d.contact) {
        state.hunters = state.hunters?.filter(id => state.players.some(p => p.id === id && p.lives));
        state.squadHunter = state.hunters?.[0];
      }

      // Hover during acquisition so the player can see and escape the beam.
      if (seen && !d.tracking) return;
      const sound = generation >= 5 && shot && time - shot.time <= 5 && distance(shot, d) < 90 ? shot : undefined;
      const focus = d.tracking ? d.contact : prediction ?? d.contact ?? sound
        ?? (d.life < 23 && d.life > 10 ? favourite : undefined);
      if (time >= nextTurn) {
        sweep += 2.4;
        heading = nextLane(state, d, focus ?? ahead(origin, sweep, 24), sweep);
        nextTurn = time + 2;
      }
      const desired = focus ? bearing(d, focus) : heading + 0.28 * Math.sin((SEARCH_SECONDS - d.life) * 1.3);
      const turn = dt * (d.tracking ? 2.2 : 1.15);
      d.yaw += Math.max(-turn, Math.min(turn, delta(desired - d.yaw)));
      if (focus && distance(d, focus) < 16) return;
      const target = ahead(d, heading, droneModel(generation).speed * dt);
      if (inside(target) && !masks(state).some(w => segmentObstacleIntersection(d, target, w))) {
        d.x = target.x;
        d.z = target.z;
      } else nextTurn = time;
    },
  };
}
