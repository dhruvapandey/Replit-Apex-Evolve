import { expect, it } from 'vitest';
import { DELHI_HIDEOUTS, hideoutPoint } from '../game/delhiHideouts';
import { createDelhiBot } from './delhiBot';
import { delhiVisible } from './delhiNavigation';
import { INFANTRY } from './infantry';
import { ONLINE_TICK_RATE, SQUAD_IDS } from './protocol';
import { OnlineSimulation } from './simulation';

function fight(id: 'p2' | 'p3' | 'p6' = 'p2') {
  const squad = id !== 'p2';
  const sim = new OnlineSimulation('AMMO01', 'delhi', squad, true);
  for (const seat of squad ? SQUAD_IDS : SQUAD_IDS.slice(0, 2)) {
    sim.join(seat, seat);
    sim.setReady(seat, true);
  }
  sim.step(3);
  const { state } = sim;
  const player = state.players[0];
  const bot = state.players.find(p => p.id === id)!;
  const kit = bot.infantry!;
  Object.assign(kit, { rifle: 0, rifleReserve: 0, pistol: 0, pistolReserve: 0 });
  const think = createDelhiBot(id);
  const step = () => {
    const input = think(state);
    sim.setInput(bot.id, input);
    sim.step(1 / ONLINE_TICK_RATE);
    return input;
  };
  return { state, player, bot, step };
}

it('reloads the active firearm while hidden and spends the last partial reserve', () => {
  for (const weapon of ['rifle', 'pistol'] as const) {
    const { bot, step } = fight('p6');
    Object.assign(bot.infantry!, { [weapon]: 2, [weapon + 'Reserve']: 3 });
    expect(step()).toMatchObject({ weapon, reload: true });
    for (let i = 0; i < 3 * ONLINE_TICK_RATE; i++) step();
    expect(bot.infantry).toMatchObject({ [weapon]: 5, [weapon + 'Reserve']: 0 });
    expect(step().reload).not.toBe(true);
  }
});

it('fires the last pistol round, closes the distance, then finishes a duel with the knife', () => {
  const { state, bot, player, step } = fight();
  Object.assign(player, { x: bot.x, z: bot.z + 10 });
  bot.infantry!.pistol = 1;
  expect(step().weapon).toBe('pistol');
  for (let i = 0; i < 8 * ONLINE_TICK_RATE && player.lives; i++) step();
  expect(state.events.filter(e => e.kind === 'shot').map(e => e.weapon)).toEqual(['pistol', 'knife', 'knife']);
  expect(state.winner).toBe(bot.id);
});

it('routes a dry Scout through the opening instead of slashing through a thin wall', () => {
  const { state, bot, player, step } = fight('p3');
  const court = DELHI_HIDEOUTS[0];
  Object.assign(player, hideoutPoint(court, -1, 2.1));
  Object.assign(bot, hideoutPoint(court, -1, 3.6));
  state.radar!.p1 = { x: player.x, z: player.z };
  expect(Math.hypot(bot.x - player.x, bot.z - player.z)).toBeLessThan(INFANTRY.knife.range);
  expect(delhiVisible(bot, player, state.buildings, [], true)).toBe(false);
  for (let i = 0; i < 8 * ONLINE_TICK_RATE && player.lives; i++) {
    const visible = delhiVisible(bot, player, state.buildings, [], true);
    const action = step();
    if (action.fire) expect(visible).toBe(true);
  }
  expect(player.lives).toBe(0);
});

it('keeps a dry guard on post until the player comes near', () => {
  const { bot, player, step } = fight('p6');
  const home = { x: bot.x, z: bot.z };
  Object.assign(player, { x: home.x, z: home.z - 28 });
  for (let i = 0; i < 5 * ONLINE_TICK_RATE; i++) step();
  expect(bot).toMatchObject({ ...home, weapon: 'knife' });
  Object.assign(player, { x: home.x, z: home.z - 8 });
  for (let i = 0; i < 5 * ONLINE_TICK_RATE && player.lives; i++) step();
  expect(player.lives).toBe(0);
});

it('rejects a detour outside the guard sector even for a nearby radar ping', () => {
  const { state, bot, player, step } = fight('p6');
  const home = { x: -37, z: -124 };
  Object.assign(bot, home);
  Object.assign(player, { x: -41, z: -132 });
  state.radar!.p1 = { x: player.x, z: player.z };
  for (let i = 0; i < 5 * ONLINE_TICK_RATE; i++) step();
  expect(bot).toMatchObject(home);
  expect(player.lives).toBe(100);
});
