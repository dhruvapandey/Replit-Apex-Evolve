import { segmentObstacleIntersection, type ArenaObstacle, type XzPoint } from './physics';

export const HIDEOUT_ROOF = { bottom: 3.2, top: 3.42 } as const;

export function hasHideouts(state: {arenaId: string; infantry?: boolean; squad?: boolean; duelRole?: string}) {
  return state.arenaId === 'delhi' && !!state.infantry && !!(state.squad || state.duelRole);
}

const directions = {
  north: [0,-1], east: [1,0], south: [0,1], west: [-1,0],
} as const;
type Placement = XzPoint & { facing: keyof typeof directions };
export type HideoutWall = {
  id: number; minX: number; maxX: number; minZ: number; maxZ: number; height: number;
};
export type DelhiHideout = Placement & {
  id: number; kind: 'alcove' | 'gully'; width: number; depth: number;
  pocket: XzPoint; peek: XzPoint; entry: XzPoint; exit?: XzPoint;
  walls: HideoutWall[];
  roofPanels: ArenaObstacle[]; skylights: ArenaObstacle[];
};

export function hideoutSkylights(site: DelhiHideout) {
  return site.skylights;
}

/** The full roof plan, including the open threshold and any side entrance. */
export function hideoutBounds(h: DelhiHideout): ArenaObstacle {
  return paddedBounds(h, 0);
}

function paddedBounds(h: DelhiHideout, padding: number): ArenaObstacle {
  const sideways = h.facing === 'east' || h.facing === 'west';
  const halfX = (sideways ? h.depth : h.width) / 2 + padding;
  const halfZ = (sideways ? h.width : h.depth) / 2 + padding;
  return { minX: h.x - halfX, maxX: h.x + halfX, minZ: h.z - halfZ, maxZ: h.z + halfZ };
}

// Local +forward looks out onto the street; +side is the shooter's right.
export function hideoutPoint(h: Placement, side: number, forward: number): XzPoint {
  const [dx, dz] = directions[h.facing];
  return { x: h.x - dz * side + dx * forward, z: h.z + dx * side + dz * forward };
}

type Site = [number, number, Placement['facing'], DelhiHideout['kind']];
const west: Site[] = [
  [-86, 32.5, 'north', 'gully'], // side exit lines up with the player's first strafe
  [-73, 17, 'west', 'alcove'],
  [-103, -15, 'north', 'gully'],
  [-118, -36, 'east', 'alcove'],
  [-35, -25, 'north', 'gully'],
  [-36, 40, 'east', 'alcove'],
  [-57, 9, 'north', 'alcove'],
  [-86, -78, 'north', 'gully'],
  [-124, 71, 'west', 'alcove'],
  [-56, 102, 'south', 'gully'],
  [-73, 134, 'west', 'alcove'],
  [-36, -130, 'east', 'alcove'],
  [-132, -135, 'east', 'alcove'],
];
const opposite = { north: 'south', east: 'west', south: 'north', west: 'east' } as const;

function build([x, z, facing, kind]: Site, id: number): DelhiHideout {
  const placement = { x, z, facing };
  const point = (side: number, forward: number) => hideoutPoint(placement, side, forward);
  const walls: HideoutWall[] = [];
  function rect(left: number, back: number, right: number, front: number): ArenaObstacle {
    const a = point(left, back), b = point(right, front);
    return { minX: Math.min(a.x, b.x), maxX: Math.max(a.x, b.x),
      minZ: Math.min(a.z, b.z), maxZ: Math.max(a.z, b.z) };
  }
  // Negative IDs keep shelter panels separate from city buildings.
  function wall(left: number, back: number, right: number, front: number) {
    walls.push({ id: -(id * 8 + walls.length + 1), height: HIDEOUT_ROOF.bottom,
      ...rect(left, back, right, front) });
  }
  const gully = kind === 'gully';
  wall(-4, -3, 4, -2.7);
  wall(-4, -2.7, -3.7, 2.7);
  wall(3.7, gully ? -0.3 : -2.7, 4, 2.7);
  wall(-4, 2.7, 0.2, 3);
  wall(2.6, 2.7, 4, 3);
  // Twin open shafts across the middle of the room. Mesh, shots, camera
  // and sensors share these world-space cuts regardless of shop orientation.
  const half = 1.1, rib = .15, outer = rib + half * 2;
  const skylights = [rect(-half, -outer, half, -rib), rect(-half, rib, half, outer)];
  const roofPanels = [
    rect(-4, -3, -half, 3), rect(half, -3, 4, 3),
    rect(-half, -3, half, -outer), rect(-half, -rib, half, rib), rect(-half, outer, half, 3),
  ];
  return { ...placement, kind, id, width: 8, depth: 6, walls,
    skylights, roofPanels,
    pocket: point(-1.4, 0), peek: point(1.4, 0), entry: point(1.4, 4.1),
    ...(gully ? { exit: point(5.1, -1.5) } : {}) };
}

export const DELHI_HIDEOUTS = [
  ...west, ...west.map<Site>(([x,z,facing,kind]) => [-x, -z, opposite[facing], kind]),
].map(build);

export function intactHideouts(buildings: readonly {id: number; destroyed: boolean}[]) {
  if (!buildings.some(b => b.id < 0 && b.destroyed)) return DELHI_HIDEOUTS;
  const lost = new Set(buildings.filter(b => b.id < 0 && b.destroyed).map(b => Math.floor((-b.id - 1) / 8)));
  return DELHI_HIDEOUTS.filter(site => !lost.has(site.id));
}

/** Intersect the ceiling slab, not a solid column: players can still move and
 * fire through doors. Reuse the first panel ID so a rocket removes the whole site. */
export function hideoutRoofHit(
  from: XzPoint & { y: number }, to: XzPoint & { y: number },
  buildings: readonly { id: number; destroyed: boolean }[], padding = 0,
) {
  const bottom = HIDEOUT_ROOF.bottom - padding, top = HIDEOUT_ROOF.top + padding;
  if (Math.max(from.y, to.y) < bottom || Math.min(from.y, to.y) > top) return null;
  const rise = to.y - from.y;
  const near = rise ? ((rise > 0 ? bottom : top) - from.y) / rise : 0;
  const far = rise ? ((rise > 0 ? top : bottom) - from.y) / rise : 1;
  let hit: { t: number; id: number } | null = null;
  for (const site of intactHideouts(buildings)) {
    const span = segmentObstacleIntersection(from, to, paddedBounds(site, padding));
    if (!span || span.near > far || span.far < near) continue;
    // A ray can enter a shaft, then strike the lip on the way out.
    for (const panel of site.roofPanels) {
      const piece = segmentObstacleIntersection(from, to, padding ? {
        minX: panel.minX - padding, maxX: panel.maxX + padding,
        minZ: panel.minZ - padding, maxZ: panel.maxZ + padding,
      } : panel);
      if (!piece) continue;
      const t = Math.max(piece.near, near);
      if (t <= Math.min(piece.far, far) && (!hit || t < hit.t)) hit = { t, id: site.walls[0].id };
    }
  }
  return hit;
}
