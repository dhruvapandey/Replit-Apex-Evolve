import { delhiWalls } from '../game/delhi';
import { hasHideouts } from '../game/delhiHideouts';
import { createSeededRandom } from '../simulation/random';
import { segmentObstacleIntersection, type XzPoint } from '../game/physics';
import { delhiVisible, type DangerZone } from './delhiNavigation';
import { eyeHeight } from './infantry';
import type { OnlinePlayer, OnlineSnapshot, PlayerId } from './protocol';
import { carHit, carsBlockSight } from './trafficPhysics';
import { createSurveillance, shelterAt } from './surveillance';

export const ALARM_SECONDS = 10;

/** A marksman sees farther but has a narrower field of view than a sentry. */
export function sightCone(self: OnlinePlayer, state: OnlineSnapshot) {
  const scoped = self.name.startsWith('Sentinel') || self.name.startsWith('Ranger');
  const blind = self.lives <= 0 || self.blind > 0 || self.smoked > 0;
  const range = state.infantry ? (scoped ? 130 : 72) : (scoped ? 190 : 125);
  const halfAngle = (scoped ? 32 : self.name.startsWith('Spectre') ? 54 : 44) * Math.PI / 180;
  if (state.operation && state.duelRole && !state.squad && self.id === 'p2') {
    // A destroyed escort prompts a brief wider scan, not a player fix.
    const alert = state.escortDownAt !== undefined && state.time - state.escortDownAt < 6;
    return { range: blind ? 0 : Math.min(state.infantry ? 165 : 210, range * 1.25),
      halfAngle: halfAngle * (alert ? 1.55 : 1.25) };
  }
  return { range: blind ? 0 : range, halfAngle };
}

/** A radio report can direct a search, but never grants sight through cover. */
export function canSpot(self: OnlinePlayer, other: OnlinePlayer, state: OnlineSnapshot) {
  if (state.carrying === other.id) return false;
  const { range, halfAngle } = sightCone(self, state);
  const dx = self.x - other.x, dz = self.z - other.z;
  const gap = Math.hypot(dx, dz);
  if (!range || gap > range || dx * Math.sin(self.yaw) + dz * Math.cos(self.yaw) < gap * Math.cos(halfAngle)) return false;
  return delhiVisible(self, other, state.buildings, state.smokes, hasHideouts(state))
    && !carsBlockSight(state.cars, self, other);
}

/** Map rays sample the same opening as canSpot, clipped to street-level cover.
 * Include nearby jambs so a narrow opening is still visible on the map. */
export function sightFan(self: OnlinePlayer, state: OnlineSnapshot, steps = 20): XzPoint[] {
  const { range, halfAngle } = sightCone(self, state);
  if (!range) return [];
  const walls = delhiWalls(state.buildings, hasHideouts(state)).filter(w =>
    w.maxX >= self.x - range && w.minX <= self.x + range && w.maxZ >= self.z - range && w.minZ <= self.z + range);
  const angles = Array.from({ length: steps + 1 }, (_, i) => halfAngle * (2 * i / steps - 1));
  for (const wall of walls) {
    for (const x of [wall.minX, wall.maxX]) for (const z of [wall.minZ, wall.maxZ]) {
      if ((x - self.x) ** 2 + (z - self.z) ** 2 > 26 ** 2) continue;
      const offset = Math.atan2(self.x - x, self.z - z) - self.yaw;
      const bearing = Math.atan2(Math.sin(offset), Math.cos(offset));
      if (Math.abs(bearing) < halfAngle - 0.001) angles.push(bearing - 0.001, bearing + 0.001);
    }
  }
  const eye = { x: self.x, y: self.y + (self.infantry ? eyeHeight(self) : 1.12), z: self.z };
  const points: XzPoint[] = [{ x: self.x, z: self.z }];
  for (const angle of angles.sort((a, b) => a - b)) {
    const dx = -Math.sin(self.yaw + angle), dz = -Math.cos(self.yaw + angle);
    const end = { x: self.x + dx * range, z: self.z + dz * range, y: state.infantry ? 1.65 : 1.12 };
    let reach = range;
    for (const w of walls) {
      if (w.maxX < Math.min(self.x, end.x) || w.minX > Math.max(self.x, end.x)
        || w.maxZ < Math.min(self.z, end.z) || w.minZ > Math.max(self.z, end.z)) continue;
      const t = segmentObstacleIntersection(self, end, w)?.near;
      if (t !== undefined) reach = Math.min(reach, range * t);
    }
    for (const cloud of state.smokes) {
      if (cloud.life <= 0) continue;
      const x = cloud.x - self.x, z = cloud.z - self.z;
      const along = x * dx + z * dz;
      const disc = cloud.radius ** 2 - (x * dz - z * dx) ** 2;
      if (disc < 0 || along + Math.sqrt(disc) < 0) continue;
      reach = Math.min(reach, Math.max(0, along - Math.sqrt(disc)));
    }
    const tip = { x: self.x + dx * reach, z: self.z + dz * reach, y: end.y };
    const hit = carHit(state.cars, eye, tip);
    if (hit) reach *= hit.t;
    points.push({ x: self.x + dx * reach, z: self.z + dz * reach });
  }
  return points;
}

type Contact = XzPoint & { time: number };

// A roof blocks the GPS fix for the entire room, including its skylights.
// Freeze the last street contact; at insertion only a coarse radio fix exists.
function duelSignal() {
  let street: XzPoint | undefined;
  return (state: OnlineSnapshot) => {
    const rival = state.players[1];
    if (!state.duelRole || state.squad || !state.infantry || !rival?.lives) {
      delete state.duelSearch;
      return;
    }
    if (!shelterAt(state, rival)) {
      street = { x: rival.x, z: rival.z };
      delete state.duelSearch;
    } else if (!state.duelSearch) {
      const rng = createSeededRandom(state.code + ':signal:' + state.round);
      const angle = rng.range(0, 2 * Math.PI);
      const radius = rng.range(6, 12);
      const fix = street ?? { x: rival.x + Math.cos(angle) * radius, z: rival.z + Math.sin(angle) * radius };
      state.duelSearch = { ...fix, radius: 20 };
    }
  };
}

/** Per local run only. Separated from the network simulation and its room
 * snapshots: there is no cross-user tracking or hidden live player feed. */
export function createStealthDirector() {
  const surveillance = createSurveillance();
  let signal: ReturnType<typeof duelSignal> | undefined;
  const dead = new Set<PlayerId>();
  const reported = new Set<PlayerId>();
  const heard = new Map<PlayerId, Contact>();
  const trails = new Map<PlayerId, Contact[]>();
  const losses: DangerZone[] = [];
  let danger: DangerZone[] = [];
  let lastEvent = 0;
  let inContact = false;
  return {
    get danger(): readonly DangerZone[] { return danger; },
    searchOrder: surveillance.searchOrder,
    heard(id: PlayerId, time: number) {
      const point = heard.get(id);
      return point && time - point.time <= 4 ? point : undefined;
    },
    deploy(state: OnlineSnapshot) {
      if (!state.operation) return;
      // Debrief only between rounds: a concealed kill cannot tip off the
      // survivors. Repeated losses reinforce a lane; old reports fade out.
      danger = danger.map(z => ({ ...z, weight: z.weight * 0.6 })).filter(z => z.weight > 0.5);
      for (const loss of losses) {
        const zone = danger.find(z => Math.hypot(z.x - loss.x, z.z - loss.z) < 7);
        if (zone) zone.weight = Math.min(10, zone.weight + loss.weight);
        else danger.push(loss);
      }
      danger = danger.sort((a, b) => b.weight - a.weight).slice(0, 20);
      dead.clear();
      reported.clear();
      heard.clear();
      trails.clear();
      losses.length = 0;
      lastEvent = 0;
      inContact = false;
      state.alarm = 0;
      delete state.guardSight;
      delete state.duelSearch;
      signal = state.duelRole && !state.squad && state.infantry ? duelSignal() : undefined;
      signal?.(state);
      // Every local Delhi operation has an air patrol, even with just one rival.
      surveillance.reset(state);
    },
    update(state: OnlineSnapshot, dt: number) {
      if (!state.operation || (state.phase !== 'playing' && state.phase !== 'finished')) return;
      const { players, time } = state;
      signal?.(state);
      // A lost escort raises suspicion, not a perfect GPS fix from its killer.
      const escortLost = state.escortDownAt !== undefined && time - state.escortDownAt < dt + 1e-7;
      if (escortLost) heard.delete('p2');
      for (const event of state.events) {
        if (event.id <= lastEvent) continue;
        lastEvent = event.id;
        if (event.owner !== 'p1' || event.kind !== 'shot') continue;
        const radius = event.weapon === 'rifle' ? (event.suppressed ? 11 : 78)
          : event.weapon === 'pistol' ? 50
          : event.weapon === 'bazooka' || event.weapon === 'cannon' || event.weapon === 'mortar' ? 128 : 0;
        if (!radius || escortLost) continue;
        if (radius >= 50) surveillance.hear(event, time);
        for (const p of players) {
          if (p.id !== 'p1' && p.lives && Math.hypot(p.x - event.x, p.z - event.z) <= radius) {
            heard.set(p.id, { x: event.x, z: event.z, time });
          }
        }
      }
      const wasAlerted = !!state.alarm;
      const remaining = Math.max(0, (state.alarm ?? 0) - dt);
      // Snap away fractional tick drift so both the HUD and the pursuit stop on time.
      const seconds = Math.round(remaining);
      state.alarm = Math.abs(remaining - seconds) < 1e-8 ? seconds : remaining;
      if (state.phase === 'playing') {
        const player = players[0];
        const guardSight = players.some(p => p.id !== 'p1' && p.lives > 0 && canSpot(p, player, state));
        state.guardSight = guardSight;
        const spotted = surveillance.update(state, dt, guardSight);
        // Sound once per contact, not every frame. The siren cuts out at
        // ten seconds even during sustained fire. Reacquisition can rearm it.
        if (spotted && !inContact && !state.alarm) {
          state.alarm = ALARM_SECONDS;
          surveillance.report(state, player);
        }
        inContact = spotted;
      }
      for (const p of players) {
        if (p.id === 'p1') continue;
        const trail = trails.get(p.id) ?? [];
        if (p.lives) {
          if (!trail.length || time - trail.at(-1)!.time >= 0.5) {
            trail.push({ x: p.x, z: p.z, time });
            if (trail.length > 4) trail.shift();
            trails.set(p.id, trail);
          }
          continue;
        }
        if (!dead.has(p.id)) {
          dead.add(p.id);
          losses.push({ x: p.x, z: p.z, radius: 12, weight: 5 });
          // Remember the approach too: a narrow doorway itself may be unavoidable.
          const approach = trail[0];
          if (approach && Math.hypot(approach.x - p.x, approach.z - p.z) >= 7) {
            losses.push({ x: approach.x, z: approach.z, radius: 9, weight: 3 });
          }
        }
        if (state.phase === 'playing' && !reported.has(p.id) && p.id !== state.carrying
          && players.some(ally => ally.id !== 'p1' && ally.lives && canSpot(ally, p, state))) {
          reported.add(p.id);
          // Reports during a lockdown count as seen, but never prolong or queue another alarm.
          if (!wasAlerted && !state.alarm) {
            state.alarm = ALARM_SECONDS;
            surveillance.report(state, p, { danger });
          }
        }
      }
    },
  };
}

export type StealthDirector = ReturnType<typeof createStealthDirector>;
