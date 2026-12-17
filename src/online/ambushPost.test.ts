import { expect, it } from 'vitest';
import { DELHI_HIDEOUTS } from '../game/delhiHideouts';
import { createDelhiBot } from './delhiBot';
import { delhiVisible } from './delhiNavigation';
import { createDelhiSquad, DELHI_SQUAD } from './delhiSquad';
import { ONLINE_TICK_RATE, SQUAD_IDS } from './protocol';
import { OnlineSimulation } from './simulation';

// Leave the hunter alive but stationary so only this guard can fire.
function post(id: 'p2' | 'p6', ambush?: number) {
  const game = new OnlineSimulation('POST01', 'delhi', true, true);
  for (const seat of SQUAD_IDS) {
    game.join(seat, seat);
    game.setReady(seat, true);
  }
  game.step(3);
  const { state } = game;
  const player = state.players[0];
  player.invulnerable = 90;
  const guard = state.players.find(p => p.id === id)!;
  const index = DELHI_SQUAD.findIndex(role => role.id === id);
  const genome = createDelhiSquad(state.code, true).genomes[index];
  if (ambush !== undefined) genome.ambush = ambush;
  const think = createDelhiBot(id, genome);
  function tick() {
    game.setInput(id, think(state));
    game.step(1 / ONLINE_TICK_RATE);
  }
  return { player, guard, state, tick };
}

it('waits out of view, fires from the doorway, then breaks sight before peeking again', () => {
  const { player, guard, state, tick } = post('p2');
  const site = DELHI_HIDEOUTS[13];
  const lane = { x: 80, z: 10 };
  const visible = () => delhiVisible(guard, lane, state.buildings, [], true);
  const inside = () => Math.hypot(guard.x - site.x, guard.z - site.z) < 2.7;
  for (let i = 0; i < 6 * ONLINE_TICK_RATE; i++) tick();
  expect(inside()).toBe(true);
  expect(visible()).toBe(false);
  expect(guard.infantry!.rifle).toBe(30);

  Object.assign(player, lane);
  Object.assign(state.radar!, { p1: lane, time: state.time });
  let shot = false, tucked = false, repeated = false;
  for (let i = 0; i < 20 * ONLINE_TICK_RATE && !repeated; i++) {
    const ammo = guard.infantry!.rifle;
    tick();
    if (guard.infantry!.rifle < ammo) {
      expect(visible()).toBe(true);
      expect(inside()).toBe(true);
      shot = true;
      repeated = tucked;
    }
    if (shot && !visible() && inside()) tucked = true;
  }
  expect({ shot, tucked, repeated }).toEqual({ shot: true, tucked: true, repeated: true });
});

it('lets a Gunner inherit a covered guard post without changing the founder patrol', () => {
  const site = DELHI_HIDEOUTS[20];
  function heldCover(ambush?: number) {
    const { guard, tick } = post('p6', ambush);
    let sheltered = 0;
    for (let i = 0; i < 16 * ONLINE_TICK_RATE; i++) {
      tick();
      if (Math.hypot(guard.x - site.pocket.x, guard.z - site.pocket.z) < 1.2) sheltered++;
    }
    return sheltered / ONLINE_TICK_RATE;
  }
  expect(heldCover()).toBe(0);
  expect(heldCover(0.92)).toBeGreaterThan(2);
});
