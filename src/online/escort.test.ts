import { expect, it } from 'vitest';
import { delhiWalls } from '../game/delhi';
import { DELHI_HIDEOUTS, hideoutBounds } from '../game/delhiHideouts';
import { projectileHitsObstacle, tankPositionBlocked, type XzPoint } from '../game/physics';
import { createPatrols } from './dronePatrol';
import { ONLINE_TICK_RATE } from './protocol';
import { OnlineSimulation } from './simulation';
import { createSurveillance, droneSees, LOST_SECONDS } from './surveillance';

const dt = 1 / ONLINE_TICK_RATE;
const gap = (a: XzPoint, b: XzPoint) => Math.hypot(a.x - b.x, a.z - b.z);
function duel(infantry: boolean, gen = 1) {
  const sim = new OnlineSimulation('ESCORT', 'delhi', false, infantry, gen);
  sim.state.duelRole = 'navigator';
  for (const id of ['p1', 'p2'] as const) {
    sim.join(id, id);
    sim.setReady(id, true);
  }
  const watch = createSurveillance();
  const [me, rival] = sim.state.players;
  const deploy = () => {
    watch.reset(sim.state);
    return sim.state.drones!.find(d => d.escort)!;
  };
  const tick = (n = 1) => {
    for (let i = 0; i < n; i++) {
      sim.state.time += dt;
      watch.update(sim.state, dt, false);
    }
  };
  return { state: sim.state, me, rival, watch, deploy, tick };
}

it.each([false, true])('reassigns only one base patrol, keeps clear of spawn and scales with generation (infantry %s)', infantry => {
  for (const gen of [1, 2, 9]) {
    const { state, me, rival, deploy } = duel(infantry, gen);
    const escort = deploy();
    expect(state.drones).toHaveLength(3 + gen);
    expect(state.drones!.filter(d => d.escort)).toHaveLength(1);
    expect(escort.id).toBeLessThan(4);
    expect(gap(escort, rival)).toBeLessThan(12);
    expect(gap(escort, me)).toBeGreaterThan(escort.range + 32);
    expect(escort.range).toBe(gen === 1 ? 55 : gen === 2 ? 56.5 : 61);
    expect(escort.halfAngle * 360 / Math.PI).toBeCloseTo(gen === 1 ? 75 : gen === 2 ? 77 : 85);
    expect(createPatrols({ ...state, squad: true }).some(p => p.drone.escort)).toBe(false);
    expect(createPatrols({ ...state, operation: false }).some(p => p.drone.escort)).toBe(false);
  }
});

it('scans every intact doorway from outside the roof without seeing through solid shelter', () => {
  const { state, rival, me, deploy, tick } = duel(true);
  Object.assign(me, { x: -168, z: 164 });
  for (const site of DELHI_HIDEOUTS) {
    Object.assign(rival, site.pocket);
    state.time = 0;
    const escort = deploy();
    state.drones = [escort];
    let front = false, side = false;
    for (let i = 0; i < 24; i++) {
      tick(6);
      expect(projectileHitsObstacle(escort, [hideoutBounds(site)])).toBe(false);
      expect(tankPositionBlocked(escort, delhiWalls([]), 1.15)).toBe(false);
      front ||= droneSees(state, escort, site.entry);
      side ||= !!site.exit && droneSees(state, escort, site.exit);
      expect(droneSees(state, escort, site.pocket)).toBe(false);
    }
    expect(front, 'entrance ' + site.id).toBe(true);
    if (site.exit) expect(side, 'exit ' + site.id).toBe(true);
  }
});

it('watches the rear, sends a genuine sighting, then loses contact in smoke', () => {
  const { state, me, rival, deploy, tick } = duel(false);
  Object.assign(rival, { x: 80, z: 0, yaw: 0 });
  Object.assign(me, { x: 80, z: 25 });
  const escort = deploy();
  state.drones = [escort];
  tick();
  expect(escort.tracking).toBe(true);
  expect(state.hunters).toEqual(['p2']);
  expect(state.huntReport).toMatchObject({ x: 80, z: 25 });
  state.smokes = [{ id: 1, x: 80, z: 14, y: 0, radius: 5, life: 9 }];
  me.z += 10;
  tick();
  expect(escort.tracking).toBe(false);
  expect(state.huntReport).toMatchObject({ x: 80, z: 25 });
  tick(LOST_SECONDS * ONLINE_TICK_RATE);
  expect(state.huntReport).toBeUndefined();
});

it('shadows a moving rival during a distant alarm and never replaces a downed escort', () => {
  const { state, watch, rival, me, deploy, tick } = duel(false);
  Object.assign(rival, { x: 80, z: 125, yaw: 0 });
  Object.assign(me, { x: -168, z: 164 });
  const escort = deploy();
  watch.report(state, me);
  for (let i = 0; i < 8 * ONLINE_TICK_RATE; i++) {
    rival.z -= 15 * dt;
    tick();
    expect(escort.mode).toBe('patrol');
    expect(gap(escort, rival)).toBeLessThan(14);
    expect(tankPositionBlocked(escort, delhiWalls([]), 1.15)).toBe(false);
  }
  expect(state.drones!.filter(d => d.mode === 'responding')).toHaveLength(2);
  state.drones = state.drones!.filter(d => !d.escort);
  tick(45 * ONLINE_TICK_RATE);
  expect(state.drones).toHaveLength(3);
  expect(state.drones.some(d => d.escort)).toBe(false);
});
