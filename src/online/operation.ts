import { delhiWalls } from '../game/delhi';
import { intactHideouts } from '../game/delhiHideouts';
import { lineOfSightBlocked, segmentObstacleIntersection, tankPositionBlocked, type XzPoint } from '../game/physics';
import { createSeededRandom, type RandomSource } from '../simulation/random';
import type { OnlinePlayer, OnlineSnapshot, PlayerId } from './protocol';
import { carHit, createStreetCars } from './trafficPhysics';

export function reachableBody(state: OnlineSnapshot, player: OnlinePlayer): PlayerId | undefined {
  let candidate: PlayerId | undefined;
  let reach = 2.5;
  for (const other of state.players) {
    if (other.lives || other.id === player.id) continue;
    const d = Math.hypot(other.x - player.x, other.z - player.z);
    if (d > reach || delhiWalls(state.buildings, true).some(w => segmentObstacleIntersection(player, other, w))
      || carHit(state.cars, { ...player, y: 1 }, { ...other, y: 0.35 })) continue;
    reach = d;
    candidate = other.id;
  }
  return candidate;
}

// Give the escort room to sweep without discovering the player at insertion.
function duelPost(state: OnlineSnapshot, rng: RandomSource) {
  const player = state.players[0];
  const distant = (p: XzPoint) => Math.hypot(p.x - player.x, p.z - player.z) >= 108;
  const walls = delhiWalls(state.buildings, !!state.infantry);
  if (state.infantry) {
    const posts = intactHideouts(state.buildings).filter(({ pocket, peek }) => distant(pocket)
      && lineOfSightBlocked(player, pocket, walls) && lineOfSightBlocked(player, peek, walls));
    if (!posts.length) return;
    const { pocket, entry } = rng.pick(posts);
    return { ...pocket, yaw: Math.atan2(pocket.x - entry.x, pocket.z - entry.z) };
  }

  // Tanks stage on the sheltered side of a real building with enough
  // space to drive forward past its corner and peek down the cross street.
  const posts = [];
  for (const wall of walls) {
    if (wall.maxZ - wall.minZ < 12) continue;
    for (const x of [wall.minX - 3, wall.maxX + 3]) for (const dz of [-1, 1]) {
      const z = dz < 0 ? wall.minZ + 4 : wall.maxZ - 4;
      if (!distant({ x, z }) || !segmentObstacleIntersection(player, { x, z }, wall)
        || tankPositionBlocked({ x, z }, walls, 2.5)
        || tankPositionBlocked({ x, z: z + 9 * dz }, walls, 2.5)) continue;
      posts.push({ x, z, yaw: dz < 0 ? 0 : Math.PI });
    }
  }
  return posts.length ? rng.pick(posts) : undefined;
}

// Pick a new stretch of street each attempt. Maximise nearest-neighbour
// separation, with a soft ceiling so spawns don't always favour four corners.
export function deployOperation(state: OnlineSnapshot) {
  const seed = state.code + ':' + state.round;
  const rng = createSeededRandom(seed + ':deployment');
  const walls = delhiWalls([], !!state.infantry);
  const streets: XzPoint[] = [];
  const step = Math.min(7, 1200 / state.players.length);
  for (const side of [-1, 1]) for (const x of [28, 80, 128, 166]) {
    for (let z = -158; z <= 158; z += step) {
      const site = { x: x * side + rng.range(-3, 3), z: z + rng.range(-3, 3) };
      if (!tankPositionBlocked(site, walls, 2.5)) streets.push(site);
    }
  }
  const scores = streets.map(point => ({ point, nearest: 108, safe: true }));
  let last: XzPoint | undefined;
  for (const player of state.players) {
    if (state.operation && state.duelRole && !state.squad && player.id === 'p2') {
      const post = duelPost(state, rng);
      if (post) {
        Object.assign(player, post, { bodyYaw: post.yaw });
        continue;
      }
    }
    let best = -Infinity, index = 0;
    for (let i = 0; i < scores.length; i++) {
      const candidate = scores[i], point = candidate.point;
      if (last) candidate.nearest = Math.min(candidate.nearest, Math.hypot(last.x - point.x, last.z - point.z));
      const score = candidate.nearest * (candidate.safe ? 1 : 0.65) * rng.range(0.82, 1);
      if (score > best) { best = score; index = i; }
    }
    const { point: spot, safe } = scores.splice(index, 1)[0];
    if (!last) for (const site of scores) site.safe = walls.some(w => segmentObstacleIntersection(site.point, spot, w));
    last = spot;
    const yaw = [0, Math.PI, Math.PI / 2, -Math.PI / 2].filter(a => {
      const to = { x: spot.x - Math.sin(a) * 15, z: spot.z - Math.cos(a) * 15 };
      return Math.abs(to.x) < 172 && Math.abs(to.z) < 172 && !walls.some(w => segmentObstacleIntersection(spot, to, w));
    });
    player.yaw = player.bodyYaw = yaw.length ? rng.pick(yaw) : Math.atan2(spot.x, spot.z);
    // Crowded generations can run out of occluded positions. Start an
    // exposed guard looking down the other lane, not at the insertion point.
    if (!safe) {
      const self = state.players[0];
      const toward = Math.atan2(spot.x - self.x, spot.z - self.z);
      if (Math.cos(player.yaw - toward) > .5) {
        const away = yaw.find(a => Math.cos(a - toward) <= 0);
        player.yaw = player.bodyYaw = away ?? toward + Math.PI;
      }
    }
    Object.assign(player, spot);
    if (player.id !== 'p1') continue;
    const wins = (state.generation ?? 1) - 1;
    const boost = 1 + wins * 0.05;
    player.boost = boost;
    player.maxLives = player.lives = Math.round(player.lives * boost);
    player.smoke = player.flash = 2 + wins;
    if (player.infantry) {
      player.infantry.rifleReserve += wins * 15;
      player.infantry.pistolReserve += Math.round(4.5 * wins);
      player.infantry.rockets = 1 + Math.floor(wins / 2);
      player.infantry.suppressed = true;
    }
  }
  delete state.carrying;
  state.alarm = 0;
  state.cars = createStreetCars(seed, state.players);
}
