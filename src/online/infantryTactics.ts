import { DELHI_HIDEOUTS, hideoutPoint, intactHideouts, type DelhiHideout } from '../game/delhiHideouts';
import type { XzPoint } from '../game/physics';
import { delhiRoute, delhiVisible, infantryLaneClear, type DangerZone } from './delhiNavigation';
import { INFANTRY } from './infantry';
import { grenadeCanReach } from './infantryGrenade';
import { canSpot } from './stealth';
import { canSquadFlash } from './squadFlash';
import {
  DELHI_SWEEP_SECONDS, type OnlineInput, type OnlinePlayer, type OnlineSnapshot, type PlayerId,
} from './protocol';

const distance = (a: XzPoint, b: XzPoint) => Math.hypot(a.x - b.x, a.z - b.z);
type Contact = XzPoint & { time: number };

export const AMBUSH_THRESHOLD = 0.6;

/** A guard owns a single nearby court, not the one closest to the player. */
export function ambushPost(home: XzPoint, skill: number, assigned?: DelhiHideout, firstPeek = 0) {
  if (skill < AMBUSH_THRESHOLD) return;
  const post = assigned ?? DELHI_HIDEOUTS.filter(h => distance(home, h.pocket) <= 32)
    .sort((a, b) => distance(home, a) - distance(home, b))[0];
  if (!post) return;
  const angles = [post.peek, hideoutPoint(post, 1.4, 2), post.entry];
  if (post.exit) angles.push(hideoutPoint(post, 2.9, -1.5), post.exit);
  let nextPath = 0, nextPeek = firstPeek, exposedUntil = 0;
  let path: XzPoint[] = [], goal: XzPoint | undefined;
  let stationed = false;
  const holdPost = (self: OnlinePlayer, state: OnlineSnapshot, input: OnlineInput,
    contact: Contact | undefined, visible: boolean, pace: number) => {
    const { time, buildings, smokes } = state;
    if (state.operation && !intactHideouts(buildings).includes(post)) return false;
    if (distance(self, post.pocket) < 0.5) stationed = true;
    if (!stationed && visible) return false; // Fight back if intercepted en route.
    const nearby = contact && time - contact.time <= DELHI_SWEEP_SECONDS + 0.01
      && distance(post, contact) <= 66;
    if (stationed && (nearby || state.operation) && time >= nextPeek && !self.infantry?.reload) {
      // A guard checks the doorway even without a reported contact.
      const angle = nearby ? angles.find(p => delhiVisible(p, contact, buildings, smokes, true)) : post.peek;
      if (angle) {
        goal = angle;
        exposedUntil = time + distance(self, angle) / (INFANTRY.walk * pace) + 1.65;
        nextPeek = exposedUntil + distance(post.pocket, angle) / (INFANTRY.walk * pace) + 0.55 + skill;
        nextPath = 0;
      } else nextPeek = time + 0.45;
    }
    if (!goal || (goal !== post.pocket && (time >= exposedUntil || (!nearby && !state.operation) || self.infantry?.reload))) {
      goal = post.pocket;
      nextPath = 0;
    }
    if (time >= nextPath) {
      path = delhiRoute(self, goal, buildings, true).slice(1);
      nextPath = time + 0.55;
    }
    while (path.length && distance(self, path[0]) < 0.22) path.shift();
    const step = path[0];
    input.moveX = input.moveZ = 0;
    input.sprint = false;
    input.crouch = !step;
    if (step) {
      const amount = pace / distance(self, step);
      input.moveX = (step.x - self.x) * amount;
      input.moveZ = (step.z - self.z) * amount;
    }
    return true;
  };
  return Object.assign(holdPost, { opening: post.entry });
}

function throwPoint(self: OnlinePlayer, fix: XzPoint, state: OnlineSnapshot) {
  if (grenadeCanReach(self, fix, state.buildings)) return fix;
  // A contact tight against masonry can be out of arc. Land a little
  // further inside the same court, never on the other side of its wall.
  const court = intactHideouts(state.buildings).find(h => distance(h, fix) < 4.9);
  if (!court || !delhiVisible(court, fix, state.buildings, [], true)) return;
  for (const t of [0.4, 0.7, 1]) {
    const aim = { x: fix.x + (court.x - fix.x) * t, z: fix.z + (court.z - fix.z) * t };
    if (distance(aim, fix) <= 2.4 && grenadeCanReach(self, aim, state.buildings)) return aim;
  }
}

/** A casualty warns this observer once. It never reveals the shooter's location. */
export function casualtyWatch(skill: number, previousLosses: readonly DangerZone[] = []) {
  const noticed = new Set<PlayerId>();
  const checked = new Set<DangerZone>();
  let danger: XzPoint | undefined, observedFrom: XzPoint | undefined;
  let until = 0, ready = 0, hold = 0;
  return (self: OnlinePlayer, state: OnlineSnapshot, input: OnlineInput,
    fix: Contact | undefined, visible: boolean, dt: number) => {
    const { time } = state;
    if (time < hold) {
      input.crouch = true;
      return true;
    }
    if (!self.smoked) for (const ally of state.players) {
      if (ally.lives || ally.id === 'p1' || noticed.has(ally.id)) continue;
      if (state.operation) {
        if (!canSpot(self, ally, state)) continue;
      } else {
        const gap = distance(self, ally);
        const ahead = (self.x - ally.x) * Math.sin(self.yaw) + (self.z - ally.z) * Math.cos(self.yaw);
        if (gap > 32 + 10 * skill || (gap > 5 && ahead < gap * 0.2)
          || !delhiVisible(self, ally, state.buildings, state.smokes, true)) continue;
      }
      noticed.add(ally.id);
      danger = { x: ally.x, z: ally.z };
      observedFrom = { x: self.x, z: self.z };
      until = time + 8;
      ready = time + 0.58 - 0.28 * skill;
    }
    if (!canSquadFlash(state)) return false;
    const recent = fix && time - fix.time <= DELHI_SWEEP_SECONDS + 0.001;
    // A hard-to-avoid last doorway needs more than a path detour. Check
    // a suspected ambush once, using a recent cue rather than the player.
    if (recent && !visible && self.flash && time >= until
      && distance(self, fix) >= 10 && distance(self, fix) <= 26) {
      const zone = previousLosses.find(z => !checked.has(z) && z.weight >= 2 && distance(z, fix) < 18);
      if (zone && throwPoint(self, fix, state)) {
        checked.add(zone);
        danger = zone;
        observedFrom = { x: self.x, z: self.z };
        until = time + 2;
        ready = time + 0.45;
      }
    }
    if (!danger || !observedFrom || time >= until || !self.flash) return false;
    if (!recent || distance(danger, fix) > 42) {
      if (visible) return false;
      input.crouch = true;
      return time < ready + 1.5;
    }
    const range = distance(self, fix);
    if (range > 29 || (visible && range < 8)) return false;
    const aim = throwPoint(self, fix, state);
    if (!aim || range < 8) {
      if (visible) return false;
      // Back off the jamb for a clear arc. If boxed in, check a side lane
      // rather than running straight through the casualty's position.
      const dx = (self.x - fix.x) / Math.max(1, range);
      const dz = (self.z - fix.z) / Math.max(1, range);
      for (const [x, z] of [[dx, dz], [-dz, dx], [dz, -dx]]) {
        const step = { x: self.x + x, z: self.z + z };
        if (distance(step, observedFrom) < 9 && infantryLaneClear(self, step, state.buildings)) {
          input.moveX = x * 0.68;
          input.moveZ = z * 0.68;
          break;
        }
      }
      return true;
    }
    const yaw = Math.atan2(self.x - aim.x, self.z - aim.z);
    const angle = Math.atan2(Math.sin(yaw - self.yaw), Math.cos(yaw - self.yaw));
    input.yaw = self.yaw + Math.max(-4 * dt, Math.min(4 * dt, angle));
    if (time >= ready && Math.abs(angle) <= 4 * dt && !state.players[0].blind
      && !state.projectiles.some(p => p.owner !== 'p1' && p.kind === 'flash')) {
      input.aimDistance = distance(self, aim);
      input.flash = true;
      danger = undefined;
      hold = time + 1.45;
    }
    return true;
  };
}
