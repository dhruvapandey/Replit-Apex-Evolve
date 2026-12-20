import { describe, expect, it } from 'vitest';
import { DELHI_WATER, delhiWalls } from '../game/delhi';
import { tankPositionBlocked } from '../game/physics';
import { emptyOnlineInput } from './protocol';
import { OnlineSimulation } from './simulation';
import {
  carBlocksStep, carHit, carsBlockSight, createStreetCars, damageCar, moveStreetCars, type StreetCar,
} from './trafficPhysics';

const vehicle = (x = 0, z = 0, yaw = 0): StreetCar => ({ x, z, yaw, lane: 0, speed: 8.5, distance: 0, damage: 0 });
const traffic = (cars: StreetCar[]) => ({ cars, time: 0, players: [], buildings: [] });

describe('solo moving cover', () => {
  it.each(['ram','cannon','mortar'] as const)('overturns moving cover after a tank %s without blocking tracks', kind => {
    const sim = new OnlineSimulation('TANK','delhi',false,false,1);
    for (const id of ['p1','p2'] as const) {
      sim.join(id,id);
      sim.setReady(id,true);
    }
    sim.step(3);
    const [a,b] = sim.state.players;
    Object.assign(a,{x:-78.8,z:36,bodyYaw:0});
    Object.assign(b,{x:-78.8,z:12,bodyYaw:0});
    const target = sim.state.cars![0];
    Object.assign(target,vehicle(-78.8,28),{distance:28-7.8});
    sim.state.cars = [target];
    expect(carsBlockSight([target],a,b)).toBe(true);
    if (kind === 'mortar') {
      sim.state.projectiles.push({id:100,owner:'p1',kind,x:-78.8,y:2.2,z:28,vx:0,vy:-18,vz:0,life:5});
    } else if (kind === 'cannon') {
      sim.setInput('p1',{...emptyOnlineInput(1),fire:true});
    }
    for (let i=0;i<45;i++) {
      if (kind === 'ram') sim.setInput('p1',{...emptyOnlineInput(i+1),moveZ:-1});
      sim.step(1/30);
    }
    expect(target.roll).toMatchObject({progress:1,blast:kind !== 'ram'});
    expect(carsBlockSight([target],a,b)).toBe(false);
    expect([a.lives,b.lives]).toEqual([5,5]);
    if (kind === 'ram') expect(a.z).toBeLessThan(21);
  });
  it('avoids spawns and stays clear of buildings, hideouts, water and other lanes for a full lap', () => {
    const original = createStreetCars('streets');
    const s = traffic(createStreetCars('streets', [original[0]]));
    expect(s.cars[0]).not.toEqual(original[0]);
    expect(s.cars[1]).toEqual(original[1]);
    const barriers = [...DELHI_WATER, ...delhiWalls([], true)];
    for (let frame = 0; frame < 1200; frame++) {
      moveStreetCars(s, .1);
      for (const p of s.cars) {
        if (!p.speed || tankPositionBlocked(p, barriers, 2.1)) throw new Error('Lane blocked: ' + JSON.stringify(p));
      }
    }
  });

  it('checks the nearest windshield, bonnet and roof in the car’s local axes', () => {
    const cars = [vehicle(5), vehicle(-4)];
    const ray = (y: number, z = 0) => carHit(cars, { x:-20, y, z }, { x:20, y, z });
    expect(ray(1.65)?.car).toBe(1);
    expect(ray(.7)!.t * 40).toBeCloseTo(16 - .88);
    expect(ray(1.65, 1.6)).toBeUndefined();
    expect(ray(.7, 1.6)).toBeDefined();
    expect(ray(2)).toBeUndefined();
    cars[1].yaw = Math.PI / 2;
    expect(ray(.7)!.t * 40).toBeCloseTo(16 - 1.94);
    expect(carsBlockSight(cars, { x:-10,z:0 }, { x:0,z:0 })).toBe(true);
    expect(carsBlockSight(undefined, { x:-10,z:0 }, { x:0,z:0 })).toBe(false);
    expect(carBlocksStep(cars, {x:-4,z:1.6}, {x:-4,z:1})).toBe(true);
    expect(carBlocksStep(cars, {x:-4,z:1}, {x:-4,z:1.6})).toBe(false);
  });

  it('makes a struck driver swerve, brakes safely, and keeps a wreck out of buildings', () => {
    const run = () => {
      const s = traffic([vehicle(0, 0, Math.PI/2), vehicle(-72, 26, Math.PI/2)]);
      for (const [i, car] of s.cars.entries()) damageCar(s, i, { ...car, y: 1.42 });
      for (let i = 0; i < 60; i++) moveStreetCars(s, 1/30);
      return s.cars;
    };
    const first = run();
    expect(first).toEqual(run());
    expect(first[0]).toMatchObject({ shattered: true, speed: 0, damage: 1 });
    expect(first[0].yaw).not.toBe(Math.PI/2);
    expect(first[1]).toMatchObject({ shattered: true, speed: 0, crashed: true });
    expect(tankPositionBlocked(first[1], delhiWalls([], true), 1.9)).toBe(false);
  });

  it('intercepts simultaneous rifle shots for both sides in the actual duel simulation', () => {
    const game = new OnlineSimulation('DUEL', 'delhi', false, true);
    for (const id of ['p1','p2'] as const) {
      game.join(id,id);
      game.setReady(id,true);
    }
    game.step(3);
    const [a,b] = game.state.players;
    Object.assign(a, { x: -78.8, z: 36 });
    Object.assign(b, { x: -78.8, z: 21 });
    const car = vehicle(-78.8,28);
    car.distance = 28-7.8;
    game.state.cars = [car];
    game.setInput('p1',{...emptyOnlineInput(1), weapon:'rifle', fire:true});
    game.setInput('p2',{...emptyOnlineInput(1), weapon:'rifle', fire:true, yaw:Math.PI});
    game.step(1/30);
    expect([a.lives,b.lives]).toEqual([100,100]);
    expect(car).toMatchObject({ shattered:true, damage:2 });
    expect(game.state.events.filter(e => e.kind === 'impact')).toHaveLength(2);
    damageCar(game.state, 0, { ...car, y:.8 }, true);
    expect(car.crashed).toBe(true);
  });
});
