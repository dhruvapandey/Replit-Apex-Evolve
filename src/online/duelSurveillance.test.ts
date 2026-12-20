import { expect, it } from 'vitest';
import { DELHI_HIDEOUTS, hideoutPoint } from '../game/delhiHideouts';
import { createDelhiBot } from './delhiBot';
import { emptyOnlineInput, ONLINE_TICK_RATE } from './protocol';
import { OnlineSimulation } from './simulation';
import { ALARM_SECONDS, createStealthDirector } from './stealth';
import { LOST_SECONDS } from './surveillance';

const dt = 1 / ONLINE_TICK_RATE;

function duel(infantry: boolean, online = false) {
  const game = new OnlineSimulation('DUEL01', 'delhi', false, infantry, online ? undefined : 1);
  const { state } = game;
  if (!online) state.duelRole = 'marksman';
  game.join('p1', 'You');
  game.join('p2', 'Sentinel');
  game.setReady('p1', true);
  game.setReady('p2', true);
  const director = createStealthDirector();
  director.deploy(state);
  game.step(3);
  state.cars = [];
  const [player, rival] = state.players;
  Object.assign(rival, { x: 0, z: 0, yaw: 0 });
  return { game, state, director, player };
}

it.each([true, false])('dispatches the lone rival to the drone fix, not the hidden player (infantry: %s)', infantry => {
  const { state, player, director } = duel(infantry);
  const think = createDelhiBot('p2', undefined, director);
  expect(state.drones).toHaveLength(4);
  const scout = state.drones![3];
  Object.assign(scout, { x: 35, z: 12, yaw: 0 });
  Object.assign(player, { x: 35, z: 0 });
  director.update(state, dt);
  expect(state.guardSight).toBe(false);
  expect(state.alarm).toBe(ALARM_SECONDS);
  expect(state.hunters).toEqual(['p2']);

  // Break contact and move across the bridge. Even an updated GPS dot
  // must not send the rival to the opposite bank.
  state.drones = [];
  player.x = -35;
  state.time += dt;
  state.radar = { time: state.time, p1: { x: -35, z: 0 }, p2: { x: 0, z: 0 } };
  director.update(state, dt);
  expect(state.huntReport).toMatchObject({ x: 35, z: 0 });
  expect(think(state).moveX).toBeGreaterThan(0);
  state.time += LOST_SECONDS;
  director.update(state, LOST_SECONDS);
  expect(state.hunters).toEqual([]);
  expect(state.huntReport).toBeUndefined();
});

it('keeps the duel quiet in roof shadow and sounds the alarm under a skylight', () => {
  const { state, player, director } = duel(true);
  const room = DELHI_HIDEOUTS[0];
  const opening = hideoutPoint(room, 0, 1.25);
  Object.assign(state.drones![2], opening);
  Object.assign(player, room.pocket);
  director.update(state, dt);
  expect(state.alarm).toBe(0);
  Object.assign(player, opening);
  director.update(state, dt);
  expect(state.alarm).toBe(ALARM_SECONDS);
  expect(state.drones![2].tracking).toBe(true);
});

it.each(['bazooka', 'cannon'] as const)('shoots down a duel drone with the %s without ending the match', weapon => {
  const { game, state, player } = duel(weapon === 'bazooka');
  const drone = state.drones![2];
  Object.assign(player, { x: -80, z: 26, yaw: 0 });
  Object.assign(drone, { x: -80, z: 6 });
  const pitch = Math.atan2(drone.y - (player.infantry ? 1.65 : 1.12), player.z - drone.z);
  game.setInput('p1', { ...emptyOnlineInput(1), weapon, pitch, fire: true });
  game.step(0.5);
  expect(state.drones).toHaveLength(3);
  expect(state.drones).not.toContain(drone);
  expect(state.phase).toBe('playing');
});

it('keeps human-versus-human rooms free of surveillance', () => {
  const { state, director, player } = duel(true, true);
  Object.assign(player, { x: 0, z: -5 });
  director.update(state, dt);
  expect(state.drones).toBeUndefined();
  expect(state.alarm).toBeUndefined();
});
