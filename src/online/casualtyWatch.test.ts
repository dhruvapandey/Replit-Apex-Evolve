import { expect, it } from 'vitest';
import { DELHI_HIDEOUTS, hideoutPoint } from '../game/delhiHideouts';
import { createDelhiBot } from './delhiBot';
import { emptyOnlineInput, ONLINE_TICK_RATE, SQUAD_IDS } from './protocol';
import { OnlineSimulation } from './simulation';

const site = DELHI_HIDEOUTS[0];
const tick = 1 / ONLINE_TICK_RATE;
function ambush() {
  const game = new OnlineSimulation('CAMP01', 'delhi', true, true);
  for (const id of SQUAD_IDS) {
    game.join(id, id);
    game.setReady(id, true);
  }
  game.step(3);
  const [player, , scout, flanker] = game.state.players;
  Object.assign(player, site.pocket);
  Object.assign(scout, site.entry, { lives: 0 });
  game.state.radar!.p1 = { ...site.pocket };
  const think = createDelhiBot('p4');
  function step() {
    game.setInput('p4', think(game.state));
    game.step(tick);
  }
  return { game, player, scout, flanker, step, think };
}

it.each([true, false])('Flanker from spawn investigates the Scout; escaping through the side: %s', escape => {
  const { game, player, flanker, step } = ambush();
  for (let i = 0; i < 35 * ONLINE_TICK_RATE && flanker.frag; i++) step();
  expect(game.state.projectiles[0]?.kind).toBe('frag');
  expect(player.lives).toBe(100);
  for (let i = 0; i < 3 * ONLINE_TICK_RATE; i++) {
    if (escape && i < 40) game.setInput('p1', {
      ...emptyOnlineInput(i + 1), weapon: 'rifle', sprint: true, moveX: i < 5 ? 0 : 1, moveZ: i < 5 ? 1 : 0,
    });
    step();
  }
  expect(player.lives).toBe(escape ? 100 : 0);
  expect(flanker.frag).toBe(0);
});

it.each(['wall', 'smoke', 'blind', 'stale', 'no casualty', 'clear'])('requires a visible body and fresh contact: %s', scenario => {
  const { game, player, scout, flanker, think } = ambush();
  Object.assign(flanker, hideoutPoint(site, -1.4, 16), { yaw: Math.PI });
  const { state } = game;
  if (scenario === 'wall') Object.assign(scout, site.pocket);
  if (scenario === 'smoke') state.smokes.push({ ...site.entry, id: 1, y: 0, radius: 3, life: 8 });
  if (scenario === 'blind') flanker.blind = 2;
  if (scenario === 'stale') state.radar!.time -= 5;
  if (scenario === 'no casualty') scout.lives = 55;
  // Move *behind* cover after the sweep. A throw should still land on the old dot.
  Object.assign(player, hideoutPoint(site, -2.9, -1.5));
  let throws = 0;
  for (let i = 0; i < 3 * ONLINE_TICK_RATE; i++) {
    const input = think(state);
    if (input.flash || input.frag) {
      expect(input.aimDistance).toBeCloseTo(16);
      throws++;
    }
    state.time += tick;
    flanker.yaw = input.yaw;
  }
  expect(throws).toBe(scenario === 'clear' ? 1 : 0);
});

it('flashes a visible contact before following up with the rifle', () => {
  const { game, player, flanker, step } = ambush();
  Object.assign(flanker, hideoutPoint(site, 1.4, 16), { yaw: Math.PI });
  Object.assign(player, site.peek, { invulnerable: 10 });
  for (let i = 0; i < 5 * ONLINE_TICK_RATE; i++) step();
  const shots = game.state.events.filter(e => e.kind === 'shot');
  expect(shots[0]?.weapon).toBe('flash');
  expect(shots.some(e => e.weapon === 'rifle')).toBe(true);
  expect(flanker.flash).toBe(1);
});
