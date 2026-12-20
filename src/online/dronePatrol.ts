import { delhiWalls } from '../game/delhi';
import { DELHI_HIDEOUTS, hasHideouts, hideoutSkylights } from '../game/delhiHideouts';
import { lineOfSightBlocked, type XzPoint } from '../game/physics';
import { createSeededRandom } from '../simulation/random';
import { delhiRoute } from './delhiNavigation';
import { escortStation } from './escort';
import type { OnlineSnapshot, SurveillanceDrone } from './protocol';

export const DRONE_COUNT = 4;
export const droneCount = (generation: number) => DRONE_COUNT + Math.max(0, generation - 1);

export function droneModel(generation: number, id = 0, escort = false) {
  const wins = Math.max(0, generation - 1);
  const roamer = id >= DRONE_COUNT;
  if (escort) return {
    speed: 8 + 3 * wins / (wins + 6),
    range: 55 + Math.min(wins * 1.5, 6),
    halfAngle: (37.5 + Math.min(wins, 5)) * Math.PI / 180,
  };
  // Keep improving, but avoid unshootable speeds on long runs.
  return {
    speed: (4.8 + 5.4 * wins / (wins + 6)) * (roamer ? 1.3 : 1),
    range: 40 + Math.min(wins * 3, 6) + (roamer ? 8 : 0),
    halfAngle: (24 + Math.min(wins * 3.5, 7) + (roamer ? 5 : 0)) * Math.PI / 180,
  };
}

const distance = (a: XzPoint, b: XzPoint) => Math.hypot(a.x - b.x, a.z - b.z);
const sector = (p: XzPoint) => (p.x > 0 ? 1 : 0) + (p.z > 0 ? 2 : 0);
const circuit = [[28, 54], [28, 108], [80, 108], [80, 163], [168, 163],
  [168, 54], [128, 54], [128, 5], [80, 5], [80, 54]];
const stations = Array.from({ length: DRONE_COUNT }, (_, q) =>
  circuit.map(([x, z]) => ({ x: q % 2 ? x : -x, z: q < 2 ? -z : z })));
const windows = DELHI_HIDEOUTS.flatMap(site => hideoutSkylights(site).map(rect => ({
  x: (rect.minX + rect.maxX) / 2, z: (rect.minZ + rect.maxZ) / 2,
})));
const blocks = delhiWalls([]).map(w => ({
  minX: w.minX - 1.5, maxX: w.maxX + 1.5, minZ: w.minZ - 1.5, maxZ: w.maxZ + 1.5,
}));

/** Find flyovers close to a lane, not to the player's position. */
function flyovers(from: XzPoint, to: XzPoint) {
  const budget = distance(from, to) + 10;
  return windows.filter(p => distance(from, p) + distance(p, to) < budget
    && !lineOfSightBlocked(from, p, blocks) && !lineOfSightBlocked(p, to, blocks));
}

export function createPatrols(state: OnlineSnapshot) {
  const generation = state.generation ?? 1;
  const seed = state.code + ':fleet:' + state.round;
  const spawns = createSeededRandom(seed);
  const roofs = hasHideouts(state);
  const count = droneCount(generation);
  const outsideSpawn = (point: XzPoint, range: number) => distance(point, state.players[0]) > range + 32;
  const starts = stations.map((home, id) =>
    spawns.pick(home.filter(p => outsideSpawn(p, droneModel(generation, id).range))));
  const escortId = state.operation && state.duelRole && !state.squad && state.players[1]
    ? sector(state.players[1]) : -1;
  const escort = escortId >= 0 ? escortStation(state) : undefined;
  if (escort) starts[escortId] = escort.at;
  // Sample clear stretches of street without replacement. Densify the
  // candidate grid on long runs rather than piling up on intersections.
  const lanes: XzPoint[] = [];
  const spacing = Math.min(14, 1600 / count);
  const roamerRange = droneModel(generation, DRONE_COUNT).range;
  for (const x of [-168, -128, -80, -28, 28, 80, 128, 168]) {
    for (let z = -157; z <= 157; z += spacing) {
      const point = { x, z };
      if (outsideSpawn(point, roamerRange) && starts.every(p => distance(point, p) >= spacing * .6)) lanes.push(point);
    }
  }

  return Array.from({ length: count }, (_, id) => {
    const rng = createSeededRandom(seed + ':' + id);
    const { range, halfAngle } = droneModel(generation, id, id === escortId);
    const roaming = id >= DRONE_COUNT;
    const start = roaming ? lanes.splice(spawns.int(0, lanes.length - 1), 1)[0] : starts[id];
    const drone: SurveillanceDrone = { ...start, id, mode: 'patrol', y: 9, hp: 40, range, halfAngle,
      yaw: 0, tracking: false };
    if (escort && id === escortId) {
      drone.escort = true;
      drone.yaw = escort.yaw;
      // The escort has no home circuit: surveillance updates its station as
      // its teammate moves. A shootdown removes that flight for this round.
      return { drone, patrol: { next: () => [], returnPath: () => [] } };
    }
    const route = (from: XzPoint, to: XzPoint) => delhiRoute(from, to, state.buildings).slice(1);
    let station = roaming ? 0 : stations[id].indexOf(start);
    // Visit all four sectors in shuffled order, without ping-ponging
    // between the same two when the random choices happen to repeat.
    let remaining = stations.map((_, q) => q).filter(q => q !== sector(start));
    function nextLeg(from: XzPoint) {
      if (roaming) {
        if (!remaining.length) remaining = stations.map((_, q) => q);
        const q = rng.pick(remaining.filter(q => q !== sector(from)));
        remaining = remaining.filter(other => other !== q);
        const targets = roofs && rng.chance(.5) ? windows.filter(p => sector(p) === q) : stations[q];
        return route(from, rng.pick(targets));
      }
      // Occasionally take the other side of a block. Both paths end at
      // the same intersection so the drone still completes a whole circuit.
      const home = stations[id];
      station = (station + 1) % home.length;
      const end = home[station];
      const after = home[(station + 1) % home.length];
      if (rng.chance(.6 * (generation - 1) / (generation + 1))) {
        const alternate = { x: from.x + after.x - end.x, z: from.z + after.z - end.z };
        if (!lineOfSightBlocked(from, alternate, blocks) && !lineOfSightBlocked(alternate, after, blocks)) {
          station = (station + 1) % home.length;
          return [alternate, after];
        }
      }
      const over = roofs ? flyovers(from, end) : [];
      return over.length ? [rng.pick(over), end] : [end];
    }
    let initial: XzPoint[] | undefined = nextLeg(start);
    drone.yaw = Math.atan2(start.x - initial[0].x, start.z - initial[0].z);
    return { drone, patrol: {
      next(d: SurveillanceDrone) {
        const path = initial ?? nextLeg(d);
        initial = undefined;
        return path;
      },
      returnPath(d: SurveillanceDrone) {
        initial = undefined;
        const home = stations[roaming ? sector(d) : id];
        station = home.reduce((best, p, i) => distance(d, p) < distance(d, home[best]) ? i : best, 0);
        remaining = stations.map((_, q) => q).filter(q => q !== sector(d));
        return route(d, home[station]);
      },
    } };
  });
}
