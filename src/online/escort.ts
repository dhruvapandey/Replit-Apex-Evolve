import { DELHI_LIMIT, DELHI_WATER, delhiWalls } from '../game/delhi';
import { hasHideouts, hideoutBounds, hideoutPoint, intactHideouts } from '../game/delhiHideouts';
import { projectileHitsObstacle, tankPositionBlocked, type XzPoint } from '../game/physics';
import type { OnlineSnapshot } from './protocol';

const bearing = (a: XzPoint, b: XzPoint) => Math.atan2(a.x - b.x, a.z - b.z);

/** The escort navigates by its own teammate, never by a hidden player. */
export function escortStation(state: OnlineSnapshot) {
  const rival = state.players[1];
  const courts = hasHideouts(state) ? intactHideouts(state.buildings) : [];
  const post = courts.find(h => projectileHitsObstacle(rival, [hideoutBounds(h)]));
  if (post) {
    // Stay off the roof. From the outer corner both approaches to a
    // two-door gully are visible, without ever seeing through its walls.
    const at = hideoutPoint(post, 5.5 + Math.sin(state.time * .9), 4.5 + .7 * Math.sin(state.time * 1.2));
    const front = bearing(at, post.entry);
    const arc = .5 + .5 * Math.cos(state.time * 1.1);
    const side = post.exit ? bearing(at, post.exit) - front : -2.65;
    return { at, yaw: front + Math.atan2(Math.sin(side), Math.cos(side)) * arc };
  }

  // Trail the rival down an open street. Beside a high-rise, shift to
  // the nearest open flank instead of hovering inside the building.
  const blocks = [...delhiWalls(state.buildings), ...DELHI_WATER];
  const roofs = courts.map(hideoutBounds);
  const rear = rival.yaw + Math.PI;
  const yaw = rear + Math.sin(state.time * 1.05) * 1.2;
  for (const offset of [0, .7, -.7, 1.4, -1.4, 2.1, -2.1, Math.PI]) {
    const angle = rear + offset;
    const at = { x: rival.x - Math.sin(angle) * 4, z: rival.z - Math.cos(angle) * 4 };
    if (Math.max(Math.abs(at.x), Math.abs(at.z)) > DELHI_LIMIT - 1.5
      || tankPositionBlocked(at, blocks, 1.5) || projectileHitsObstacle(at, roofs)) continue;
    return { at, yaw };
  }
  return { at: { x: rival.x, z: rival.z }, yaw };
}
