import { expect, it } from 'vitest';
import { DELHI_WATER, delhiWalls } from '../game/delhi';
import { DELHI_HIDEOUTS } from '../game/delhiHideouts';
import { segmentObstacleIntersection, tankPositionBlocked } from '../game/physics';
import { delhiRoute, delhiVisible } from './delhiNavigation';
import { INFANTRY } from './infantry';
import { OnlineSimulation, TANK_RADIUS } from './simulation';

function deploy(seed: string, infantry: boolean, round = 1, duel = true) {
  const sim = new OnlineSimulation(seed, 'delhi', false, infantry, 1);
  sim.state.round = round;
  if (duel) sim.state.duelRole = 'marksman';
  for (const id of ['p1', 'p2'] as const) {
    sim.join(id, id);
    sim.setReady(id, true);
  }
  return sim.state;
}

it.each([true, false])('gives only the AI duelist a concealed, reachable post on every deployment (infantry: %s)', infantry => {
  const spawns = new Set<string>();
  for (let round = 1; round <= 32; round++) {
    const { players, buildings } = deploy('COVERT', infantry, round);
    const [player, rival] = players;
    const walls = delhiWalls(buildings, infantry);
    expect(player).toEqual(deploy('COVERT', infantry, round, false).players[0]);
    expect(players).toEqual(deploy('COVERT', infantry, round).players);
    expect(Math.hypot(player.x - rival.x, player.z - rival.z)).toBeGreaterThanOrEqual(108);
    expect(delhiVisible(player, rival, buildings, [], infantry)).toBe(false);
    expect(tankPositionBlocked(rival, [...walls, ...DELHI_WATER], infantry ? INFANTRY.radius : TANK_RADIUS)).toBe(false);
    expect(delhiRoute(player, rival, buildings, infantry).at(-1)).toEqual({ x: rival.x, z: rival.z });
    expect(rival.bodyYaw).toBe(rival.yaw);
    if (infantry) {
      const site = DELHI_HIDEOUTS.find(h => rival.x === h.pocket.x && rival.z === h.pocket.z)!;
      expect(rival.yaw).toBeCloseTo(Math.atan2(rival.x - site.entry.x, rival.z - site.entry.z));
      expect(delhiVisible(player, site.peek, buildings, [], true)).toBe(false);
    } else {
      expect(walls.some(w => tankPositionBlocked(rival, [w], 3.1)
        && segmentObstacleIntersection(player, rival, w))).toBe(true);
      const peek = { x: rival.x, z: rival.z - 9 * Math.cos(rival.yaw) };
      expect(delhiRoute(rival, peek, buildings)).toHaveLength(2);
    }
    spawns.add(rival.x + ':' + rival.z);
  }
  expect(spawns.size).toBeGreaterThan(10);
});
