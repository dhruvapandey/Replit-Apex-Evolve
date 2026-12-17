import { expect, it } from 'vitest';
import { DELHI_HIDEOUTS, hideoutPoint } from '../game/delhiHideouts';
import { grenadeCanReach, grenadeWarning } from './infantryGrenade';
import { emptyOnlineInput, SQUAD_IDS } from './protocol';
import { OnlineSimulation } from './simulation';

const site = DELHI_HIDEOUTS[0];
const rifle = { ...emptyOnlineInput(1), weapon: 'rifle' as const, yaw: Math.PI };
const frag = { ...rifle, frag: true, aimDistance: 16 };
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

it('lobs over a gully wall, warns on approach, and only hurts the exposed human after the fuse', () => {
  const { game, player, bot, friend } = deploy();
  Object.assign(friend, site.peek);
  expect(grenadeCanReach(bot, player, game.state.buildings)).toBe(true);
  expect(game.setInput('p2', frag)).toBe(true);
  game.step(0.1);
  expect(bot.frag).toBe(0);
  expect(bot.infantry!.rifle).toBe(30);
  const warning = grenadeWarning(game.state.projectiles, player);
  expect(warning?.kind).toBe('frag');
  expect(warning!.seconds).toBeGreaterThan(2);
  expect(grenadeWarning(game.state.projectiles, bot)).toBeUndefined();
  game.step(1.55);
  const [grenade] = game.state.projectiles;
  expect(grenade.landed).toBe(true);
  expect(grenade.z).toBeCloseTo(site.pocket.z, 1);
  expect(player.lives).toBe(100);
  game.step(1);
  expect(player.lives).toBe(0);
  expect(friend.lives).toBe(55);
  expect(game.state.events.filter(e => e.kind === 'blast')).toHaveLength(1);
  for (const id of SQUAD_IDS) game.requestRematch(id);
  expect(game.state.players[1].frag).toBe(1);
});

it('commits to the throw point, so the player can sprint through the side exit to escape', () => {
  const { game, player } = deploy();
  Object.assign(player, hideoutPoint(site, -1.4, -1.5));
  game.setInput('p2', { ...frag, aimDistance: 17.5 });
  game.step(0.4);
  for (let seq = 1; seq <= 5; seq++) {
    game.setInput('p1', { ...rifle, seq, moveX: 1, sprint: true });
    game.step(0.2);
  }
  game.step(1.4);
  expect(game.state.events.some(e => e.kind === 'blast')).toBe(true);
  expect(player.lives).toBe(100);
  game.setInput('p2', { ...rifle, seq: 2 });
  game.setInput('p2', { ...frag, seq: 3 });
  game.step(0.1);
  expect(game.state.projectiles).toHaveLength(0);
});

it('reduces damage away from the center of a blast', () => {
  const { game, player } = deploy();
  Object.assign(player, hideoutPoint(site, 3.1, 0));
  game.setInput('p2', frag);
  game.step(3);
  expect(player.lives).toBeCloseTo(40, 0);
});

it.each(['flash', 'frag'] as const)('stops a low %s and its effect at the outside face of a wall', kind => {
  const { game, player, bot } = deploy();
  Object.assign(bot, hideoutPoint(site, -1.4, 3.4));
  expect(grenadeCanReach(bot, hideoutPoint(site, -1.4, -2.1), game.state.buildings)).toBe(false);
  game.setInput('p2', { ...rifle, [kind]: true, aimDistance: 5.5 });
  game.step(3);
  const event = game.state.events.find(e => e.kind === (kind === 'frag' ? 'blast' : 'flash'));
  expect(event!.z).toBeLessThan(site.z - 3);
  expect(player.blind).toBe(0);
  expect(player.lives).toBe(100);
});

it('refuses a throw across a tower; even a forced throw drops and detonates outside', () => {
  const { game, player, bot } = deploy();
  Object.assign(bot, { x: -87.5, z: 66.1 });
  Object.assign(player, { x: -87.5, z: 82.1 });
  expect(grenadeCanReach(bot, player, game.state.buildings)).toBe(false);
  game.setInput('p2', frag);
  game.step(3);
  const blast = game.state.events.find(e => e.kind === 'blast')!;
  expect(blast.z).toBeLessThan(76.5);
  expect(blast.y).toBeLessThan(0.1);
  expect(player.lives).toBe(100);
  expect(game.state.projectiles).toHaveLength(0);
});

it('permits aimed flash throws only for the local squad, never equips humans or duelists with frags', () => {
  const { game, player, bot } = deploy();
  expect(game.setInput('p1', frag)).toBe(false);
  expect(game.setInput('p2', { ...frag, aimDistance: 30 })).toBe(false);
  game.setInput('p2', { ...rifle, flash: true, aimDistance: 16 });
  game.step(0.2);
  expect(grenadeWarning(game.state.projectiles, player)?.kind).toBe('flash');
  game.step(1.6);
  expect(player.blind).toBeGreaterThan(4);
  expect(bot.frag).toBe(1);
  const duel = deploy(false);
  expect(duel.bot.frag).toBeUndefined();
  expect(duel.game.setInput('p2', frag)).toBe(false);
  duel.game.setInput('p2', { ...rifle, flash: true, aimDistance: 5 });
  duel.game.step(2);
  const event = duel.game.state.events.find(e => e.kind === 'flash');
  expect(event!.z - duel.bot.z).toBeGreaterThan(20);
});
