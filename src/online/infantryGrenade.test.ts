import { expect, it } from 'vitest';
import { DELHI_HIDEOUTS, HIDEOUT_ROOF, hideoutPoint } from '../game/delhiHideouts';
import { grenadeCanReach, incomingFlashSeconds } from './infantryGrenade';
import { emptyOnlineInput, SQUAD_IDS } from './protocol';
import { OnlineSimulation } from './simulation';

const site = DELHI_HIDEOUTS[0];
const rifle = { ...emptyOnlineInput(1), weapon: 'rifle' as const, yaw: Math.PI };
const flash = { ...rifle, flash: true, aimDistance: 16 };
function deploy(squad = true) {
  const game = new OnlineSimulation('GULLY1', 'delhi', squad, true);
  for (const id of squad ? SQUAD_IDS : SQUAD_IDS.slice(0, 2)) {
    game.join(id, id);
    game.setReady(id, true);
  }
  game.step(3);
  const [player, bot, friend] = game.state.players;
  Object.assign(player, site.pocket);
  Object.assign(bot, hideoutPoint(site, -1.4, 16));
  return { game, player, bot, friend };
}

it.each([true, false])('never equips or launches explosive grenades even on legacy input (squad: %s)', squad => {
  const { game, player } = deploy(squad);
  for (const member of game.state.players) {
    expect(member).not.toHaveProperty('frag');
    expect(member).toMatchObject({ smoke: 2, flash: 2 });
    game.setInput(member.id, { ...rifle, frag: true, aimDistance: 16 });
  }
  game.step(0.1);
  expect(game.state.projectiles).toHaveLength(0);
  game.step(5);
  expect(game.state.events.some(e => e.kind === 'blast' || e.kind === 'hurt')).toBe(false);
  expect(player.lives).toBe(100);
});

it('a high lob to a concealed target bursts above the roof without blinding the player', () => {
  const { game, player, bot } = deploy();
  expect(grenadeCanReach(bot, player, game.state.buildings)).toBe(false);
  game.setInput('p2', flash);
  game.step(2);
  const burst = game.state.events.find(e => e.kind === 'flash')!;
  expect(burst.y).toBeGreaterThan(HIDEOUT_ROOF.top);
  expect(player.blind).toBe(0);
});

it('predicts a high throw through an open roof shaft, not the adjacent solid panel', () => {
  const { game, player, bot } = deploy();
  Object.assign(player, hideoutPoint(site, 0, -1));
  Object.assign(bot, hideoutPoint(site, 0, 16));
  expect(grenadeCanReach(bot, player, game.state.buildings)).toBe(true);
  game.setInput('p2', { ...flash, aimDistance: 17 });
  game.step(2);
  const burst = game.state.events.find(e => e.kind === 'flash')!;
  expect(burst.y).toBeLessThan(1);
  expect(player.blind).toBeGreaterThan(0);
});

it('throws a flash through an open doorway, warns on approach and blinds without dealing damage', () => {
  const { game, player, bot, friend } = deploy();
  Object.assign(player, site.peek);
  Object.assign(bot, hideoutPoint(site, 1.4, 16));
  Object.assign(friend, site.pocket);
  expect(grenadeCanReach(bot, player, game.state.buildings)).toBe(true);
  expect(game.setInput('p2', flash)).toBe(true);
  game.step(0.1);
  expect(bot.flash).toBe(1);
  expect(bot.infantry!.rifle).toBe(30);
  expect(incomingFlashSeconds(game.state.projectiles, player)).toBeGreaterThan(1);
  expect(incomingFlashSeconds(game.state.projectiles, bot)).toBeUndefined();
  game.step(1.7);
  expect(player.blind).toBeGreaterThan(4);
  expect(friend.blind).toBe(0);
  game.step(5);
  expect(player.lives).toBe(100);
  expect(game.state.events.some(e => e.kind === 'blast' || e.kind === 'hurt')).toBe(false);
});

it.each(['smoke', 'flash'] as const)('a direct %s hit cannot hurt the player', kind => {
  const { game, player, bot } = deploy();
  Object.assign(bot, { x: -80, z: 0 });
  Object.assign(player, { x: -80, z: 22 });
  game.setInput('p2', { ...rifle, [kind]: true });
  game.step(1.5);
  expect(kind === 'smoke' ? player.smoked : player.blind).toBeGreaterThan(0);
  game.step(6);
  expect(player.lives).toBe(100);
  expect(game.state.events.some(e => e.kind === 'blast' || e.kind === 'hurt')).toBe(false);
});

it('stops a low flash and its effect at the outside face of a wall', () => {
  const { game, player, bot } = deploy();
  Object.assign(bot, hideoutPoint(site, -1.4, 3.4));
  expect(grenadeCanReach(bot, hideoutPoint(site, -1.4, -2.1), game.state.buildings)).toBe(false);
  game.setInput('p2', { ...flash, aimDistance: 5.5 });
  game.step(3);
  const event = game.state.events.find(e => e.kind === 'flash');
  expect(event!.z).toBeLessThan(site.z - 3);
  expect(player.blind).toBe(0);
});

it('refuses a throw across a tower; even a forced flash bursts outside', () => {
  const { game, player, bot } = deploy();
  Object.assign(bot, { x: -87.5, z: 66.1 });
  Object.assign(player, { x: -87.5, z: 82.1 });
  expect(grenadeCanReach(bot, player, game.state.buildings)).toBe(false);
  game.setInput('p2', flash);
  game.step(3);
  const event = game.state.events.find(e => e.kind === 'flash')!;
  expect(event.z).toBeLessThan(76.5);
  expect(player.blind).toBe(0);
  expect(game.state.projectiles).toHaveLength(0);
});

it('keeps fixed distance throws for duelists', () => {
  const duel = deploy(false);
  duel.game.setInput('p2', { ...flash, aimDistance: 5 });
  duel.game.step(2);
  const event = duel.game.state.events.find(e => e.kind === 'flash');
  expect(event!.z - duel.bot.z).toBeGreaterThan(20);
});
