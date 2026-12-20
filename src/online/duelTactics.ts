import { DELHI_LIMIT, DELHI_WATER, delhiWalls } from '../game/delhi';
import type { SpecialistProfile } from '../game/enemyAi';
import { segmentObstacleIntersection, type XzPoint } from '../game/physics';
import { lineBlockedBySmoke } from '../game/tacticalGrenades';
import { delhiVisible, infantryLaneClear } from './delhiNavigation';
import { grenadeCanReach } from './infantryGrenade';
import { DELHI_SWEEP_SECONDS, type OnlineInput, type OnlinePlayer, type OnlineSnapshot } from './protocol';
import { TANK_RADIUS } from './simulation';
import { canSquadFlash } from './squadFlash';

type Role = NonNullable<OnlineSnapshot['duelRole']>;
type Contact = XzPoint & { time: number };
const distance = (a: XzPoint, b: XzPoint) => Math.hypot(a.x - b.x, a.z - b.z);

// A hidden radar dot isn't a safe destination. Sidestep toward a firing
// angle on our side of a smoke screen, or hold if both lanes are blocked.
export function screenStep(seed: number) {
  let check = 0;
  let goal: XzPoint | undefined;
  return (self: OnlinePlayer, state: OnlineSnapshot, input: OnlineInput, contact: XzPoint, pace: number) => {
    const zones = state.smokes.map(center => ({ center, radius: center.radius + 0.6 }));
    const next = { x: self.x + input.moveX * 1.2, z: self.z + input.moveZ * 1.2 };
    if (!lineBlockedBySmoke(self, next, zones) && !lineBlockedBySmoke(self, contact, zones)) return false;
    if (state.time >= check) {
      check = state.time + 0.75;
      goal = undefined;
      const away = Math.atan2(self.x - contact.x, self.z - contact.z);
      const side = seed % 2 ? -1 : 1;
      const hull = self.infantry ? [] : [...delhiWalls(state.buildings), ...DELHI_WATER].map(w => ({
        minX: w.minX - TANK_RADIUS, maxX: w.maxX + TANK_RADIUS,
        minZ: w.minZ - TANK_RADIUS, maxZ: w.maxZ + TANK_RADIUS,
      }));
      for (const direction of [side, -side]) {
        const angle = away + Math.PI / 2 * direction;
        for (const reach of [4, 8, 14, 22, 32]) {
          const point = { x: self.x + reach * Math.sin(angle), z: self.z + reach * Math.cos(angle) };
          if (Math.max(Math.abs(point.x), Math.abs(point.z)) > DELHI_LIMIT - TANK_RADIUS
            || lineBlockedBySmoke(self, point, zones)) break;
          if (self.infantry ? !infantryLaneClear(self, point, state.buildings)
            : hull.some(wall => segmentObstacleIntersection(self, point, wall))) break;
          if (delhiVisible(point, contact, state.buildings, state.smokes, !!self.infantry)) {
            goal = point;
            break;
          }
        }
        if (goal) break;
      }
    }
    const speed = goal ? pace / Math.max(1, distance(self, goal)) : 0;
    input.moveX = goal ? (goal.x - self.x) * speed : 0;
    input.moveZ = goal ? (goal.z - self.z) * speed : 0;
    input.crouch = !!self.infantry && !goal;
    return true;
  };
}

/** A duelist has no squad for support. Flash a known hideout, or use
 * smoke on a long exposed lane to break contact while repositioning. */
export function duelUtility(role: Role, seed: number) {
  let ready = 0, smokeAfter = role === 'artillery' ? 1 : 2;
  return (self: OnlinePlayer, state: OnlineSnapshot, input: OnlineInput, contact: Contact,
    visible: boolean, shots: number, turnRate: number) => {
    if (state.time < ready || state.time - contact.time > DELHI_SWEEP_SECONDS) return false;
    const range = distance(self, contact);
    const arc = !!self.infantry && range < 30 && range >= 6 && grenadeCanReach(self, contact, state.buildings);
    const flash = self.flash && canSquadFlash(state) && (arc || (visible && range >= 10 && range < 36))
      && (!visible || shots || role === 'artillery' || role === 'navigator');
    const pressured = state.operation && state.duelRole && !state.squad && self.lives < (self.infantry ? 100 : 5);
    const smoke = self.smoke && visible && range >= (pressured ? 24 : 34) && range < 105
      && (self.infantry?.reload || (pressured && self.smoke === 2)
        || (shots >= smokeAfter && (self.smoke === 2 || self.lives <= (self.infantry ? 45 : 2))));
    if (!flash && !smoke) return false;
    // Place a screen slightly to one side to leave room for a short peek.
    const offset = !flash && smoke && !pressured ? (seed % 2 ? 0.29 : -0.29) : 0;
    const bearing = Math.atan2(self.x - contact.x, self.z - contact.z) + offset;
    const delta = Math.atan2(Math.sin(bearing - self.yaw), Math.cos(bearing - self.yaw));
    input.yaw = self.yaw + Math.min(turnRate, Math.max(-turnRate, delta));
    if (Math.abs(delta) > turnRate) return true;
    if (flash) {
      input.flash = true;
      if (arc) input.aimDistance = range;
    } else {
      input.smoke = true;
      smokeAfter = shots + 3;
    }
    ready = state.time + (role === 'artillery' ? 8 : 12) + seed % 3;
    return true;
  };
}

// From a firing position, find a short step behind real masonry with an
// unobstructed way back. Don't confuse a temporary smoke screen with cover.
function retreat(self: XzPoint, contact: XzPoint, state: OnlineSnapshot, side: number) {
  const away = Math.atan2(self.x - contact.x, self.z - contact.z);
  for (const reach of [2, 4, 7, 10]) {
    for (const offset of [1.57, -1.57, 0.85, -0.85, 2, -2]) {
      const x = self.x + reach * Math.sin(away + side * offset);
      const z = self.z + reach * Math.cos(away + side * offset);
      if (Math.max(Math.abs(x), Math.abs(z)) >= DELHI_LIMIT - 0.5) continue;
      const point = { x, z };
      if (infantryLaneClear(self, point, state.buildings)
        && !delhiVisible(point, contact, state.buildings, [], true)) return point;
    }
  }
}

/** Duck behind a corner between bursts, then peek out to the known firing
 * lane. If the player flanks or a route becomes blocked, resume the hunt. */
export function duelCover(role: Role, stats: SpecialistProfile, seed: number) {
  let plan: { hide: XzPoint; peek: XzPoint; until: number; resume?: number } | undefined;
  let next = 0, lastBurst = 0;
  return (self: OnlinePlayer, state: OnlineSnapshot, input: OnlineInput, contact: Contact,
    visible: boolean, pace: number, shots: number) => {
    const { time } = state;
    if (!plan && visible && time >= next && (shots > lastBurst || self.infantry?.reload)) {
      lastBurst = shots;
      const point = retreat(self, contact, state, (seed + shots) % 2 ? 1 : -1);
      if (point) plan = { hide: point, peek: { x: self.x, z: self.z }, until: time + 6 };
      next = time + 6 - stats.coverDiscipline * 2 + (role === 'sprinter' ? 2 : 0);
    }
    if (!plan) return false;
    if (!plan.resume && distance(self, plan.hide) < 0.25) {
      plan.resume = time + 0.35 + stats.coverDiscipline + (role === 'marksman' ? 0.65 : 0);
    }
    const peeking = plan.resume && time >= plan.resume;
    const goal = peeking ? plan.peek : plan.hide;
    const gap = distance(self, goal);
    if (time >= plan.until || (plan.resume && visible) || (peeking && gap < 0.25)
      || !infantryLaneClear(self, goal, state.buildings)) {
      plan = undefined;
      return false;
    }
    input.crouch = gap < 0.25;
    input.sprint = !input.crouch;
    const speed = input.crouch ? 0 : pace / gap;
    input.moveX = (goal.x - self.x) * speed;
    input.moveZ = (goal.z - self.z) * speed;
    return true;
  };
}
