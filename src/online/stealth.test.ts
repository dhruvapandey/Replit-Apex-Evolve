import { expect, it } from 'vitest';
import { DELHI_HIDEOUTS, hideoutPoint } from '../game/delhiHideouts';
import { createDelhiBot } from './delhiBot';
import { delhiRoute, infantryLaneClear } from './delhiNavigation';
import { casualtyWatch } from './infantryTactics';
import { emptyOnlineInput, ONLINE_TICK_RATE, type OnlineSnapshot } from './protocol';
import { OnlineSimulation } from './simulation';
import { ALARM_SECONDS, canSpot, createStealthDirector, sightCone, sightFan } from './stealth';
import { createStreetCars } from './trafficPhysics';

const dt = 1 / ONLINE_TICK_RATE;

function scene(infantry = true) {
  const game = new OnlineSimulation('WATCH', 'delhi', true, infantry);
  for (const id of ['p1', 'p2', 'p3'] as const) game.join(id, id);
  const { state } = game;
  Object.assign(state, { operation: true, phase: 'playing', hunters: [] });
  const [player, guard, fallen] = state.players;
  Object.assign(player, { x: -75, z: 0 });
  Object.assign(guard, { x: -80, z: 26, yaw: 0 });
  Object.assign(fallen, { x: -80, z: 10, lives: 0 });
  const director = createStealthDirector();
  director.deploy(state);
  return { state, guard, fallen, player, director };
}

function centerRay(state: OnlineSnapshot) {
  const guard = state.players[1];
  return sightFan(guard, state).find(p => p.x === guard.x && p.z < guard.z)?.z;
}

it.each(['behind', 'far', 'carrying', 'blind', 'smoked', 'wall', 'cloud', 'car'])(
  'no city alert for a casualty outside actual sight: %s', reason => {
    const { state, guard, fallen, director, player } = scene();
    // Keep the player out of the guard's cone to isolate discovery of a body.
    Object.assign(player, DELHI_HIDEOUTS[11].pocket);
    expect(canSpot(guard, fallen, state)).toBe(true);
    if (reason === 'behind') fallen.z = 27;
    if (reason === 'far') fallen.z = -90;
    if (reason === 'carrying') state.carrying = fallen.id;
    if (reason === 'blind') guard.blind = 3;
    if (reason === 'smoked') guard.smoked = 5;
    if (reason === 'wall') {
      const site = DELHI_HIDEOUTS[0];
      Object.assign(guard, hideoutPoint(site, -1.4, 15), { yaw: Math.PI });
      Object.assign(fallen, site.pocket);
    }
    if (reason === 'cloud') state.smokes = [{ id: 3, x: -80, z: 16, radius: 3, life: 8, y: 0 }];
    if (reason === 'car') state.cars = [{ ...createStreetCars('parked')[0], x: -80, z: 16, yaw: 0 }];
    expect(canSpot(guard, fallen, state)).toBe(false);
    if (reason === 'cloud') expect(centerRay(state)).toBeCloseTo(19);
    if (reason === 'car') expect(centerRay(state)).toBeGreaterThan(16);
    if (reason === 'blind' || reason === 'smoked') expect(sightFan(guard, state)).toEqual([]);
    director.update(state, dt);
    expect(state.alarm).toBe(0);
  });

it.each([true, false])('alerts once on a visible casualty and resets per deployment (infantry: %s)', infantry => {
  const { state, guard, director } = scene(infantry);
  expect(centerRay(state)).toBeCloseTo(guard.z - sightCone(guard, state).range);
  director.update(state, dt);
  expect(state.alarm).toBe(ALARM_SECONDS);
  director.update(state, 3);
  expect(state.alarm).toBe(ALARM_SECONDS - 3);
  director.update(state, ALARM_SECONDS);
  expect(state.alarm).toBe(0);
  director.deploy(state);
  director.update(state, dt);
  expect(state.alarm).toBe(ALARM_SECONDS);
});

it('counts down exactly ten seconds without extending or queuing reports from the same alert', () => {
  const { state, director, guard, fallen } = scene();
  const report = (id: 'p4' | 'p5' | 'p6', z: number) => {
    const casualty = { ...fallen, id, z };
    expect(canSpot(guard, casualty, state)).toBe(true);
    state.players.push(casualty);
  };
  director.update(state, dt);
  expect(state.alarm).toBe(10);
  for (let tick = 1; tick <= 10 * ONLINE_TICK_RATE; tick++) {
    if (tick === 6 * ONLINE_TICK_RATE) report('p4', 11);
    if (tick === 10 * ONLINE_TICK_RATE) report('p5', 12);
    director.update(state, dt);
    if (tick === 10 * ONLINE_TICK_RATE - 1) expect(state.alarm).toBeCloseTo(dt);
    if (tick % ONLINE_TICK_RATE === 0) expect(state.alarm).toBe(10 - tick / ONLINE_TICK_RATE);
  }
  director.update(state, dt);
  expect(state.alarm).toBe(0);
  report('p6', 13);
  director.update(state, dt);
  expect(state.alarm).toBe(10);
});

it('uses a fixed shot cue in earshot only, never a live tracking feed', () => {
  const { state, guard, director } = scene();
  const shot = { id: 1, kind: 'shot', weapon: 'rifle', owner: 'p1', x: -80, y: 1, z: 0 } as const;
  state.events.push({ ...shot, suppressed: true });
  director.update(state, dt);
  expect(director.heard(guard.id, state.time)).toBeUndefined();
  state.events.push({ ...shot, id: 2 });
  director.update(state, dt);
  expect(director.heard(guard.id, state.time)).toEqual({ x: -80, z: 0, time: state.time });
  state.time += 5;
  director.update(state, dt);
  expect(director.heard(guard.id, state.time)).toBeUndefined();
  state.events.push({ ...shot, id: 3, z: 21, suppressed: true });
  director.update(state, dt);
  expect(director.heard(guard.id, state.time)?.z).toBe(21);
});

function droneLock(state: OnlineSnapshot, x: number, z: number) {
  state.huntReport = { x, z, time: state.time };
  state.drones = [{ id: 0, mode: 'patrol', x, z, y: 28, yaw: 0, range: 42, halfAngle: 0.7,
    hp: 40, tracking: true, contact: state.huntReport }];
}

it('keeps guards at home on alarm, pursues only on assignment and gives up when released', () => {
  const { state, guard, fallen, player, director } = scene();
  Object.assign(guard, { x: 0, z: 0, yaw: 0 });
  Object.assign(player, { x: 50, z: 33 });
  fallen.lives = 55;
  const think = createDelhiBot(guard.id, undefined, director);
  expect(think(state)).toMatchObject({ moveX: 0, moveZ: 0, fire: false });
  state.alarm = ALARM_SECONDS;
  expect(think(state)).toMatchObject({ moveX: 0, moveZ: 0, fire: false });
  droneLock(state, 26, 0);
  expect(think(state)).toMatchObject({ moveX: 0, moveZ: 0, fire: false });
  state.hunters = [guard.id];
  const pursuit = think(state);
  expect(pursuit.moveX).toBeGreaterThan(0);
  expect(pursuit.fire).toBe(false);
  expect(pursuit.sprint).toBe(true);
  Object.assign(guard, { x: 17 });
  state.hunters = [];
  expect(think(state).moveX).toBeLessThan(0);
});

it.each([true, false])('never steers by hidden movement or radar, even on alarm (infantry: %s)', infantry => {
  function actions(playerX: number, assigned: boolean) {
    const { state, guard, fallen, player, director } = scene(infantry);
    // Use the mortar specialist: it previously had a private radar feed.
    Object.assign(guard, { id: 'p6', name: 'Gunner', x: 0, z: 0, yaw: 0 });
    fallen.lives = 55;
    Object.assign(player, { x: playerX, z: 0 });
    state.radar = { p1: { x: playerX, z: 0 }, p2: { x: 0, z: 0 }, time: 0 };
    state.alarm = ALARM_SECONDS;
    droneLock(state, -80, 0);
    state.drones![0].tracking = false;
    if (assigned) state.hunters = [guard.id];
    const think = createDelhiBot(guard.id, undefined, director);
    const before = think(state);
    state.time += 7;
    state.radar.time = state.time;
    return [before, think(state)];
  }
  for (const assigned of [false, true]) {
    const east = actions(89, assigned);
    expect(actions(-112, assigned)).toEqual(east);
    if (assigned) expect(east[0].moveX).toBeLessThan(0);
  }
});

it('keeps fighting rather than holding another flash while the team cooldown is active', () => {
  const { state, guard, director } = scene();
  Object.assign(guard, { id: 'p6', name: 'Gunner' });
  state.alarm = ALARM_SECONDS;
  state.alarmFlashUsed = true;
  const think = createDelhiBot(guard.id, undefined, director);
  let shots = 0;
  for (let i = 0; i < 3 * ONLINE_TICK_RATE; i++) {
    const action = think(state);
    if (action.fire) shots++;
    expect(action.flash).toBe(false);
    state.time += dt;
    guard.yaw = action.yaw;
  }
  expect(shots).toBeGreaterThan(0);
});

it.each([true, false])('reroutes after a lethal approach, without sharing hidden kills mid-round (infantry: %s)', infantry => {
  const { state, fallen, director } = scene(infantry);
  const start = { x: -76, z: 0 }, end = { x: 76, z: 0 };
  const route = () => delhiRoute(start, end, [], infantry, director.danger);
  Object.assign(fallen, { x: 0, z: 0 });
  state.phase = 'finished';
  director.update(state, dt);
  expect(route()).toEqual([start, end]);
  fallen.x = 90; // Moving the casualty doesn't change where the ambush occurred.
  director.deploy(state);
  expect(director.danger[0].x).toBe(0);
  const detour = route();
  expect(detour.some(step => Math.abs(step.z) >= 9)).toBe(true);
  if (infantry) detour.slice(1).forEach((step, i) => expect(infantryLaneClear(detour[i], step, [])).toBe(true));
  expect(delhiRoute(start, end, [], infantry)).toEqual([start, end]);
  for (let i = 0; i < 8; i++) director.deploy(state);
  expect(route()).toEqual([start, end]);
});

it('checks a hideout when a drone reports its entrance in a duel', () => {
  const game = new OnlineSimulation('SEARCH', 'delhi', false, true, 1);
  game.state.duelRole = 'marksman';
  for (const id of ['p1', 'p2'] as const) {
    game.join(id, id);
    game.setReady(id, true);
  }
  game.step(3);
  const { state } = game;
  const [player, bot] = state.players;
  const site = DELHI_HIDEOUTS[3];
  Object.assign(player, site.pocket);
  Object.assign(bot, { x: -120, z: -42, yaw: 0, name: 'Sentinel' });
  state.hunters = ['p2'];
  state.huntReport = { ...site.entry, time: state.time };
  const think = createDelhiBot('p2');
  expect(canSpot(bot, player, state)).toBe(false);
  for (let i = 0; i < 12 * ONLINE_TICK_RATE; i++) {
    const input = think(state);
    game.setInput('p2', input);
    game.step(dt);
    if (player.lives < 100) break;
  }
  expect(player.lives).toBeLessThan(100);
});

it('splits drone responders onto different approaches to the same contact after the siren stops', () => {
  const { state, player, guard, fallen } = scene();
  Object.assign(guard, { x: -26, z: 0, yaw: 0 });
  Object.assign(fallen, { x: -26, z: 0, yaw: 0, lives: 55 });
  Object.assign(player, { x: 26, z: 0 });
  droneLock(state, player.x, player.z);
  state.hunters = [guard.id, fallen.id];
  const left = createDelhiBot(guard.id)(state);
  const right = createDelhiBot(fallen.id)(state);
  expect(left.moveX).toBeGreaterThan(0);
  expect(right.moveX).toBeGreaterThan(0);
  expect(Math.abs(left.moveZ - right.moveZ)).toBeGreaterThan(0.01);
});

it.each([true, false])('checks a learned ambush only with a cue and a clear throw (doorway %s)', doorway => {
  const { state, guard, player, fallen } = scene();
  const court = DELHI_HIDEOUTS[0];
  Object.assign(guard, hideoutPoint(court, doorway ? 1.4 : -3, 16), { yaw: Math.PI });
  Object.assign(player, hideoutPoint(court, -3, 0));
  fallen.lives = 55;
  expect(canSpot(guard, player, state)).toBe(false);
  const watch = casualtyWatch(0.5, [{ ...court.entry, radius: 12, weight: 5 }]);
  const fix = { ...(doorway ? court.peek : hideoutPoint(court, -3, 0)), time: 0 };
  expect(watch(guard, state, emptyOnlineInput(), undefined, false, dt)).toBe(false);
  watch(guard, state, emptyOnlineInput(), fix, false, dt);
  state.time += 0.5;
  const action = emptyOnlineInput();
  watch(guard, state, action, fix, false, dt);
  expect(action.flash).toBe(doorway);
  if (doorway) expect(action.aimDistance).toBeCloseTo(16);
});
