import { delhiWalls } from '../game/delhi';
import { hasHideouts, hideoutBounds, intactHideouts } from '../game/delhiHideouts';
import { delhiRoute } from './delhiNavigation';
import { segmentObstacleIntersection, type ArenaObstacle, type XzPoint } from '../game/physics';
import { createSeededRandom } from '../simulation/random';
import type { OnlineSnapshot, SurveillanceDrone } from './protocol';

export const DRONE_COUNT = 4;
export const RESPONSE_INTERVAL = 6;
export const SEARCH_SECONDS = 30;
export const LOCK_SECONDS = 2;
export const LOST_SECONDS = 6;
const distance = (a: XzPoint, b: XzPoint) => Math.hypot(a.x - b.x, a.z - b.z);
const bearing = (a: XzPoint, b: XzPoint) => Math.atan2(a.x - b.x, a.z - b.z);
const delta = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));
const ahead = (p: XzPoint, yaw: number, d: number) => ({
  x: p.x - d * Math.sin(yaw), z: p.z - d * Math.cos(yaw),
});

// Treat intact shelters as camera cover, even from above. Clip the rendered
// footprint and the actual sensor with the same street-level masks.
function masks(state: OnlineSnapshot): ArenaObstacle[] {
  const blocks = delhiWalls(state.buildings);
  if (!hasHideouts(state)) return blocks;
  return [...blocks, ...intactHideouts(state.buildings).map(hideoutBounds)];
}

export function underHideoutRoof(state: OnlineSnapshot, point: XzPoint) {
  return hasHideouts(state) && intactHideouts(state.buildings).some(site => {
    const roof = hideoutBounds(site);
    return point.x >= roof.minX && point.x <= roof.maxX && point.z >= roof.minZ && point.z <= roof.maxZ;
  });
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
  if (distance(d, point) > d.range) return false;
  const angle = bearing(d, point);
  if (Math.abs(delta(angle - d.yaw)) > d.halfAngle) return false;
  return distance(d, point) < scanRay(state, d, masks(state), angle);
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

export function droneModel(generation: number) {
  const upgraded = generation >= 3;
  return { speed: upgraded ? 6.8 : 4.8, halfAngle: (upgraded ? 31 : 24) * Math.PI / 180,
    range: upgraded ? 46 : 40 };
}

// Street loops cover both the inner lanes and outer streets. Each sector
// mirrors the same clear intersections; only alarms can take it off its beat.
const circuit = [[28, 54], [28, 108], [80, 108], [80, 163], [168, 163],
  [168, 54], [128, 54], [128, 5], [80, 5], [80, 54]];

function station(id: number, index: number): XzPoint {
  const [x, z] = circuit[index];
  return { x: id % 2 ? x : -x, z: id < 2 ? -z : z };
}

type Flight = {
  station: number;
  path: XzPoint[];
  dispatchAt?: number;
  target?: XzPoint;
  prediction?: XzPoint;
};

function nearestStation(d: SurveillanceDrone) {
  let best = 0;
  for (let i = 1; i < circuit.length; i++) {
    if (distance(d, station(d.id, i)) < distance(d, station(d.id, best))) best = i;
  }
  return best;
}

function route(state: OnlineSnapshot, d: SurveillanceDrone, goal: XzPoint) {
  // The quadcopters fit over low roofs. Keep them on the main streets and
  // crossings around tall buildings, even when a report is across the river.
  return delhiRoute(d, goal, state.buildings).slice(1);
}

function fly(state: OnlineSnapshot, d: SurveillanceDrone, plan: Flight, dt: number, look?: XzPoint) {
  // Hold the beam still during acquisition so a player can dodge it, but
  // a stationary player can't escape just because a waypoint is behind us.
  if (d.lock && !d.tracking) return;
  const point = plan.path[0];
  const focus = look ?? point;
  if (focus) {
    const turn = dt * (d.tracking ? 2.2 : 1.15);
    const desired = bearing(d, focus) + (look ? 0 : .27 * Math.sin(state.time * .8 + d.id));
    d.yaw += Math.max(-turn, Math.min(turn, delta(desired - d.yaw)));
  }
  if (!point || (d.tracking && look && distance(d, look) < 16)) return;
  const speed = droneModel(state.generation ?? 1).speed;
  // Cruise quickly across districts, then ease down to a shootable search speed.
  const approach = look ? Math.min(4, 1.25 + Math.max(0, distance(d, look) - 24) / 8) : 4;
  const travel = dt * speed * (d.mode === 'patrol' ? 1 : d.mode === 'returning' ? 2 : approach);
  const gap = distance(d, point);
  if (gap <= travel) {
    d.x = point.x;
    d.z = point.z;
    plan.path.shift();
  } else {
    d.x += (point.x - d.x) * travel / gap;
    d.z += (point.z - d.z) * travel / gap;
  }
}

function patrol(d: SurveillanceDrone, plan: Flight) {
  if (plan.path.length) return;
  d.mode = 'patrol';
  plan.station = (plan.station + 1) % circuit.length;
  plan.path = [station(d.id, plan.station)];
}

/** A flight plan belongs to a stable sector, not an array position. Reinforcements
 * physically fly from their sector. They never spawn on the player. */
export function createSurveillance() {
  const visits = new Map<number, number>();
  const currentVisits = new Set<number>();
  const flights: Flight[] = [];
  let shot: (XzPoint & {time: number}) | undefined;
  let incident: XzPoint | undefined;
  let nextSample = 0;
  let lastLock = -Infinity;

  function respond(state: OnlineSnapshot, d: SurveillanceDrone, plan: Flight) {
    d.mode = 'responding';
    delete plan.dispatchAt;
    plan.path = route(state, d, incident!);
    plan.target = incident;
  }

  return {
    reset(state: OnlineSnapshot) {
      for (const id of currentVisits) visits.set(id, (visits.get(id) ?? 0) + 1);
      currentVisits.clear();
      shot = incident = undefined;
      lastLock = -Infinity;
      nextSample = 0;
      flights.length = 0;
      delete state.searchUntil;
      delete state.lastDroneDownAt;
      delete state.alarmFlashUsed;
      delete state.escapedAt;
      state.stealthBonus = 0;
      standDown(state);
      const rng = createSeededRandom(state.code + ':fleet:' + state.round);
      const { range, halfAngle } = droneModel(state.generation ?? 1);
      state.drones = Array.from({ length: DRONE_COUNT }, (_, id) => {
        const candidates = circuit.map((_, i) => i)
          .filter(i => distance(station(id, i), state.players[0]) > range + 32);
        const from = rng.pick(candidates);
        const start = station(id, from);
        const next = (from + 1) % circuit.length;
        const end = station(id, next);
        flights.push({ station: next, path: [end] });
        return { ...start, id, mode: 'patrol', y: 9, hp: 40, range, halfAngle,
          yaw: bearing(start, end), tracking: false, lock: 0 };
      });
    },
    hear(point: XzPoint, time: number) {
      shot = { x: point.x, z: point.z, time };
    },
    report(state: OnlineSnapshot, point: XzPoint) {
      // Guards can investigate a body even if the entire air wing is down.
      // An actual sighting always takes priority over a casualty report.
      if (!state.searchUntil && !state.hunters?.length) {
        state.alarmFlashUsed = state.projectiles.some(p => p.owner !== 'p1' && p.kind === 'flash');
      }
      if (state.time - lastLock >= LOST_SECONDS) {
        state.huntReport = { x: point.x, z: point.z, time: state.time };
        dispatch(state, point, 2);
      }
      if (!state.drones?.length) return;
      incident = { x: point.x, z: point.z };
      if (state.searchUntil) {
        // Redirect an ongoing search without extending it or dispatching the
        // remaining patrols early. A confirmed sighting still takes priority.
        for (const d of state.drones) {
          if (d.mode === 'responding' && !d.tracking) respond(state, d, flights[d.id]);
        }
        return;
      }
      const available = [...state.drones].sort((a, b) => distance(a, point) - distance(b, point));
      state.searchUntil = state.time + SEARCH_SECONDS + RESPONSE_INTERVAL * (available.length - 1);
      available.forEach((d, i) => {
        const plan = flights[d.id];
        if (i === 0) respond(state, d, plan);
        else plan.dispatchAt = state.time + RESPONSE_INTERVAL * i;
      });
    },
    update(state: OnlineSnapshot, dt: number) {
      const { time, drones = [], players: [player], generation = 1 } = state;
      if (time >= nextSample && hasHideouts(state)) {
        nextSample = time + 0.5;
        for (const h of intactHideouts(state.buildings)) {
          if (distance(h, player) < 3) currentVisits.add(h.id);
        }
      }

      let spotted = false;
      for (const d of drones) {
        const plan = flights[d.id];
        if (plan.dispatchAt !== undefined && time + 1e-7 >= plan.dispatchAt) respond(state, d, plan);
        const seen = droneSees(state, d, player);
        d.lock = seen ? Math.min(LOCK_SECONDS, d.lock + dt) : 0;
        if (d.lock >= LOCK_SECONDS - 1e-7) d.lock = LOCK_SECONDS;
        d.tracking = d.lock === LOCK_SECONDS;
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
        if (d.mode === 'responding') {
          const target = focus ?? incident!;
          if (focus && (!plan.target || distance(plan.target, target) > 10)) {
            plan.path = route(state, d, target);
            plan.target = target;
          }
          if (!plan.path.length && !focus) {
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
          if (!focus && distance(d, incident!) < 46) focus = incident;
        } else patrol(d, plan);
        fly(state, d, plan, dt, focus);
      }

      if (spotted) {
        if (!state.hunters?.length && !state.searchUntil && !state.alarm) {
          state.alarmFlashUsed = state.projectiles.some(p => p.owner !== 'p1' && p.kind === 'flash');
        }
        lastLock = time;
        state.huntReport = { x: player.x, z: player.z, time };
        if (state.hunters?.length !== 3 || !state.hunters.every(id => state.players.some(p => p.id === id && p.lives))) {
          dispatch(state, player, 3);
        }
      } else if (state.huntReport) {
        const hasContact = time - lastLock < LOST_SECONDS - 1e-7;
        if (hasContact || (state.alarm && state.huntReport.time > lastLock)) {
          state.hunters = state.hunters?.filter(id => state.players.some(p => p.id === id && p.lives));
          state.squadHunter = state.hunters?.[0];
        } else standDown(state);
      }
      if (state.searchUntil && (state.searchUntil <= time + 1e-7 || !drones.length)) {
        if (drones.length && time - lastLock >= LOST_SECONDS && player.lives > 0) {
          state.stealthBonus = (state.stealthBonus ?? 0) + 500;
          state.escapedAt = time;
          player.smoke++;
        }
        delete state.searchUntil;
        incident = undefined;
        for (const d of drones) {
          const plan = flights[d.id];
          delete plan.dispatchAt;
          delete plan.target;
          plan.station = nearestStation(d);
          plan.path = route(state, d, station(d.id, plan.station));
          d.mode = 'returning';
        }
      }
    },
  };
}
