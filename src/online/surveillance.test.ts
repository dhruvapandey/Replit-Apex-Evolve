import { expect, it } from 'vitest';
import { delhiWalls } from '../game/delhi';
import { DELHI_HIDEOUTS, hideoutPoint } from '../game/delhiHideouts';
import { tankPositionBlocked } from '../game/physics';
import { createDelhiBot } from './delhiBot';
import { delhiVisible } from './delhiNavigation';
import { createStealthDirector } from './stealth';
import { ONLINE_TICK_RATE } from './protocol';
import { OnlineSimulation } from './simulation';
import { operationRoster } from './squadRoles';
import { droneFan, droneModel, droneSees, litSkylights, RESPONSE_INTERVAL, underHideoutRoof, underSkylight } from './surveillance';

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
  // Leave all observers but the test's chosen witness off the scene.
  for (const p of state.players.slice(1)) Object.assign(p, { x: 165, z: 160, yaw: Math.PI });
  Object.assign(player, { x: -55, z: 24 });
  Object.assign(guard, { x: -80, z: 26, yaw: 0 });
  Object.assign(body, { x: -80, z: 10, lives: 1 });
  const tick = (n = 1) => {
    for (let i = 0; i < n; i++) {
      state.time += dt;
      state.tick++;
      director.update(state, dt);
    }
  };
  tick();
  return { game, player, state, body, director, tick, drone: state.drones![2] };
}

it.each([true, false])('covers opposite sides of a casualty without shooting at a guess (infantry %s)', infantry => {
  const { game, state, director, body, player, tick } = incident(infantry);
  state.drones = [];
  Object.assign(player, { x: -55, z: 24 });
  const south = state.players[1], north = state.players[5]; // include the mortar specialist
  Object.assign(north, { x: body.x, z: body.z - 16, yaw: Math.PI });
  body.lives = 0;
  tick();
  expect(new Set(state.hunters)).toEqual(new Set([north.id, south.id]));
  const bots = [north, south].map(p => createDelhiBot(p.id, undefined, director));
  for (const p of [north, south]) {
    const order = director.searchOrder(p.id)!;
    expect(delhiVisible(body, order.watch, state.buildings, [], infantry)).toBe(true);
    expect(Math.sign(order.watch.z - body.z)).toBe(Math.sign(p.z - body.z));
  }
  for (let i = 0; i < 8 * ONLINE_TICK_RATE; i++) {
    bots.forEach((think, index) => {
      const action = think(state);
      expect(action.fire || action.flash || action.smoke).toBeFalsy();
      game.setInput([north, south][index].id, action);
    });
    game.step(dt);
    director.update(state, dt);
    expect(north.z).toBeLessThan(body.z - 12);
    expect(south.z).toBeGreaterThan(body.z + 12);
  }
  expect(north.z).toBeLessThan(body.z - 27);
  expect(south.z).toBeGreaterThan(body.z + 27);
  expect(Math.cos(north.yaw)).toBeGreaterThan(.9);
  expect(Math.cos(south.yaw)).toBeLessThan(-.9);
  // A real player sighting overrides both posts immediately.
  Object.assign(player, { x: north.x, z: north.z - 12 });
  tick();
  expect(state.huntReport).toMatchObject({ x: player.x, z: player.z });
  expect(director.searchOrder(south.id)).toBeUndefined();
  expect(director.searchOrder(north.id)).toBeUndefined();
});

it('finds a distant stationary shooter by sweeping the street, then loses them in cover', () => {
  const { state, tick, player, body } = incident();
  const witness = state.players[1];
  Object.assign(player, { x: body.x, z: -128 });
  // Keep the rest of the fleet outside the shooter's view until dispatched.
  state.drones!.forEach((d, i) => Object.assign(d, { x: -80, z: 28 + i * 32, yaw: Math.PI }));
  body.lives = 0;
  tick();
  expect(state.guardSight).toBe(false);
  expect(state.huntReport).toMatchObject({ x: body.x, z: body.z });
  expect(witness.z - player.z).toBeGreaterThan(130);
  for (let i = 0; i < 40 * ONLINE_TICK_RATE && !state.drones!.some(d => d.tracking); i++) tick();
  expect(state.drones!.some(d => d.mode === 'responding' && d.tracking)).toBe(true);
  expect(state.huntReport).toMatchObject({ x: player.x, z: -128 });
  expect(state.hunters).toHaveLength(3);
  Object.assign(player, DELHI_HIDEOUTS[0].pocket);
  tick();
  expect(state.huntReport?.z).toBe(-128);
  tick(6 * ONLINE_TICK_RATE);
  expect(state.hunters).toEqual([]);
});

it('does not stack surplus drones on a narrow hideout exit in later generations', () => {
  const { state, tick, player, body } = incident(true, 7);
  const site = DELHI_HIDEOUTS[1];
  Object.assign(player, DELHI_HIDEOUTS[11].pocket);
  Object.assign(body, site.pocket, { lives: 0 });
  const guard = state.players[1];
  Object.assign(guard, site.peek);
  guard.yaw = Math.atan2(guard.x - body.x, guard.z - body.z);
  tick();
  expect(state.alarm).toBe(10);
  tick(20 * ONLINE_TICK_RATE);
  expect(state.drones!.filter(d => d.mode === 'responding')).toHaveLength(2);
  expect(state.drones!.filter(d => d.mode === 'patrol')).toHaveLength(8);
});

it.each([true, false])('patrols four sectors indefinitely without an alarm (infantry %s)', infantry => {
  const { state, tick, player } = incident(infantry);
  Object.assign(player, { x: -55, z: 24 }); // occluded test observer
  const start = structuredClone(state.drones!);
  const buildings = delhiWalls(state.buildings);
  expect(start).toHaveLength(4);
  for (let i = 0; i < 140; i++) {
    tick(30);
    expect(state.drones).toHaveLength(4);
    for (const d of state.drones!) {
      expect(d.mode).toBe('patrol');
      expect(d.x * (d.id % 2 ? 1 : -1)).toBeGreaterThan(0);
      expect(d.z * (d.id < 2 ? -1 : 1)).toBeGreaterThan(0);
      expect(tankPositionBlocked(d, buildings, 1)).toBe(false);
    }
  }
  for (const d of state.drones!) expect(d).not.toEqual(start[d.id]);
  expect(state.stealthBonus).toBe(0);
});

it('alerts two guards and staggers only the surviving aircraft toward the discovery', () => {
  const { state, tick, body, player } = incident();
  Object.assign(player, DELHI_HIDEOUTS[2].pocket);
  state.drones!.splice(2, 1);
  const positions = structuredClone(state.drones!);
  body.lives = 0;
  tick();
  expect(state.alarm).toBe(10);
  expect(state.huntReport).toMatchObject({ x: body.x, z: body.z });
  expect(state.hunters).toHaveLength(2);
  const responding = () => state.drones!.filter(d => d.mode === 'responding');
  expect(responding()).toHaveLength(1);
  for (const d of state.drones!) {
    const p = positions.find(p => p.id === d.id)!;
    expect(Math.hypot(d.x - p.x, d.z - p.z)).toBeLessThan(.3);
  }
  for (let i = 1; i <= 2; i++) {
    tick(RESPONSE_INTERVAL * 30 - 1);
    expect(responding()).toHaveLength(i);
    tick();
    expect(responding()).toHaveLength(i + 1);
  }
  expect(state.alarm).toBe(0);
  expect(state.hunters).toEqual([]);
  const investigator = positions.reduce((a, b) =>
    Math.hypot(a.x - body.x, a.z - body.z) < Math.hypot(b.x - body.x, b.z - body.z) ? a : b);
  const swept = new Set<number>();
  let inspected = false;
  for (let i = 0; i < 30; i++) {
    tick(30);
    for (const d of responding()) {
      if (d.id === investigator.id) {
        if (Math.hypot(d.x - body.x, d.z - body.z) < 24) inspected = true;
      } else {
        for (const sign of [-1, 1]) {
          if (droneSees(state, d, { x: body.x, z: body.z + sign * 90 })) swept.add(sign);
        }
      }
    }
  }
  expect(inspected).toBe(true);
  expect(swept.size).toBe(2);
  expect(state.searchUntil).toBeUndefined();
  expect(state.stealthBonus).toBe(500);
  expect(player.smoke).toBe(3);
  tick(60 * 30);
  expect(state.drones!.every(d => d.mode === 'patrol')).toBe(true);
  expect(state.drones!.map(d => d.id)).toEqual([0, 1, 3]);
  expect(player.smoke).toBe(3);
});
it('redirects an active search after another alarm without flooding the new sector', () => {
  const { state, player, body, tick } = incident();
  Object.assign(player, DELHI_HIDEOUTS[2].pocket);
  body.lives = 0;
  tick();
  const deadline = state.searchUntil;
  tick(11 * ONLINE_TICK_RATE);
  const [guard, second] = [state.players[1], state.players[3]];
  Object.assign(guard, { x: 80, z: 26, yaw: 0 });
  Object.assign(second, { x: 80, z: 10, lives: 0 });
  tick();
  expect(state.alarm).toBe(10);
  expect(state.searchUntil).toBe(deadline);
  expect(state.drones!.filter(d => d.mode === 'responding')).toHaveLength(2);
  let spread = false;
  for (let i = 0; i < 36; i++) {
    tick(ONLINE_TICK_RATE);
    const ranges = state.drones!.filter(d => d.mode === 'responding')
      .map(d => Math.hypot(d.x - second.x, d.z - second.z));
    if (ranges.length === 4 && ranges.filter(r => r > 40).length >= 3 && ranges.some(r => r < 24)) spread = true;
  }
  expect(spread).toBe(true);
});

it('sounds on the first clear drone sighting, caps the response and freezes the report behind cover', () => {
  const { state, player, drone, tick } = incident(true, 9);
  state.drones = [drone];
  for (const guard of state.players.slice(1)) guard.blind = 3;
  Object.assign(player, { x: -80, z: 10 });
  Object.assign(drone, { x: -80, z: 25, yaw: 0 });
  state.smokes = [{ x: -80, y: 0, z: 15, radius: 4, life: 4, id: 8 }];
  tick();
  expect(state.alarm).toBe(0);
  expect(drone.contact).toBeUndefined();
  state.smokes = [];
  Object.assign(drone, { x: -80, z: 25, yaw: 0 });
  tick();
  expect(state.alarm).toBe(10);
  expect(drone.tracking).toBe(true);
  expect(state.hunters).toHaveLength(3);
  expect(state.hunters).toEqual(state.players.slice(1).filter(p => p.lives)
    .sort((a,b) => Math.hypot(a.x-player.x,a.z-player.z) - Math.hypot(b.x-player.x,b.z-player.z))
    .slice(0,3).map(p => p.id));
  player.z = 9;
  tick();
  expect(drone.contact?.z).toBe(9);
  // Hide from the entire fleet rather than crossing another active beam.
  Object.assign(player, DELHI_HIDEOUTS[0].pocket);
  tick(179);
  expect(drone.tracking).toBe(false);
  expect(drone.contact).toMatchObject({ x: -80, z: 9 });
  tick();
  expect(state.hunters).toEqual([]);
  expect(drone.contact).toBeUndefined();
  expect(state.squadHunter).toBeUndefined();
});

it('reports just once on overlapping beams and keeps the other tracker after a shootdown', () => {
  const { state, player, drone, tick } = incident();
  for (const guard of state.players.slice(1)) guard.blind = 3;
  Object.assign(player, { x: -80, z: 10 });
  const second = state.drones![1];
  for (const d of [drone, second]) Object.assign(d, { x: -80, z: 25, yaw: 0 });
  tick();
  expect(state.alarm).toBe(10);
  expect([drone.tracking, second.tracking]).toEqual([true, true]);
  state.drones = [second];
  player.z = 12;
  tick();
  expect(state.huntReport?.z).toBe(12);
  expect(state.hunters).toHaveLength(3);
  state.drones = [];
  player.z = 30;
  tick(179);
  expect(state.huntReport?.z).toBe(12);
  tick();
  expect(state.hunters).toEqual([]);
  expect(state.stealthBonus).toBe(0);
});
it.each([true, false])('alarms on guard sight even when all drones are down, without looping the siren (infantry %s)', infantry => {
  const { state, body, player, tick } = incident(infantry);
  state.drones = [];
  Object.assign(body, { x: 168, z: 130, yaw: Math.PI });
  Object.assign(player, { x: -80, z: 40 }); // directly behind the guard
  tick();
  expect(state.alarm).toBe(0);
  player.z = 12;
  tick();
  expect(state.alarm).toBe(10);
  expect(state.guardSight).toBe(true);
  expect(state.hunters).toHaveLength(3);
  tick(11 * ONLINE_TICK_RATE);
  expect(state.alarm).toBe(0);
  player.z = 40;
  tick();
  expect(state.guardSight).toBe(false);
  expect(state.huntReport?.z).toBe(12);
  player.z = 15;
  tick();
  expect(state.alarm).toBe(10);
});

it('an unseen kill stays quiet until a living witness finds the casualty', () => {
  const { state, body, player, tick } = incident();
  const witness = state.players[1];
  witness.yaw = Math.PI;
  Object.assign(player, { x: -80, z: 20 });
  Object.assign(body, { lives: 0, yaw: Math.PI });
  state.events.push({ id: 51, kind: 'shot', weapon: 'rifle', suppressed: true, owner: 'p1',
    x: player.x, y: 1.65, z: player.z });
  tick();
  expect(state.alarm).toBe(0);
  expect(state.hunters).toEqual([]);
  Object.assign(player, DELHI_HIDEOUTS[11].pocket);
  witness.yaw = 0;
  tick();
  expect(state.alarm).toBe(10);
  expect(state.huntReport).toMatchObject({ x: body.x, z: body.z });
  expect(state.hunters).toHaveLength(2);
});

it('detects a player stepping into the illuminated shaft, not a player hiding along its edge', () => {
  const { state, player, tick, drone } = incident();
  const site = DELHI_HIDEOUTS[0];
  const spot = hideoutPoint(site, 0, 1.25);
  state.drones = [drone];
  Object.assign(drone, spot);
  Object.assign(player, site.pocket);
  tick();
  expect(state.alarm).toBe(0);
  Object.assign(player, spot);
  tick();
  expect(state.alarm).toBe(10);
  expect(drone.tracking).toBe(true);
  Object.assign(player, site.pocket);
  tick();
  expect(drone.tracking).toBe(false);
  expect(state.huntReport).toMatchObject(spot);
});

it('matches both visible patches in every hideout and respects shadow, smoke and viewing angle', () => {
  const { state, drone } = incident();
  for (const site of DELHI_HIDEOUTS) {
    for (const offset of [-1.25, 1.25]) {
      const point = hideoutPoint(site, 0, offset);
      Object.assign(drone, point);
      expect(underSkylight(state, point)).toBe(true);
      expect(underHideoutRoof(state, point)).toBe(false);
      expect(droneSees(state, drone, point)).toBe(true);
      expect(droneSees(state, drone, site.pocket)).toBe(false);
      expect(droneSees(state, drone, site.peek)).toBe(false);
      state.smokes = [{ ...point, y: 0, id: 44, radius: 4, life: 4 }];
      expect(litSkylights(state, drone)).toEqual([]);
      expect(droneSees(state, drone, point)).toBe(false);
      state.smokes = [];
      Object.assign(drone, hideoutPoint(site, 6, offset));
      expect(droneSees(state, drone, point)).toBe(false);
      expect(droneSees(state, drone, hideoutPoint(site, -.8, offset))).toBe(true);
    }
  }
});

it('keeps the first close observer steady, then makes a fast roamer cross the sightline', () => {
  function travel(generation: number) {
    const { state, player, tick } = incident(true, generation);
    const aircraft = state.drones!.at(-1)!;
    for (const p of state.players.slice(1)) p.blind = 2;
    Object.assign(player, { x: -80, z: 0 });
    Object.assign(aircraft, { x: -80, z: 10, yaw: 0 });
    state.drones = [aircraft];
    tick(12);
    expect(aircraft.tracking).toBe(true);
    expect(state.alarm).toBeGreaterThan(9);
    return Math.abs(aircraft.x + 80);
  }
  expect(travel(1)).toBe(0);
  expect(travel(2)).toBeGreaterThan(1);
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
  const centre = () => droneFan(state, drone, 10)[6];
  Object.assign(drone, { x: -55, z: 0, yaw: 0 });
  expect(centre().z).toBeCloseTo(-12);
  expect(droneSees(state, drone, { x: -55, z: -16 })).toBe(false);
  const shelter = DELHI_HIDEOUTS[0];
  Object.assign(drone, hideoutPoint(shelter, 0, 14), { yaw: Math.PI });
  expect(droneSees(state, drone, shelter.pocket)).toBe(false);
  expect(centre().z).toBeCloseTo(shelter.z - 3);
  state.buildings.push({ id: shelter.walls[0].id, destroyed: true, health: 0, maxHealth: 1, breaches: [] });
  expect(droneSees(state, drone, shelter.pocket)).toBe(true);
  state.smokes = [{ id: 1, x: drone.x, z: drone.z + 9, y: 0, radius: 4, life: 5 }];
  expect(centre().z).toBeCloseTo(drone.z + 5);
  expect(droneSees(state, drone, shelter.pocket)).toBe(false);
});

it('keeps all four down through alarms until a fresh deployment', () => {
  const { state, body, director, tick } = incident();
  state.drones = [];
  state.lastDroneDownAt = state.time;
  body.lives = 0;
  tick();
  expect(state.hunters).toHaveLength(2);
  expect(state.searchUntil).toBeUndefined();
  tick(90 * 30);
  expect(state.drones).toEqual([]);
  expect(state.hunters).toEqual([]);
  director.deploy(state);
  expect(state.drones).toHaveLength(4);
  expect(state.lastDroneDownAt).toBeUndefined();
  expect(state.alarm).toBe(0);
});
it('upgrades the drone without making a hidden position change its search', () => {
  expect(droneModel(3).speed).toBeGreaterThan(droneModel(2).speed);
  expect(droneModel(3).halfAngle).toBeGreaterThan(droneModel(2).halfAngle);
  const a = incident(true, 9), b = incident(true, 9);
  Object.assign(a.player, DELHI_HIDEOUTS[0].pocket);
  Object.assign(b.player, DELHI_HIDEOUTS[13].pocket);
  a.body.lives = b.body.lives = 0;
  for (let i = 0; i < 24; i++) {
    a.tick(30);
    b.tick(30);
    expect(a.state.searchUntil).toBeGreaterThan(a.state.time);
    expect(a.state.drones).toEqual(b.state.drones);
  }
});
