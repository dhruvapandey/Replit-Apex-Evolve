import { DELHI_LIMIT, DELHI_WATER, delhiWalls } from '../game/delhi';
import { hasHideouts } from '../game/delhiHideouts';
import { tankPositionBlocked, type XzPoint } from '../game/physics';
import { delhiRoute } from './delhiNavigation';
import { INFANTRY } from './infantry';
import type { OnlineInput, OnlinePlayer, OnlineSmoke, OnlineSnapshot } from './protocol';

const distance = (a: XzPoint, b: XzPoint) => Math.hypot(a.x - b.x, a.z - b.z);

// Pick a reachable edge once, not a new direction every tick. A cloud
// inside a courtyard may require leaving through its narrow doorway.
function escapeRoute(self: OnlinePlayer, cloud: OnlineSmoke, state: OnlineSnapshot, facing: number) {
  // Near the edge, retreat the last few metres. Deep inside, pick up the
  // heading from before the hit, without consulting the opponent's location.
  const start = distance(self, cloud) > 0.6 * cloud.radius
    ? Math.atan2(self.x - cloud.x, self.z - cloud.z) : facing + Math.PI;
  for (const offset of [0, 1, -1, 2, -2, 3, -3, 4]) {
    const angle = start + offset * Math.PI / 4;
    const goal = {
      x: cloud.x + Math.sin(angle) * (cloud.radius + 1.5),
      z: cloud.z + Math.cos(angle) * (cloud.radius + 1.5),
    };
    const route = delhiRoute(self, goal, state.buildings, hasHideouts(state));
    const end = route.at(-1);
    if (end && distance(end, cloud) > cloud.radius
      && route.every(p => distance(p, cloud) <= cloud.radius + 4)) return route.slice(1);
  }
  return [];
}

/** Local infantry only. Steer via ordinary inputs, never using enemy positions
 * or bypassing the game's movement, collision and status timers. */
export function disorientedRun(seed: number, start: number, facing: number) {
  const side = seed % 2 ? -1 : 1;
  let route: XzPoint[] = [];
  let replan = 0;
  return (self: OnlinePlayer, state: OnlineSnapshot, input: OnlineInput, dt: number) => {
    const elapsed = state.time - start;
    const sway = Math.sin(seed + elapsed * 7);
    input.sprint = true;
    input.pitch = -0.28 + sway * 0.1;
    const speed = 0.61 + 0.13 * Math.sin(seed + elapsed * 10);

    // A flash sends the soldier in tight, uneven circles. In smoke, make
    // one panicked turn, then scramble for clear air instead of looping forever.
    if (!self.blind && elapsed > 1.65) {
      if (state.time >= replan) {
        const cloud = state.smokes.find(c => c.life > 0 && distance(self, c) <= c.radius);
        if (cloud) route = escapeRoute(self, cloud, state, facing);
        replan = state.time + 1.4;
      }
      while (route.length && distance(self, route[0]) < 0.22) route.shift();
      const step = route[0];
      if (step) {
        const yaw = Math.atan2(self.x - step.x, self.z - step.z);
        const turn = Math.atan2(Math.sin(yaw - self.yaw), Math.cos(yaw - self.yaw));
        input.yaw += Math.max(-6 * dt, Math.min(6 * dt, turn));
        input.moveX = -Math.sin(yaw) * speed;
        input.moveZ = -Math.cos(yaw) * speed;
        return;
      }
    }

    const walls = delhiWalls(state.buildings, hasHideouts(state));
    const turn = side * (3.1 + 0.75 * sway) * dt;
    input.yaw += turn;
    // Take a sharper turn against a wall or the water's edge. The probe
    // is shorter than the thinnest expanded wall and longer than a stride.
    for (let i = 0; i < 8; i++) {
      const yaw = input.yaw + side * i * Math.PI / 4;
      const x = -Math.sin(yaw), z = -Math.cos(yaw);
      const step = { x: self.x + 0.65 * x, z: self.z + 0.65 * z };
      if (Math.max(Math.abs(step.x), Math.abs(step.z)) > DELHI_LIMIT - INFANTRY.radius
        || tankPositionBlocked(step, DELHI_WATER, INFANTRY.radius)
        || tankPositionBlocked(step, walls, INFANTRY.radius)) continue;
      if (i) input.yaw += side * 3.8 * dt;
      input.moveX = x * speed;
      input.moveZ = z * speed;
      break;
    }
  };
}
