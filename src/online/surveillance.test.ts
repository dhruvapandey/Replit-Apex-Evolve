import { expect, it } from 'vitest';
import { DELHI_HIDEOUTS, hideoutPoint } from '../game/delhiHideouts';
import { createStealthDirector } from './stealth';
import { ONLINE_TICK_RATE } from './protocol';
import { OnlineSimulation } from './simulation';
import { operationRoster } from './squadRoles';
import { createSurveillance, droneFan, droneModel, droneSees } from './surveillance';

const dt = 1 / ONLINE_TICK_RATE;
function incident(infantry = true, generation = 1) {
  const game = new OnlineSimulation('CAMERA', 'delhi', true, infantry, generation);
  game.join('p1', 'You');
  for (const bot of operationRoster(generation)) game.join(bot.id, bot.name);
  const { state } = game;
  const [player, guard, body] = state.players;
  state.phase = 'playing';
  const director = createStealthDirector();
  director.deploy(state);
  Object.assign(player, { x: 80, z: 50 });
  Object.assign(guard, { x: -80, z: 26, yaw: 0 });
  Object.assign(body, { x: -80, z: 10, lives: 0 });
  const tick = (n = 1) => {
    for (let i = 0; i < n; i++) {
      state.time += dt;
      state.tick++;
      director.update(state, dt);
    }
  };
  tick();
  return { player, state, body, director, tick, drone: state.drone! };
}

it.each([true, false])('launches one 30s sweep at the discovery, without sending hunters (infantry %s)', infantry => {
  const { state, tick, drone, body, player } = incident(infantry);
  expect(state.alarm).toBe(10);
  expect(state.hunters).toEqual([]);
  expect(drone.life).toBe(30);
  expect(droneSees(state, body)).toBe(true);
  expect(droneSees(state, player)).toBe(false);
  tick(300);
  expect(state.alarm).toBe(0);
  expect(drone.life).toBeCloseTo(20);
  Object.assign(state.players[3], { x: -80, z: 12, lives: 0 });
  state.alarmFlashUsed = true;
  tick();
  expect(state.drone).toBe(drone);
  expect(state.alarmFlashUsed).toBe(true);
  tick(598);
  expect(state.drone).toBe(drone);
  tick();
  expect(state.drone).toBeUndefined();
  expect(state.stealthBonus).toBe(500);
  expect(player.smoke).toBe(3);
  tick(90);
  expect(player.smoke).toBe(3);
});

it('requires two continuous seconds, caps the response, then freezes the report and withdraws', () => {
  const { state, player, drone, tick } = incident(true, 9);
  Object.assign(player, { x: -80, z: 10 });
  Object.assign(drone, { x: -80, z: 25, yaw: 0 });
  tick(59);
  expect(drone.lock).toBeCloseTo(59 / 30);
  expect(state.hunters).toEqual([]);
  state.smokes = [{ x: -80, y: 0, z: 15, radius: 4, life: 4, id: 8 }];
  tick();
  expect(drone.lock).toBe(0);
  expect(drone.contact).toBeUndefined();
  state.smokes = [];
  Object.assign(drone, { x: -80, z: 25, yaw: 0 });
  tick(59);
  expect(state.hunters).toEqual([]);
  tick();
  expect(drone.tracking).toBe(true);
  expect(state.hunters).toHaveLength(3);
  expect(state.hunters).toEqual(state.players.slice(1).filter(p => p.lives)
    .sort((a,b) => Math.hypot(a.x-player.x,a.z-player.z) - Math.hypot(b.x-player.x,b.z-player.z))
    .slice(0,3).map(p => p.id));
  player.z = 9;
  tick();
  expect(drone.contact?.z).toBe(9);
  player.x = 60;
  tick(179);
  expect(drone.tracking).toBe(false);
  expect(drone.contact).toMatchObject({ x: -80, z: 9 });
  tick();
  expect(state.hunters).toEqual([]);
  expect(drone.contact).toBeUndefined();
  expect(state.squadHunter).toBeUndefined();
});

it('releases hunters without a stealth reward if the drone leaves while tracking', () => {
  const { state, player, drone, tick } = incident();
  Object.assign(player, { x: -80, z: 10 });
  Object.assign(drone, { x: -80, z: 25, yaw: 0 });
  tick(60);
  expect(drone.tracking).toBe(true);
  drone.life = dt;
  tick();
  expect(state.drone).toBeUndefined();
  expect(state.hunters).toEqual([]);
  expect(state.stealthBonus).toBe(0);
  expect(player.smoke).toBe(2);
});

it('investigates loud shots only from generation five, ignoring a suppressed rifle', () => {
  function flight(generation: number, suppressed?: boolean) {
    const { state, drone, tick } = incident(true, generation);
    Object.assign(drone, { x: -80, z: 25, yaw: 0 });
    if (suppressed !== undefined) state.events.push({ id: 901, kind: 'shot', owner: 'p1',
      weapon: 'rifle', suppressed, x: -65, y: 1.65, z: 25 });
    tick(30);
    return drone;
  }
  expect(flight(4, false)).toEqual(flight(4));
  expect(flight(5, true)).toEqual(flight(5));
  expect(flight(5, false).yaw).toBeCloseTo(-1.15);
  expect(flight(5, false)).not.toEqual(flight(5));
});

it('clips sensor and map at the same building, shelter or smoke; a breached shelter opens the beam', () => {
  const { state, drone } = incident();
  const centre = () => droneFan(state, 10)[6];
  Object.assign(drone, { x: -55, z: 0, yaw: 0 });
  expect(centre().z).toBeCloseTo(-12);
  expect(droneSees(state, { x: -55, z: -16 })).toBe(false);
  const shelter = DELHI_HIDEOUTS[0];
  Object.assign(drone, hideoutPoint(shelter, 0, 14), { yaw: Math.PI });
  expect(droneSees(state, shelter.pocket)).toBe(false);
  expect(centre().z).toBeCloseTo(shelter.z - 3);
  state.buildings.push({ id: shelter.walls[0].id, destroyed: true, health: 0, maxHealth: 1, breaches: [] });
  expect(droneSees(state, shelter.pocket)).toBe(true);
  state.smokes = [{ id: 1, x: drone.x, z: drone.z + 9, y: 0, radius: 4, life: 5 }];
  expect(centre().z).toBeCloseTo(drone.z + 5);
  expect(droneSees(state, shelter.pocket)).toBe(false);
});

it('cannot redeploy during the 60-second shootdown cooldown, and resets on retry', () => {
  const { state, body, director } = incident();
  const search = createSurveillance();
  search.reset(state);
  state.droneCooldown = 60;
  search.update(state, 59.9);
  search.report(state, body);
  expect(state.drone).toBeUndefined();
  search.update(state, 0.2);
  search.report(state, body);
  expect(state.drone).toBeDefined();
  director.deploy(state);
  expect(state.drone).toBeUndefined();
  expect(state.droneCooldown).toBeUndefined();
  expect(state.alarm).toBe(0);
});

it('upgrades the drone without making a hidden position change its search', () => {
  expect(droneModel(3).speed).toBeGreaterThan(droneModel(2).speed);
  expect(droneModel(3).halfAngle).toBeGreaterThan(droneModel(2).halfAngle);
  const a = incident(true, 9), b = incident(true, 9);
  b.player.x = 165;
  for (let i = 0; i < 24; i++) {
    a.tick(30);
    b.tick(30);
    expect(a.drone).toEqual(b.drone);
  }
});
