import { delhiWalls } from '../game/delhi';
import { hasHideouts, HIDEOUT_ROOF, hideoutBounds, hideoutSkylights, intactHideouts } from '../game/delhiHideouts';
import { delhiRoute, type DangerZone } from './delhiNavigation';
import { planIncident } from './incidentSearch';
import { segmentObstacleIntersection, type ArenaObstacle, type XzPoint } from '../game/physics';
import { createPatrols, DRONE_COUNT, droneModel } from './dronePatrol';
import { escortStation } from './escort';
import { createSeededRandom, type RandomSource } from '../simulation/random';
import type { OnlineSnapshot, PlayerId, SurveillanceDrone } from './protocol';

export { DRONE_COUNT, droneCount, droneModel } from './dronePatrol';
export const RESPONSE_INTERVAL = 6;
export const SEARCH_SECONDS = 30;
export const LOST_SECONDS = 6;
const distance = (a: XzPoint, b: XzPoint) => Math.hypot(a.x - b.x, a.z - b.z);
const bearing = (a: XzPoint, b: XzPoint) => Math.atan2(a.x - b.x, a.z - b.z);
const delta = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));
const ahead = (p: XzPoint, yaw: number, d: number) => ({
  x: p.x - d * Math.sin(yaw), z: p.z - d * Math.cos(yaw),
});

// The street beam stops at the roof edge. A separate downward view can
// penetrate a skylight, but never grant vision into the rest of the room.
function masks(state: OnlineSnapshot): ArenaObstacle[] {
  const blocks = delhiWalls(state.buildings);
  if (!hasHideouts(state)) return blocks;
  return [...blocks, ...intactHideouts(state.buildings).map(hideoutBounds)];
}

function inside(rect: ArenaObstacle, point: XzPoint) {
  return point.x > rect.minX && point.x < rect.maxX && point.z > rect.minZ && point.z < rect.maxZ;
}

export function shelterAt(state: OnlineSnapshot, point: XzPoint) {
  if (!hasHideouts(state)) return;
  return intactHideouts(state.buildings).find(h =>
    Math.abs(point.x - h.x) <= 4 && Math.abs(point.z - h.z) <= 4 && inside(hideoutBounds(h), point));
}

export function underHideoutRoof(state: OnlineSnapshot, point: XzPoint) {
  const site = shelterAt(state, point);
  return !!site && !hideoutSkylights(site).some(hole => inside(hole, point));
}

export function underSkylight(state: OnlineSnapshot, point: XzPoint) {
  const site = shelterAt(state, point);
  return !!site && hideoutSkylights(site).some(hole => inside(hole, point));
}

// Project each opening down to standing eye level. Only the intersection
// with the sunlit square is vulnerable; solid roof always means safe cover.
// Use exactly these patches in the sensor, 3D searchlight and map.
export function litSkylights(state: OnlineSnapshot, d: SurveillanceDrone): ArenaObstacle[] {
  if (!hasHideouts(state) || d.y <= HIDEOUT_ROOF.top) return [];
  const site = intactHideouts(state.buildings).find(h => Math.abs(d.x - h.x) < 10 && Math.abs(d.z - h.z) < 10);
  if (!site) return [];
  const scale = (HIDEOUT_ROOF.top - 1.65) / (d.y - HIDEOUT_ROOF.top);
  const lit: ArenaObstacle[] = [];
  for (const hole of hideoutSkylights(site)) {
    const minX = hole.minX + Math.max(0, hole.minX - d.x) * scale;
    const maxX = hole.maxX + Math.min(0, hole.maxX - d.x) * scale;
    const minZ = hole.minZ + Math.max(0, hole.minZ - d.z) * scale;
    const maxZ = hole.maxZ + Math.min(0, hole.maxZ - d.z) * scale;
    if (maxX <= minX || maxZ <= minZ) continue;
    if (state.smokes.some(s => s.life > 0 && Math.hypot(
      Math.max(0, minX - s.x, s.x - maxX), Math.max(0, minZ - s.z, s.z - maxZ),
    ) <= s.radius)) continue;
    lit.push({ minX, maxX, minZ, maxZ });
  }
  return lit;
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

export function droneFan(state: OnlineSnapshot, d: SurveillanceDrone, steps = 48): XzPoint[] {
  const walls = masks(state);
  const fan = [{ x: d.x, z: d.z }];
  for (let i = 0; i <= steps; i++) {
    const angle = d.yaw + d.halfAngle * (2 * i / steps - 1);
    fan.push(ahead(d, angle, scanRay(state, d, walls, angle)));
  }
  return fan;
}

export function droneSees(state: OnlineSnapshot, d: SurveillanceDrone, point: XzPoint) {
  const gap = distance(d, point);
  if (gap > d.range) return false;
  if (shelterAt(state, point)) return litSkylights(state, d).some(rect => inside(rect, point));
  const angle = bearing(d, point);
  if (Math.abs(delta(angle - d.yaw)) > d.halfAngle) return false;
  return gap < scanRay(state, d, masks(state), angle);
}

function dispatch(state: OnlineSnapshot, point: XzPoint, count: number) {
  const living = state.players.slice(1).filter(p => p.lives);
  living.sort((a, b) => distance(a, point) - distance(b, point));
  state.hunters = living.slice(0, count).map(p => p.id);
  state.squadHunter = state.hunters[0];
}
function standDown(state: OnlineSnapshot) {
  state.hunters = [];
  delete state.squadHunter;
  delete state.huntReport;
}

type Flight = {
  patrol: ReturnType<typeof createPatrols>[number]['patrol'];
  rng: RandomSource;
  sweepUntil?: number;
  path: XzPoint[];
  dispatchAt?: number;
  target?: XzPoint;
  prediction?: XzPoint;
  escortCheck?: number;
  escortYaw?: number;
  sector?: { near: XzPoint; far: XzPoint };
};

function route(state: OnlineSnapshot, d: SurveillanceDrone, goal: XzPoint, risk?: DangerZone[]) {
  // The quadcopters fit over low roofs. Keep them on the main streets and
  // crossings around tall buildings, even when a report is across the river.
  return delhiRoute(d, goal, state.buildings, false, risk).slice(1);
}

function fly(state: OnlineSnapshot, d: SurveillanceDrone, plan: Flight, dt: number, look?: XzPoint) {
  const point = plan.path[0];
  if (look || point || plan.escortYaw !== undefined) {
    const turn = dt * (d.tracking || d.escort ? 2.2 : 1.15);
    const desired = look ? bearing(d, look) : plan.escortYaw
      ?? bearing(d, point) + .27 * Math.sin(state.time * .8 + d.id);
    const ease = d.escort && !d.tracking ? Math.min(1, dt * 7) : 1;
    d.yaw += Math.max(-turn, Math.min(turn, delta(desired - d.yaw) * ease));
  }
  const generation = state.generation ?? 1;
  if (!point || (!d.escort && generation === 1 && d.tracking && look && distance(d, look) < 16)) return;
  const pace = droneModel(generation, d.id, d.escort).speed;
  // Small, continuous changes of pace complicate leading a fast roamer.
  // Follow the planned line so even a burst of speed cannot clip a building.
  const variance = d.id >= DRONE_COUNT ? .19 : Math.min(.1, .02 * (generation - 1));
  const speed = pace * (1 + variance * Math.sin(state.time * 1.8 + d.id * 3.7));
  // Cruise quickly across districts, then ease down to a shootable search speed.
  const approach = look ? Math.min(4, 1.25 + Math.max(0, distance(d, look) - 24) / 8) : 4;
  const gap = distance(d, point);
  // Catch a sprint, then ease into a hovering guard station. Don't ease
  // into intermediate turns or the escort can stall at a building corner.
  const stride = d.escort ? Math.min(3, 1 + distance(d, state.players[1]) / 10)
    : d.mode === 'patrol' ? 1 : d.mode === 'returning' ? 2 : approach;
  const travel = dt * (d.escort && plan.path.length === 1 ? Math.min(speed * stride, gap * 6) : speed * stride);
  if (gap <= travel) {
    d.x = point.x;
    d.z = point.z;
    plan.path.shift();
  } else {
    d.x += (point.x - d.x) * travel / gap;
    d.z += (point.z - d.z) * travel / gap;
  }
}


// After the first win, close observers make short passes across the player's
// sightline. Use reachable points, not a cosmetic offset from the hitbox.
function sweep(state: OnlineSnapshot, d: SurveillanceDrone, plan: Flight) {
  if (!d.tracking || !d.contact || distance(d, d.contact) > 16) {
    delete plan.sweepUntil;
    return false;
  }
  if (plan.sweepUntil && state.time < plan.sweepUntil && plan.path.length) return true;
  const side = plan.rng.chance(.5) ? 1 : -1;
  const span = plan.rng.range(6, 11);
  const angle = bearing(d, d.contact);
  for (const offset of [side, -side, 2]) {
    const path = route(state, d, ahead(d, angle + offset * Math.PI / 2, span));
    if (path.length !== 1 || distance(d, path[0]) < 3) continue;
    plan.path = path;
    plan.sweepUntil = state.time + plan.rng.range(.8, 1.35);
    plan.target = d.contact;
    return true;
  }
  return false;
}

/** A plan follows its aircraft ID, not its position in the surviving fleet. */
export function createSurveillance() {
  const visits = new Map<number, number>();
  const currentVisits = new Set<number>();
  const flights: Flight[] = [];
  let shot: (XzPoint & {time: number}) | undefined;
  let incident: XzPoint | undefined;
  let search: ReturnType<typeof planIncident> | undefined;
  let nextSample = 0;
  let lastLock = -Infinity;

  function respond(state: OnlineSnapshot, d: SurveillanceDrone, plan: Flight) {
    d.mode = 'responding';
    delete plan.dispatchAt;
    plan.target = plan.sector?.near ?? incident!;
    plan.path = route(state, d, plan.target, plan.sector ? search?.risk : undefined);
  }

  return {
    searchOrder(id: PlayerId) {
      return search?.orders.get(id);
    },
    reset(state: OnlineSnapshot) {
      for (const id of currentVisits) visits.set(id, (visits.get(id) ?? 0) + 1);
      currentVisits.clear();
      shot = incident = undefined;
      search = undefined;
      lastLock = -Infinity;
      nextSample = 0;
      flights.length = 0;
      delete state.searchUntil;
      delete state.lastDroneDownAt;
      delete state.alarmFlashUsed;
      delete state.escapedAt;
      state.stealthBonus = 0;
      standDown(state);
      state.drones = createPatrols(state).map(({ drone, patrol }) => {
        const rng = createSeededRandom(state.code + ':sweep:' + state.round + ':' + drone.id);
        flights[drone.id] = { patrol, rng, path: patrol.next(drone) };
        return drone;
      });
    },
    hear(point: XzPoint, time: number) {
      shot = { x: point.x, z: point.z, time };
    },
    report(state: OnlineSnapshot, point: XzPoint, casualty?: { danger: readonly DangerZone[] }) {
      // Guards can investigate a body even if the entire air wing is down.
      // An actual sighting always takes priority over a casualty report.
      if (!state.searchUntil && !state.hunters?.length) {
        state.alarmFlashUsed = state.projectiles.some(p => p.owner !== 'p1' && p.kind === 'flash');
      }
      if (casualty && state.time - lastLock < LOST_SECONDS) return;
      search = casualty ? planIncident(state, point, casualty.danger) : undefined;
      if (state.time - lastLock >= LOST_SECONDS) {
        state.huntReport = { x: point.x, z: point.z, time: state.time };
        if (search) {
          state.hunters = [...search.orders.keys()];
          state.squadHunter = state.hunters[0];
        } else dispatch(state, point, 2);
      }
      if (!state.drones?.length) return;
      incident = { x: point.x, z: point.z };
      const available = state.drones.filter(d => !d.escort).sort((a, b) =>
        Number(b.mode === 'responding') - Number(a.mode === 'responding') || distance(a, point) - distance(b, point));
      for (const d of available) delete flights[d.id].sector;
      if (search) {
        // One investigator only. Match remaining flights to the longest
        // exposed streets, with the nearest aircraft taking each sector.
        const wing = available.splice(1);
        for (const lane of search.sectors) {
          if (!wing.length) break;
          wing.sort((a, b) => Number(b.mode === 'responding') - Number(a.mode === 'responding')
            || distance(a, lane.near) - distance(b, lane.near));
          const scout = wing.shift()!;
          flights[scout.id].sector = lane;
          available.push(scout);
        }
        // No second rush down a dead end. Surplus aircraft keep their patrols.
        for (const extra of wing) {
          const plan = flights[extra.id];
          delete plan.dispatchAt;
          if (extra.mode === 'responding') {
            extra.mode = 'returning';
            plan.path = plan.patrol.returnPath(extra);
          }
        }
      }
      if (state.searchUntil) {
        // Redirect an ongoing search without extending it or dispatching the
        // remaining patrols early. A confirmed sighting still takes priority.
        let due = state.time;
        for (const d of available) {
          const plan = flights[d.id];
          if (d.mode === 'responding') {
            if (!d.tracking) respond(state, d, plan);
          } else {
            due = Math.max(due + RESPONSE_INTERVAL, plan.dispatchAt ?? 0);
            plan.dispatchAt = due;
          }
        }
        return;
      }
      if (!available.length) return;
      state.searchUntil = state.time + SEARCH_SECONDS + RESPONSE_INTERVAL * (available.length - 1);
      available.forEach((d, i) => {
        const plan = flights[d.id];
        if (i === 0) respond(state, d, plan);
        else plan.dispatchAt = state.time + RESPONSE_INTERVAL * i;
      });
    },
    update(state: OnlineSnapshot, dt: number, guardSight: boolean) {
      const { time, drones = [], players: [player], generation = 1 } = state;
      if (time >= nextSample && hasHideouts(state)) {
        nextSample = time + 0.5;
        for (const h of intactHideouts(state.buildings)) {
          if (distance(h, player) < 3) currentVisits.add(h.id);
        }
      }

      let spotted = guardSight;
      for (const d of drones) {
        const plan = flights[d.id];
        if (plan.dispatchAt !== undefined && time + 1e-7 >= plan.dispatchAt) respond(state, d, plan);
        d.tracking = droneSees(state, d, player);
        if (d.tracking) {
          spotted = true;
          const previous = d.contact;
          if (generation >= 9 && previous && time - previous.time <= dt + 1e-6) {
            const lead = Math.min(1.25 / dt, 14 / Math.max(1, distance(player, previous)));
            plan.prediction = { x: player.x + (player.x - previous.x) * lead, z: player.z + (player.z - previous.z) * lead };
          }
          d.contact = { x: player.x, z: player.z, time };
        } else if (d.contact && time - d.contact.time >= LOST_SECONDS - 1e-7) {
          delete d.contact;
          delete plan.prediction;
        }
        const sound = generation >= 5 && shot && time - shot.time <= 5 && distance(shot, d) < 90 ? shot : undefined;
        let focus = d.tracking ? d.contact : plan.prediction ?? d.contact ?? sound;
        if (d.escort) {
          // Never peel off in pursuit. Use the ordinary sight and report
          // rules, but keep the airframe with the duelist even under alarm.
          if (time >= (plan.escortCheck ?? 0)) {
            const station = escortStation(state);
            plan.escortYaw = station.yaw;
            plan.path = route(state, d, station.at);
            plan.escortCheck = time + .2;
          }
          if (!d.tracking) focus = undefined;
        } else if (d.mode === 'responding') {
          const target = focus ?? incident!;
          const crossing = generation > 1 && sweep(state, d, plan);
          if (!crossing && focus && (!plan.target || distance(plan.target, target) > 10)) {
            plan.path = route(state, d, target);
            plan.target = target;
          }
          if (plan.sector && !focus) {
            // Sweep out and back along the lane, looking down the street
            // rather than staring back at the original incident.
            const { near, far } = plan.sector;
            if (!plan.path.length) {
              plan.target = plan.target === far ? near : far;
              plan.path = route(state, d, plan.target, search?.risk);
            }
            if (plan.path.length <= 1) focus = plan.target;
          } else if (!plan.path.length && !focus) {
            // Circle the incident via distinct adjacent streets. Later rounds
            // also inspect entrances used in earlier generations.
            const favourite = generation >= 7 && hasHideouts(state) && plan.target === incident
              ? intactHideouts(state.buildings).filter(h => visits.has(h.id) && distance(h, incident!) < 85)
                .sort((a, b) => visits.get(b.id)! - visits.get(a.id)! || distance(d, a) - distance(d, b))[0]?.entry
              : undefined;
            const aim = favourite ?? ahead(incident!, d.id * Math.PI / 2 + time * .4, 22);
            plan.path = route(state, d, aim);
            plan.target = aim;
          }
          if (!plan.sector && !focus && distance(d, incident!) < 46) focus = incident;
        } else if (!plan.path.length) {
          d.mode = 'patrol';
          plan.path = plan.patrol.next(d);
        }
        fly(state, d, plan, dt, focus);
      }

      if (spotted) {
        search?.orders.clear();
        if (!state.hunters?.length && !state.searchUntil && !state.alarm) {
          state.alarmFlashUsed = state.projectiles.some(p => p.owner !== 'p1' && p.kind === 'flash');
        }
        lastLock = time;
        state.huntReport = { x: player.x, z: player.z, time };
        const responders = Math.min(3, state.players.length - 1);
        if (state.hunters?.length !== responders || !state.hunters.every(id => state.players.some(p => p.id === id && p.lives))) {
          dispatch(state, player, responders);
        }
      } else if (state.huntReport) {
        const hasContact = time - lastLock < LOST_SECONDS - 1e-7;
        if (hasContact || (state.alarm && state.huntReport.time > lastLock)) {
          state.hunters = state.hunters?.filter(id => state.players.some(p => p.id === id && p.lives));
          state.squadHunter = state.hunters?.[0];
        } else {
          search?.orders.clear();
          standDown(state);
        }
      }
      if (state.searchUntil && (state.searchUntil <= time + 1e-7 || !drones.length)) {
        if (drones.length && time - lastLock >= LOST_SECONDS && player.lives > 0) {
          state.stealthBonus = (state.stealthBonus ?? 0) + 500;
          state.escapedAt = time;
          player.smoke++;
        }
        delete state.searchUntil;
        incident = undefined;
        // Ground orders expire with the alarm, even if the last aircraft
        // is shot down first. Never turn a body back into a firing fix.
        for (const d of drones) {
          if (d.escort || d.mode !== 'responding') {
            delete flights[d.id].dispatchAt;
            continue;
          }
          const plan = flights[d.id];
          delete plan.dispatchAt;
          delete plan.target;
          delete plan.sector;
          plan.path = plan.patrol.returnPath(d);
          d.mode = 'returning';
        }
      }
      return spotted;
    },
  };
}
