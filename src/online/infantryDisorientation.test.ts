import { expect, it } from 'vitest';
import { DELHI_HIDEOUTS, hideoutPoint } from '../game/delhiHideouts';
import { createDelhiBot } from './delhiBot';
import { emptyOnlineInput, ONLINE_TICK_RATE, SQUAD_IDS } from './protocol';
import { OnlineSimulation } from './simulation';

const dt = 1 / ONLINE_TICK_RATE;
function deploy(squad: boolean) {
  const game = new OnlineSimulation('DAZED1', 'delhi', squad, true);
  for (const id of SQUAD_IDS.slice(0, squad ? 6 : 2)) {
    game.join(id, id);
    game.setReady(id, true);
  }
  game.step(3);
  const [player, bot] = game.state.players;
  Object.assign(player, { x: -80, z: 22, invulnerable: 30 });
  Object.assign(bot, { x: -80, z: 0 });
  const think = createDelhiBot();
  function step() {
    const input = think(game.state);
    if (!game.setInput(bot.id, input)) throw new Error('Invalid panic movement');
    game.step(dt);
    return input;
  }
  return { game, player, bot, step };
}

for (const squad of [false, true]) {
  it.each(['flash', 'smoke'] as const)('a %s hit interrupts attacks, turns the bot and wears off (squad: ' + squad + ')', kind => {
    const { game, bot, step } = deploy(squad);
    game.setInput('p1', { ...emptyOnlineInput(1), weapon: 'rifle', [kind]: true });
    for (let i = 0; i < 2 * ONLINE_TICK_RATE && !bot.blind && !bot.smoked; i++) game.step(dt);
    expect(kind === 'flash' ? bot.blind : bot.smoked).toBeGreaterThan(0);
    expect(game.snapshot().events.find(e => e.kind === kind)).toMatchObject({ owner: 'p1', affected: 1 });
    let travel = 0, turn = 0, ticks = 0;
    while ((bot.blind || bot.smoked) && ticks++ < 6 * ONLINE_TICK_RATE) {
      const { x, z, yaw } = bot;
      const input = step();
      expect(input.fire || input.smoke || input.flash || !!input.ads).toBe(false);
      travel += Math.hypot(bot.x - x, bot.z - z);
      turn += Math.atan2(Math.sin(bot.yaw - yaw), Math.cos(bot.yaw - yaw));
    }
    expect(bot.smoked + bot.blind).toBe(0);
    expect(travel).toBeGreaterThan(10);
    expect(Math.abs(turn)).toBeGreaterThan(kind === 'flash' ? 4 * Math.PI : Math.PI);
    if (kind === 'smoke') expect(game.state.smokes[0].life).toBeGreaterThan(5);
    for (let i = 0; i < 4 * ONLINE_TICK_RATE && bot.infantry!.rifle === 30; i++) step();
    expect(bot.infantry!.rifle).toBeLessThan(30);
  });
}

it('runs out of a smoke-filled pocket at every hideout rather than getting stuck at a wall', () => {
  for (const site of DELHI_HIDEOUTS) {
    const { game, player, bot, step } = deploy(true);
    Object.assign(player, { x: 0, z: 0 });
    Object.assign(bot, site.pocket);
    game.state.smokes.push({ ...site.pocket, id: 50, y: 0, radius: 8, life: 12 });
    game.step(dt);
    expect(bot.smoked).toBeGreaterThan(0);
    for (let i = 0; i < 6 * ONLINE_TICK_RATE && bot.smoked; i++) step();
    expect(bot.smoked).toBe(0);
    expect(Math.hypot(bot.x - site.x, bot.z - site.z)).toBeGreaterThan(3);
  }
});

it.each(['flash', 'smoke'] as const)('does not panic when a %s bursts on the other side of cover', kind => {
  const { game, player, bot, step } = deploy(true);
  const site = DELHI_HIDEOUTS[0];
  Object.assign(player, hideoutPoint(site, -1.4, 3.7));
  Object.assign(bot, site.pocket);
  game.setInput('p1', { ...emptyOnlineInput(1), weapon: 'rifle', yaw: Math.PI, [kind]: true });
  game.step(dt);
  const burst = game.state.events.find(event => event.kind === kind);
  expect(burst).toBeDefined();
  expect(burst?.affected).toBeUndefined();
  expect(bot.smoked + bot.blind).toBe(0);
  expect(step().sprint).toBeFalsy();
});

it.each(['flash', 'smoke'] as const)('counts only living enemies in a %s burst, never the thrower', kind => {
  const { game } = deploy(true);
  const [, , second, fallen] = game.state.players;
  Object.assign(second, { x: -78, z: 1 });
  Object.assign(fallen, { x: -82, z: 1, lives: 0 });
  game.setInput('p1', { ...emptyOnlineInput(1), weapon: 'rifle', [kind]: true });
  game.step(0.2);
  game.state.players[0].z = 4;
  game.step(2);
  expect(game.state.events.filter(e => e.kind === kind).map(e => e.affected)).toEqual([2]);
});
