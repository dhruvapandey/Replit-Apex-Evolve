import type { ArenaConfig, CoverBlock, PlayableRect } from './arenas';
import type { ArenaObstacle } from './physics';
import { DELHI_HIDEOUTS } from './delhiHideouts';

export const DELHI_LIMIT = 176;
const bank = 18;
const sectors: PlayableRect[] = [
  { kind: 'sector', minX: -DELHI_LIMIT, maxX: -bank, minZ: -DELHI_LIMIT, maxZ: DELHI_LIMIT },
  { kind: 'sector', minX: bank, maxX: DELHI_LIMIT, minZ: -DELHI_LIMIT, maxZ: DELHI_LIMIT },
];
const bridges = [-108, 0, 108].map<PlayableRect>((z) => {
  const halfWidth = z === 0 ? 12 : 9;
  return { kind: 'bridge', minX: -bank, maxX: bank, minZ: z - halfWidth, maxZ: z + halfWidth };
});

// The same footprints drive rendering, collision, map, and street navigation.
// Rotate the west bank 180° for equal travel times from the two spawns.
function cityBlocks() {
  const blocks: CoverBlock[] = [];
  const roads = [-162, -108, -54, 0, 54, 108, 162];
  const margins = [7, 9, 7, 12, 7, 9, 7];
  const columns = [[39, 70], [90, 121], [135, 160]];
  columns.forEach(([left, right], col) => {
    for (let row = 0; row < roads.length - 1; row++) {
      if (col === 1 && row === 2) continue; // open market square
      const top = roads[row] + margins[row];
      const bottom = roads[row + 1] - margins[row + 1];
      const x = -(left + right) / 2;
      const z = (top + bottom) / 2;
      const height = 11 + (col * 4 + row * 7) % 11;
      const width = right - left;
      const depth = bottom - top;
      if ((row + 2 * col) % 4 === 0) {
        // Back streets through selected blocks provide shortcuts off the main axes.
        const half = (depth - 9) / 2;
        blocks.push([x, top + half / 2, width, height, half],
          [x, bottom - half / 2, width, height + 2, half]);
      } else if (col === 1 && row === 5) {
        blocks.push([x - 10, z, 11, height, depth], [x + 10, z, 11, height - 2, depth]);
      } else {
        blocks.push([x, z, width, height, depth]);
      }
    }
  });
  blocks.push([-87.5, 79, 5, 22, 5], [-72.5, 79, 5, 22, 5]);
  return [...blocks, ...blocks.map<CoverBlock>(([x, z, w, h, d]) => [-x, -z, w, h, d])];
}

export const DELHI_ARENA: ArenaConfig = {
  id: 'delhi',
  name: 'Delhi',
  location: 'Yamuna River, Delhi',
  description: 'Hunt your rival through the market lanes, riverfront and three Yamuna crossings.',
  environment: 'city',
  playerSpawn: [-80, 136],
  cover: cityBlocks(),
  sectors, bridges, surfaces: [...sectors, ...bridges],
  bounds: { minX: -DELHI_LIMIT, maxX: DELHI_LIMIT, minZ: -DELHI_LIMIT, maxZ: DELHI_LIMIT },
  enemySpawnCoverIndices: [], rampBuildingIndices: [],
  colors: {
    background: 0xafc4cd, fog: 0xdac8b0, floor: 0x655f59, gridMajor: 0xa28e74,
    gridMinor: 0x988571, cover: 0xbc8567, accent: 0xe3ac59,
  },
};

// Represent the uncovered river as non-driveable rectangles rather than
// shrinking each driveable surface separately (that would close the seams).
export const DELHI_WATER: ArenaObstacle[] = [...bridges.map((bridge) => bridge.minZ), DELHI_LIMIT]
  .map((maxZ, i) => ({
    minX: -bank, maxX: bank, minZ: bridges[i - 1]?.maxZ ?? -DELHI_LIMIT, maxZ,
  }));

const walls = DELHI_ARENA.cover.map(([x, z, w, height, d], id) => ({
  id, height, minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2,
}));

const infantryWalls = [...walls, ...DELHI_HIDEOUTS.flatMap(h => h.walls)];

export function delhiWalls(buildings: readonly { id: number; destroyed: boolean }[], hideouts = false) {
  const geometry = hideouts ? infantryWalls : walls;
  if (!buildings.some((b) => b.destroyed)) return geometry;
  const destroyed = new Set(buildings.filter((b) => b.destroyed).map((b) => b.id));
  return geometry.filter((wall) => !destroyed.has(wall.id));
}
