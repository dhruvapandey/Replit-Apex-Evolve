import { expect, it } from 'vitest';
import { DELHI_WATER, delhiWalls } from '../game/delhi';
import { DELHI_HIDEOUTS, hideoutPoint } from '../game/delhiHideouts';
import { segmentObstacleIntersection } from '../game/physics';
import { createDelhiBot } from './delhiBot';
import { delhiRoute, delhiVisible } from './delhiNavigation';
import { INFANTRY } from './infantry';
import { ONLINE_TICK_RATE, SQUAD_IDS } from './protocol';
import { OnlineSimulation } from './simulation';

it('screens the pocket while leaving the doorway open for a peek', () => {
  for (const h of DELHI_HIDEOUTS) {
    const outside = hideoutPoint(h, 1.4, 6);
    expect(delhiVisible(outside, h.pocket, [], [], true)).toBe(false);
    expect(delhiVisible(outside, h.peek, [], [], true)).toBe(true);
    expect(delhiVisible(outside, h.pocket)).toBe(true);
  }
});

it('routes on foot to every pocket without sharing the tank graph', () => {
  const blockers = [...delhiWalls([], true), ...DELHI_WATER].map(w => ({
    minX: w.minX - INFANTRY.radius, maxX: w.maxX + INFANTRY.radius,
    minZ: w.minZ - INFANTRY.radius, maxZ: w.maxZ + INFANTRY.radius,
  }));
  const start = { x: -80, z: 34 };
  const { pocket: first } = DELHI_HIDEOUTS[0];
  const outside = hideoutPoint(DELHI_HIDEOUTS[0], 1.4, 6);
  expect(delhiRoute(outside, first)).toHaveLength(2);
  expect(delhiRoute(outside, first, [], true).length).toBeGreaterThan(2);
  for (const { pocket } of DELHI_HIDEOUTS) {
    const route = delhiRoute(start, pocket, [], true);
    expect(route[0]).toEqual(start);
    expect(route.at(-1)).toEqual(pocket);
    for (let i = 1; i < route.length; i++) {
      expect(blockers.some(w => segmentObstacleIntersection(route[i - 1], route[i], w))).toBe(false);
    }
  }
  expect(delhiRoute(outside, first)).toHaveLength(2);
});

it('lets a hunter follow a radar fix to the entrance, but only shoot with a clear sightline', () => {
  const game = new OnlineSimulation('POST01', 'delhi', true, true);
  for (const id of SQUAD_IDS) {
    game.join(id, id);
    game.setReady(id, true);
  }
  game.step(3);
  const { state } = game;
  const [player, , scout] = state.players;
  const h = DELHI_HIDEOUTS[0];
  Object.assign(player, h.pocket);
  state.radar!.p1 = { ...h.pocket };
  Object.assign(scout, hideoutPoint(h, 1.4, 8));
  const think = createDelhiBot('p3');
  let behindWall = false;
  for (let i = 0; i < ONLINE_TICK_RATE * 10 && player.lives === 100; i++) {
    const input = think(state);
    if (!delhiVisible(scout, player, state.buildings, state.smokes, true)) {
      behindWall = true;
      expect(input.fire).toBe(false);
    }
    game.setInput('p3', input);
    game.step(1 / ONLINE_TICK_RATE);
  }
  expect(behindWall).toBe(true);
  expect(player.lives).toBeLessThan(100);
});
