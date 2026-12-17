import { expect, it } from 'vitest';
import { DELHI_HIDEOUTS, hideoutPoint } from '../game/delhiHideouts';
import { createDelhiBot } from './delhiBot';
import { delhiVisible } from './delhiNavigation';
import { createDelhiSquad, DELHI_SQUAD } from './delhiSquad';
import { ONLINE_TICK_RATE } from './protocol';
import { OnlineSimulation } from './simulation';

function duel(role: typeof DELHI_SQUAD[number]['role'], infantry = true, power = 1) {
  const sim = new OnlineSimulation('120102', 'delhi', false, infantry);
  const { state } = sim;
  state.duelRole = role;
  state.squadPower = power;
  for (const id of ['p1', 'p2'] as const) {
    sim.join(id, id);
    sim.setReady(id, true);
  }
  sim.step(3);
  const [player, bot] = state.players;
  const genome = createDelhiSquad(state.code, infantry).genomes.find(g => g.role === role);
  const think = createDelhiBot('p2', genome);
  function step() {
    const input = think(state);
    if (!sim.setInput('p2', input)) throw new Error('invalid duel action');
    sim.step(1 / ONLINE_TICK_RATE);
    return input;
  }
  return { state, player, bot, step };
}

it.each(DELHI_SQUAD)('$name fires from a gully, takes cover, then peeks again', ({ role }) => {
  const { state, player, bot, step } = duel(role);
  const court = DELHI_HIDEOUTS[0];
  Object.assign(bot, court.peek, { yaw: 0 });
  Object.assign(player, hideoutPoint(court, 1.4, 18), { invulnerable: 15 });
  state.radar!.p1 = { x: player.x, z: player.z };
  let fired = false, sheltered = false, returned = false;
  for (let i = 0; i < 12 * ONLINE_TICK_RATE; i++) {
    const visible = delhiVisible(bot, player, state.buildings, state.smokes, true);
    const action = step();
    if (action.fire) {
      expect(visible).toBe(true);
      fired = true;
      if (sheltered) returned = true;
    }
    if (fired && !visible && action.crouch) sheltered = true;
  }
  expect(returned).toBe(true);
});

it('the Scout screens a long lane without charging through its own smoke', () => {
  const { state, player, bot, step } = duel('sprinter', false);
  let closest = Infinity, resumed = false;
  for (let i = 0; i < 60 * ONLINE_TICK_RATE && state.phase === 'playing'; i++) {
    const action = step();
    if (action.fire && bot.smoke < 2) resumed = true;
    closest = Math.min(closest, Math.hypot(bot.x - player.x, bot.z - player.z));
  }
  expect(resumed).toBe(true);
  expect(closest).toBeGreaterThan(30);
});

it('the Gunner flashes a recent hideout fix, not a hidden move since the last scan', () => {
  const { state, player, bot, step } = duel('artillery');
  const court = DELHI_HIDEOUTS[0];
  Object.assign(bot, hideoutPoint(court, -1.4, 16), { yaw: Math.PI });
  Object.assign(player, hideoutPoint(court, -2.9, -1.5));
  state.radar!.p1 = { ...court.pocket };
  expect(delhiVisible(bot, player, state.buildings, [], true)).toBe(false);
  expect(step()).toMatchObject({ aimDistance: 16, flash: true, fire: false });
});

it('higher power reduces the same specialist’s delay before firing', () => {
  const firstShot = (power: number) => {
    const { bot, player, step } = duel('marksman', true, power);
    Object.assign(bot, { x: -80, z: 0, yaw: Math.PI });
    Object.assign(player, { x: -80, z: 22 });
    for (let i = 0; i < 4 * ONLINE_TICK_RATE; i++) if (step().fire) return i;
    throw new Error('expected a shot');
  };
  expect(firstShot(1.25)).toBeLessThan(firstShot(0.8));
});
