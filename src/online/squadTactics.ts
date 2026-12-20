import { DELHI_LIMIT, DELHI_WATER, delhiWalls } from '../game/delhi';
import { hasHideouts } from '../game/delhiHideouts';
import type { EnemyRole } from '../game/enemyAi';
import { tankPositionBlocked, type XzPoint } from '../game/physics';
import { createSeededRandom } from '../simulation/random';
import { delhiRoute, delhiVisible, infantryLaneClear } from './delhiNavigation';
import type { OnlineInput, OnlinePlayer, OnlineSnapshot } from './protocol';

const distance = (a: XzPoint, b: XzPoint) => Math.hypot(a.x - b.x, a.z - b.z);

function street(point: XzPoint, state: OnlineSnapshot) {
  return Math.max(Math.abs(point.x), Math.abs(point.z)) < DELHI_LIMIT - 2
    && !tankPositionBlocked(point, DELHI_WATER)
    && !tankPositionBlocked(point, delhiWalls(state.buildings));
}

/** Each guard picks its own patrol legs and pauses. No player positions or
 * radar fixes are used, including while the drone is searching. */
export function sectorPatrol(home: XzPoint, role: EnemyRole, seed: string) {
  const rng = createSeededRandom(seed);
  const reach = role === 'marksman' ? 6 : role === 'artillery' ? 10 : role === 'sprinter' ? 24 : 18;
  let next = reach <= 10 ? rng.range(4, 7) : 0;
  let path: XzPoint[] = [];
  return (self: XzPoint, state: OnlineSnapshot, elapsed: number) => {
    if (elapsed >= next) {
      const first = rng.int(0, 3);
      const stride = rng.range(reach * 0.64, reach);
      const onFoot = hasHideouts(state);
      path = [];
      for (let i = 0; i < 4; i++) {
        const angle = (first + i) * Math.PI / 2 + rng.range(-0.19, 0.19);
        const goal = { x: home.x + stride * Math.sin(angle), z: home.z + stride * Math.cos(angle) };
        if (!street(goal, state) || distance(self, goal) < stride * 0.55) continue;
        const route = delhiRoute(self, goal, state.buildings, onFoot).slice(1);
        // Avoid a long detour around an entire block while on local patrol.
        if (!route.length || route.some(p => distance(home, p) > reach + 2)) continue;
        path = route;
        break;
      }
      // While waiting, turn to inspect side streets. Also replan after a
      // traffic jam or engagement interrupts the route.
      next = elapsed + rng.range(6, 10);
    }
    while (path.length && distance(path[0], self) < 0.3) {
      path.shift();
      if (!path.length) next = elapsed + rng.range(1.5, 4);
    }
    return path[0];
  };
}

/** A post spans one stretch of street, not a succession of routes toward the enemy. */
export function patrolPost(home: XzPoint, state: OnlineSnapshot, role: EnemyRole, elapsed: number) {
  // Take up a firing position first; the mobile specialists patrol immediately.
  const delay = role === 'marksman' || role === 'artillery' ? 6 : 0;
  if (elapsed < delay) return home;
  const step = Math.floor((elapsed - delay) / 5);
  const reach = (role === 'navigator' ? 10 : 7) * (step % 2 ? -1 : 1);
  const across = { x: home.x + reach, z: home.z };
  const along = { x: home.x, z: home.z + reach };
  if (hasHideouts(state)) {
    // A legal post can still be on the far side of a hideout wall.
    return [across, along].find(post => infantryLaneClear(home, post, state.buildings)) ?? home;
  }
  return street(across, state) ? across : along;
}

// A projectile can only trigger a sidestep once it enters the Dodger's sight.
// Test time to closest approach and lateral miss; ignore outgoing rounds,
// rounds headed past this post, and arcing ordnance.
function evade(input: OnlineInput, self: OnlinePlayer, state: OnlineSnapshot, horizon: number) {
  if (self.smoked > 0) return;
  for (const shot of state.projectiles) {
    if (shot.kind !== 'cannon' || shot.owner !== 'p1') continue;
    const speed = Math.hypot(shot.vx, shot.vz);
    if (!speed) continue;
    const dx = self.x - shot.x, dz = self.z - shot.z;
    const eta = (dx * shot.vx + dz * shot.vz) / (speed * speed);
    const miss = (dz * shot.vx - dx * shot.vz) / speed;
    if (eta <= 0 || eta > horizon || Math.abs(miss) > 2.2
      || !delhiVisible(self, shot, state.buildings, state.smokes)) continue;
    let side = Math.sign(miss) || 1;
    const x = -shot.vz / speed, z = shot.vx / speed;
    if (!street({ x: self.x + side * 3 * x, z: self.z + side * 3 * z }, state)) side *= -1;
    input.moveX = side * x;
    input.moveZ = side * z;
    input.sprint = true;
    return;
  }
}

/** Keep the hunter's route clear and bound every guard, including during combat. */
export function steerSquad(
  input: OnlineInput, self: OnlinePlayer, state: OnlineSnapshot, guardPost: XzPoint | undefined,
  dodgeHorizon: number,
) {
  if (guardPost) {
    for (const ally of state.players) {
      if (ally.id === 'p1' || ally.id === self.id || !ally.lives) continue;
      const gap = distance(self, ally);
      if (gap >= 8) continue;
      const away = (8 - gap) / (5 * Math.max(1, gap));
      input.moveX += away * (self.x - ally.x);
      input.moveZ += away * (self.z - ally.z);
    }
  }
  if (dodgeHorizon) evade(input, self, state, dodgeHorizon);
  // Leave enough margin for one tick of sprint, even on an evasive step.
  if (guardPost && distance(self, guardPost) > (state.operation ? 26 : 11)) {
    input.moveX = (guardPost.x - self.x) / 16;
    input.moveZ = (guardPost.z - self.z) / 16;
    input.sprint = false;
  }
  const magnitude = Math.max(1, Math.hypot(input.moveX, input.moveZ));
  input.moveX /= magnitude;
  input.moveZ /= magnitude;
}
