import { describe, expect, it } from 'vitest';
import { INFANTRY } from './infantry';
import { emptyOnlineInput, ONLINE_TICK_RATE, type OnlineInput } from './protocol';
import { OnlineSimulation } from './simulation';
import { operationRoster } from './squadRoles';
import { CAR_ROOF, type StreetCar } from './trafficPhysics';

const dt = 1 / ONLINE_TICK_RATE;
const east = { moveX: 1, yaw: -Math.PI / 2 };

function street(squad = false, z = 28) {
  const game = new OnlineSimulation('VAULT', 'delhi', squad, true, 1);
  if (!squad) game.state.duelRole = 'marksman';
  game.join('p1', 'You');
  for (const p of operationRoster(1).slice(0, squad ? 8 : 1)) game.join(p.id, p.name);
  for (const p of game.state.players) game.setReady(p.id, true);
  game.step(3);
  // An upright car stopped after a collision on the west-bank north/south lane.
  const car: StreetCar = { x: -78.8, z, lane: 0, distance: z - 7.8, yaw: 0,
    speed: 0, damage: 3, crashed: true, panic: { steer: 0, elapsed: 1, duration: 1 } };
  game.state.cars = [car];
  const me = game.state.players[0];
  Object.assign(me, { x: car.x - 1.28, z });
  let seq = 0;
  function tick(input: Partial<OnlineInput>) {
    game.setInput('p1', { ...emptyOnlineInput(++seq), weapon: 'rifle', ...input });
    game.step(dt);
  }
  return { car, me, tick };
}

describe('Delhi infantry car vaults', () => {
  it.each([false, true])('stops on foot but clears the roof with Space (sprint: %s)', sprint => {
    const { car, me, tick } = street(sprint);
    const move = { ...east, sprint };
    for (let i = 0; i < ONLINE_TICK_RATE; i++) tick(move);
    expect(me.x).toBeLessThanOrEqual(car.x - .88 - INFANTRY.radius);
    let aboveCabin = false;
    for (let i = 0; i < 2 * ONLINE_TICK_RATE; i++) {
      tick({ ...move, jump: i === 0 });
      if (Math.abs(me.x - car.x) < .5) {
        aboveCabin = true;
        expect(me.y).toBeGreaterThanOrEqual(CAR_ROOF - .001);
      }
    }
    expect(aboveCabin).toBe(true);
    expect(me.x).toBeGreaterThan(car.x + .88 + INFANTRY.radius);
    expect(me.y).toBe(0);
    expect(me.infantry?.vy).toBe(0);
  });

  it('can cross from the front bumper to behind the boot with one walking jump', () => {
    const { car, me, tick } = street();
    Object.assign(me, { x: car.x, z: car.z + 2.34 });
    for (let i = 0; i < 2 * ONLINE_TICK_RATE; i++) tick({ moveZ: -1, jump: i === 0 });
    expect(me.z).toBeLessThan(car.z - 1.94 - INFANTRY.radius);
    expect(me.y).toBe(0);
    expect(me.infantry?.vy).toBe(0);
  });

  it('also accepts Space just before moving forward when facing the car', () => {
    const { me, car, tick } = street();
    tick({ yaw: east.yaw, jump: true });
    for (let i = 0; i < 2 * ONLINE_TICK_RATE; i++) tick(east);
    expect(me.x).toBeGreaterThan(car.x + .88 + INFANTRY.radius);
    expect(me.y).toBe(0);
  });

  it('clears the cabin of a car pulling away in active traffic', () => {
    const { me, car, tick } = street();
    Object.assign(car, { panic: undefined, crashed: false, damage: 0, speed: .8 });
    const start = car.z;
    let cleared = false;
    for (let i = 0; i < 2 * ONLINE_TICK_RATE; i++) {
      tick({ ...east, jump: i === 0 });
      if (Math.abs(me.x - car.x) < .5 && Math.abs(me.z - car.z) < 1.25) {
        expect(car.z).toBeGreaterThan(start);
        expect(me.y).toBeGreaterThanOrEqual(CAR_ROOF - .001);
        cleared = true;
      }
    }
    expect(cleared).toBe(true);
    expect(car.z).toBeGreaterThan(start + 4);
    expect(me.x).toBeGreaterThan(car.x + .88 + INFANTRY.radius);
    expect(me.y).toBe(0);
  });

  it('can land on a diagonal car, stay on its roof and jump off again', () => {
    const { me, car, tick } = street();
    car.yaw = Math.PI / 4;
    const offset = 1.28 * Math.SQRT1_2;
    Object.assign(me, { x: car.x - offset, z: car.z + offset });
    const across = { moveX: 1, moveZ: -1, yaw: -Math.PI / 4 };
    for (let i = 0; i < 2 * ONLINE_TICK_RATE; i++) {
      tick(me.x < car.x - .1 ? { ...across, jump: i === 0 } : {});
    }
    expect(Math.hypot(me.x - car.x, me.z - car.z)).toBeLessThan(.5);
    expect(me.y).toBeCloseTo(CAR_ROOF);
    expect(me.infantry?.vy).toBe(0);
    tick({ ...across, jump: true });
    expect(me.y).toBeGreaterThan(CAR_ROOF);
    for (let i = 0; i < ONLINE_TICK_RATE; i++) tick(across);
    expect(me.x).toBeGreaterThan(car.x + offset);
    expect(me.z).toBeLessThan(car.z - offset);
    expect(me.y).toBe(0);
  });

  it('loses support when a stopped car drives away underneath the soldier', () => {
    const { me, car, tick } = street();
    for (let i = 0; i < ONLINE_TICK_RATE; i++) {
      tick(me.x < car.x - .1 ? { ...east, jump: i === 0 } : {});
    }
    expect(me.y).toBeCloseTo(CAR_ROOF);
    Object.assign(car, { panic: undefined, crashed: false, damage: 0 });
    for (let i = 0; i < 2 * ONLINE_TICK_RATE; i++) tick({});
    expect(car.z).toBeGreaterThan(me.z + 3);
    expect(me.y).toBe(0);
    expect(me.infantry?.vy).toBe(0);
  });

  it('also clears a car parked across the southern bridge without entering the river', () => {
    const { car, me, tick } = street();
    Object.assign(car, { x: 0, z: 107.8, yaw: Math.PI / 2 });
    Object.assign(me, { x: car.x, z: car.z + 1.28 });
    for (let i = 0; i < 2 * ONLINE_TICK_RATE; i++) tick({ moveZ: -1, jump: i === 0 });
    expect(me.z).toBeLessThan(car.z - .88 - INFANTRY.radius);
    expect(me.z).toBeGreaterThanOrEqual(99 + INFANTRY.radius);
    expect(me.y).toBe(0);
  });

  it('ignores a second press in midair and respects the wall beyond the car', () => {
    const once = street(false, 79), twice = street(false, 79);
    for (let i = 0; i < 2 * ONLINE_TICK_RATE; i++) {
      once.tick({ ...east, sprint: true, jump: i === 0 });
      twice.tick({ ...east, sprint: true, jump: i === 0 || i === 5 });
      expect(twice.me.y).toBe(once.me.y);
      expect(twice.me.x).toBe(once.me.x);
      expect(once.me.x).toBeLessThanOrEqual(-75 - INFANTRY.radius);
    }
    expect(once.me.x).toBeGreaterThan(-76);
    expect(once.me.y).toBe(0);
  });

  it('preserves the normal jump when moving away from the car', () => {
    const { me, tick } = street();
    for (let i = 0; i < .2 * ONLINE_TICK_RATE; i++) tick({ moveX: -1, jump: i === 0 });
    expect(me.y).toBeCloseTo(.84);
    for (let i = 0; i < .4 * ONLINE_TICK_RATE; i++) tick({ moveX: -1 });
    expect(me.y).toBe(0);
  });
});
