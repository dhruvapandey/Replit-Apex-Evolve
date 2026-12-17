import { DELHI_LIMIT, DELHI_WATER, delhiWalls } from '../game/delhi';
import { DELHI_HIDEOUTS, hideoutPoint } from '../game/delhiHideouts';
import { segmentObstacleIntersection, type ArenaObstacle, type XzPoint } from '../game/physics';
import { lineBlockedBySmoke } from '../game/tacticalGrenades';
import { INFANTRY } from './infantry';
import type { OnlineBuilding, OnlineSmoke } from './protocol';
import { TANK_RADIUS } from './simulation';

const distance = (a: XzPoint, b: XzPoint) => Math.hypot(a.x - b.x, a.z - b.z);

export function delhiVisible(
  from: XzPoint, to: XzPoint, buildings: readonly OnlineBuilding[] = [], smokes: readonly OnlineSmoke[] = [],
  hideouts = false,
) {
  if (!clear(from, to, delhiWalls(buildings, hideouts))) return false;
  return !smokes.length || !lineBlockedBySmoke(from, to,
    smokes.filter((zone) => zone.life > 0).map((center) => ({ center, radius: center.radius })));
}

function clear(from: XzPoint, to: XzPoint, obstacles: ArenaObstacle[]) {
  const minX = Math.min(from.x, to.x), maxX = Math.max(from.x, to.x);
  const minZ = Math.min(from.z, to.z), maxZ = Math.max(from.z, to.z);
  for (const wall of obstacles) {
    if (wall.maxX < minX || wall.minX > maxX || wall.maxZ < minZ || wall.minZ > maxZ) continue;
    if (segmentObstacleIntersection(from, to, wall)) return false;
  }
  return true;
}

function buildGraph(buildings: readonly OnlineBuilding[], hideouts: boolean) {
  // Expand by hull radius; touching the edge without overlap is legal in the
  // simulation. Offset the actual turns a little farther for steering room.
  const body = hideouts ? INFANTRY.radius : TANK_RADIUS;
  const limit = DELHI_LIMIT - body;
  const radius = body - 1e-6;
  const expand = (wall: ArenaObstacle) => ({
    minX: wall.minX - radius, maxX: wall.maxX + radius,
    minZ: wall.minZ - radius, maxZ: wall.maxZ + radius,
  });
  const blocks = [...delhiWalls(buildings), ...DELHI_WATER].map(expand);
  const obstacles = hideouts ? [...blocks, ...DELHI_HIDEOUTS.flatMap(h => h.walls.map(expand))] : blocks;
  const nodes: XzPoint[] = [];
  const edges: { to: number; cost: number }[][] = [];
  function connect(node: XzPoint) {
    if (Math.max(Math.abs(node.x), Math.abs(node.z)) > limit || !clear(node, node, obstacles)) return;
    const index = nodes.length;
    edges.push([]);
    nodes.forEach((other, i) => {
      if (!clear(node, other, obstacles)) return;
      const cost = distance(node, other);
      edges[index].push({ to: i, cost });
      edges[i].push({ to: index, cost });
    });
    nodes.push(node);
  }
  for (const wall of blocks) {
    for (const x of [wall.minX - 1, wall.maxX + 1]) {
      for (const z of [wall.minZ - 1, wall.maxZ + 1]) {
        connect({ x, z });
      }
    }
  }
  // One set of outer corners per hideout, not four nodes for every strip
  // of masonry. The doorway and interior nodes line up through the gap.
  if (hideouts) for (const h of DELHI_HIDEOUTS) {
    for (const side of [-1, 1]) for (const forward of [-1, 1]) {
      connect(hideoutPoint(h, side * (h.width / 2 + 1), forward * (h.depth / 2 + 1)));
    }
    connect(h.entry);
    connect(h.peek);
    if (h.exit) {
      connect(h.exit);
      connect(hideoutPoint(h, 1.4, -1.5));
    }
  }
  return { nodes, edges, obstacles, limit };
}

// Share a single visibility graph across HUD and AI. Damage, unlike building
// destruction, doesn't change a route. A rematch restores the original key.
let cache: { key: string; graph: ReturnType<typeof buildGraph> } | undefined;
function streetGraph(buildings: readonly OnlineBuilding[], hideouts: boolean) {
  const key = (hideouts ? 'foot:' : '') + buildings.filter((b) => b.destroyed).map((b) => b.id).join(',');
  if (cache?.key !== key) cache = { key, graph: buildGraph(buildings, hideouts) };
  return cache.graph;
}

export function infantryLaneClear(from: XzPoint, to: XzPoint, buildings: readonly OnlineBuilding[]) {
  return clear(from, to, streetGraph(buildings, true).obstacles);
}

function nearestStreet(point: XzPoint, obstacles: ArenaObstacle[], limit: number) {
  const x = Math.max(-limit, Math.min(limit, point.x));
  const z = Math.max(-limit, Math.min(limit, point.z));
  const at = { x, z };
  if (clear(at, at, obstacles)) return at;
  const options: XzPoint[] = [];
  for (const wall of obstacles) {
    if (x < wall.minX || x > wall.maxX || z < wall.minZ || z > wall.maxZ) continue;
    options.push({ x: wall.minX - 1, z }, { x: wall.maxX + 1, z },
      { x, z: wall.minZ - 1 }, { x, z: wall.maxZ + 1 });
  }
  return options.filter((p) => Math.max(Math.abs(p.x), Math.abs(p.z)) <= limit && clear(p, p, obstacles))
    .sort((a, b) => distance(a, at) - distance(b, at))[0];
}

/** Returns a driveable polyline, including the start and the snapped map pin. */
export function delhiRoute(
  start: XzPoint, goal: XzPoint, buildings: readonly OnlineBuilding[] = [], hideouts = false,
): XzPoint[] {
  const { nodes, edges, obstacles, limit } = streetGraph(buildings, hideouts);
  const from = nearestStreet(start, obstacles, limit);
  const to = nearestStreet(goal, obstacles, limit);
  if (!from || !to) return [];
  if (clear(from, to, obstacles)) return [from, to];

  // A* on straight, hull-clear street segments. Only the start and end
  // connections depend on the moving players, not the underlying network.
  const costs = nodes.map((n) => clear(from, n, obstacles) ? distance(from, n) : Infinity);
  const heuristic = nodes.map((n) => distance(n, to));
  const via = new Int32Array(nodes.length).fill(-1);
  const visited = new Uint8Array(nodes.length);
  for (;;) {
    let best = Infinity;
    let i = -1;
    for (let j = 0; j < nodes.length; j++) {
      if (!visited[j] && costs[j] + heuristic[j] < best) {
        best = costs[j] + heuristic[j];
        i = j;
      }
    }
    if (i < 0) return [];
    if (clear(nodes[i], to, obstacles)) {
      const path = [to];
      for (; i !== -1; i = via[i]) path.push({ ...nodes[i] });
      return [...path, from].reverse();
    }
    visited[i] = 1;
    for (const edge of edges[i]) {
      const cost = costs[i] + edge.cost;
      if (cost < costs[edge.to]) {
        costs[edge.to] = cost;
        via[edge.to] = i;
      }
    }
  }
}
