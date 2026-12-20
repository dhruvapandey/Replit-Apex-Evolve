import { DELHI_LIMIT, DELHI_WATER, delhiWalls } from '../game/delhi';
import { hasHideouts } from '../game/delhiHideouts';
import { segmentObstacleIntersection, tankPositionBlocked, type XzPoint } from '../game/physics';
import type { DangerZone } from './delhiNavigation';
import type { OnlineSnapshot, PlayerId } from './protocol';

const distance = (a: XzPoint, b: XzPoint) => Math.hypot(a.x - b.x, a.z - b.z);
type Lane = { near: XzPoint; far: XzPoint; reach: number; angle: number };
export type SearchOrder = { post: XzPoint; watch: XzPoint; danger: readonly DangerZone[] };

// Trace possible firing lanes from the reported position, never from the
// shooter. Water doesn't stop a shot, but can't be assigned as a post.
function firingLanes(state: OnlineSnapshot, site: XzPoint) {
  const walls = delhiWalls(state.buildings, hasHideouts(state));
  const lanes: Lane[] = [];
  for (let i = 0; i < 72; i++) {
    const angle = i * Math.PI / 36;
    const point = (r: number) => ({ x: site.x + r * Math.cos(angle), z: site.z + r * Math.sin(angle) });
    const end = point(150);
    let limit = 150;
    for (const wall of walls) {
      const hit = segmentObstacleIntersection(site, end, wall);
      if (hit) limit = Math.min(limit, hit.near * 150);
    }
    const clear = (p: XzPoint) => Math.max(Math.abs(p.x), Math.abs(p.z)) <= DELHI_LIMIT - 2
      && !tankPositionBlocked(p, DELHI_WATER, 1.6) && !tankPositionBlocked(p, walls, 1.6);
    let reach = Math.floor((limit - 2) / 4) * 4;
    while (reach >= 12 && !clear(point(reach))) reach -= 4;
    if (reach < 12) continue;
    let start = Math.min(40, reach * .55);
    while (start < reach && !clear(point(start))) start += 4;
    lanes.push({ near: point(Math.min(start, reach)), far: point(reach), reach, angle });
  }
  return lanes;
}

// Prefer long streets, but do not count two slightly different bearings
// along the same street as two independent sectors.
function spread(lanes: Lane[]) {
  const sectors: Lane[] = [];
  const remaining = lanes.slice();
  while (remaining.length) {
    const score = (lane: Lane) => lane.reach + 38 * Math.min(2,
      ...sectors.map(other => 1 - Math.cos(lane.angle - other.angle)));
    const best = remaining.reduce((a, b) => score(a) >= score(b) ? a : b);
    sectors.push(best);
    for (let i = remaining.length - 1; i >= 0; i--) {
      if (Math.cos(best.angle - remaining[i].angle) > .71 || distance(best.near, remaining[i].near) < 14) {
        remaining.splice(i, 1);
      }
    }
  }
  return sectors;
}

export function planIncident(state: OnlineSnapshot, site: XzPoint, danger: readonly DangerZone[]) {
  const sectors = spread(firingLanes(state, site));
  const hazard = { x: site.x, z: site.z, radius: 18, weight: 7 };
  const risks = [...danger, hazard];
  const orders = new Map<PlayerId, SearchOrder>();
  const guards = state.players.slice(1).filter(p => p.lives > 0);
  const open = sectors.slice();
  let firstAngle = 0;
  while (orders.size < 2 && guards.length && open.length) {
    // Match each post to a nearby guard on that side. Prefer the opposite
    // sightline for the second assignment when the streets are equally open.
    let best = Infinity, guard = guards[0], lane = open[0];
    for (const sector of open) for (const p of guards) {
      const gap = distance(p, sector.near);
      const crosses = gap > distance(p, site) && gap > distance(site, sector.near);
      const cost = gap + (crosses ? 35 : 0) - sector.reach * .5
        + (orders.size ? 25 * Math.cos(sector.angle - firstAngle) : 0);
      if (cost < best) {
        best = cost;
        guard = p;
        lane = sector;
      }
    }
    firstAngle = lane.angle;
    open.splice(open.indexOf(lane), 1);
    guards.splice(guards.indexOf(guard), 1);
    orders.set(guard.id, { post: lane.near, watch: lane.far, danger: risks });
  }
  return { orders, sectors, risk: [hazard] };
}
