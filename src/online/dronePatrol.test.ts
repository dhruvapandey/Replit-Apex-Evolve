import { expect, it } from 'vitest';
import { delhiWalls } from '../game/delhi';
import { DELHI_HIDEOUTS, hideoutSkylights } from '../game/delhiHideouts';
import { lineOfSightBlocked, projectileHitsObstacle, type XzPoint } from '../game/physics';
import { createPatrols, droneCount, droneModel } from './dronePatrol';
import { OnlineSimulation } from './simulation';

const sector = (p: XzPoint) => (p.x > 0 ? 1 : 0) + (p.z > 0 ? 2 : 0);
const openings = DELHI_HIDEOUTS.flatMap(hideoutSkylights);
const highRises = delhiWalls([]).map(w => ({
  minX: w.minX - 1, maxX: w.maxX + 1, minZ: w.minZ - 1, maxZ: w.maxZ + 1,
}));

function deployment(generation: number, round = 1, infantry = true) {
  const game = new OnlineSimulation('DELHI', 'delhi', true, infantry, generation);
  game.join('p1', 'You');
  game.state.round = round;
  return game.state;
}

it('preserves first-generation pace and raises speed, coverage and fleet size on wins', () => {
  expect(droneModel(1)).toEqual({ speed: 4.8, range: 40, halfAngle: 24 * Math.PI / 180 });
  expect([1, 2, 3, 15].map(droneCount)).toEqual([4, 5, 6, 18]);
  for (let g = 2; g <= 50; g++) {
    const patrol = droneModel(g), roamer = droneModel(g, 4);
    expect(patrol.speed).toBeGreaterThan(droneModel(g - 1).speed);
    expect(roamer.speed).toBeGreaterThan(patrol.speed);
    expect(roamer.range).toBeGreaterThan(patrol.range);
    expect(roamer.halfAngle).toBeGreaterThan(patrol.halfAngle);
  }
});

it.each([1, 2, 15, 100])('keeps generation %i deployments separated and outside immediate detection', g => {
  const state = deployment(g);
  const fleet = createPatrols(state);
  const player = state.players[0];
  expect(fleet).toHaveLength(g + 3);
  fleet.forEach(({ drone, patrol }, i) => {
    const start = patrol.next(drone)[0];
    expect(drone.yaw).toBeCloseTo(Math.atan2(drone.x - start.x, drone.z - start.z));
    expect(Math.hypot(drone.x - player.x, drone.z - player.z)).toBeGreaterThan(drone.range + 32);
    expect(fleet.slice(0, i).every(({ drone: other }) =>
      Math.hypot(drone.x - other.x, drone.z - other.z) > 8)).toBe(true);
  });
});

it.each([true, false])('flies clear of buildings and keeps four home beats plus a shuffled four-quarter sweep (infantry %s)', infantry => {
  for (const gen of [1, 2, 9]) {
    for (const { drone, patrol } of createPatrols(deployment(gen, 1, infantry))) {
      let overflew = false;
      const destinations = [sector(drone)];
      for (let i = 0; i < 20; i++) {
        const path = patrol.next(drone);
        for (const waypoint of path) {
          expect(lineOfSightBlocked(drone, waypoint, highRises)).toBe(false);
          if (drone.id < 4) expect(sector(waypoint)).toBe(drone.id);
          overflew ||= projectileHitsObstacle(waypoint, openings);
          Object.assign(drone, waypoint);
        }
        destinations.push(sector(drone));
      }
      if (gen === 1 && infantry) expect(overflew).toBe(true);
      if (drone.id >= 4) {
        for (let i = 0; i < 20; i += 4) expect(new Set(destinations.slice(i, i + 4)).size).toBe(4);
      }
      Object.assign(drone, { x: 0, z: 0 });
      const home = patrol.returnPath(drone);
      if (drone.id < 4) expect(sector(home.at(-1)!)).toBe(drone.id);
      Object.assign(drone, home.at(-1));
      expect(patrol.next(drone).length).toBeGreaterThan(0);
    }
  }
});

it('varies later routes on retry without making them depend on a hidden player or another flight', () => {
  function plan(round: number, move: boolean) {
    const state = deployment(8, round);
    const fleet = createPatrols(state);
    const { drone, patrol } = fleet[4];
    if (move) state.players[0].x += 20;
    return Array.from({ length: 12 }, () => {
      if (move) fleet[0].patrol.next(fleet[0].drone);
      const path = patrol.next(drone);
      Object.assign(drone, path.at(-1));
      return path;
    });
  }
  expect(plan(1, true)).toEqual(plan(1, false));
  expect(plan(2, false)).not.toEqual(plan(1, false));
});
