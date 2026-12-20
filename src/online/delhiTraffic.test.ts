import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { DELHI_WATER, delhiWalls } from '../game/delhi';
import { tankPositionBlocked } from '../game/physics';
import { createDelhiTraffic } from './delhiTraffic';
import { OnlineSimulation } from './simulation';
import { createStreetCars, damageCar } from './trafficPhysics';

function setup(infantry = false) {
  const scene = new THREE.Scene();
  const emit = vi.fn();
  const traffic = createDelhiTraffic(scene, emit, infantry);
  const simulation = new OnlineSimulation('ABC123', 'delhi', false, infantry);
  simulation.state.phase = 'playing';
  const frame = (dt: number) => {
    simulation.state.time += dt;
    traffic.update(simulation.snapshot(), dt);
  };
  frame(0);
  const panels = scene.children[0] as THREE.InstancedMesh;
  const matrix = new THREE.Matrix4();
  const position = (index = 0) => {
    panels.getMatrixAt(index, matrix);
    return new THREE.Vector3().setFromMatrixPosition(matrix);
  };
  return {simulation, emit, frame, panels, position, scene};
}

describe('Delhi street traffic', () => {
  it('runs a driver to safety from a stopped car without spawning any combatants', () => {
    const {simulation, frame, scene} = setup(true);
    const state = simulation.state;
    state.cars = createStreetCars('escape');
    const car = state.cars[0];
    Object.assign(car, {x:-78.8, z:54, speed:0, yaw:0});
    damageCar(state, 0, {x:car.x,y:.75,z:car.z});
    frame(.03);
    const bodies = scene.children[3] as THREE.InstancedMesh;
    expect(bodies.count).toBe(0);
    frame(.5);
    expect(bodies.count).toBe(1);
    const m = new THREE.Matrix4();
    bodies.getMatrixAt(0, m);
    const p = new THREE.Vector3().setFromMatrixPosition(m);
    frame(.5);
    bodies.getMatrixAt(0,m);
    expect(new THREE.Vector3().setFromMatrixPosition(m).distanceTo(p)).toBeGreaterThan(2);
    frame(5);
    expect(bodies.count).toBe(0);
    expect(state.players).toHaveLength(0);
  });

  it('uses the physical cars for solo, carries damage with them and resets the glass on rematch', () => {
    const {simulation, frame, position, panels, scene} = setup(true);
    const state = simulation.state;
    state.cars = createStreetCars('test');
    const car = state.cars[0];
    frame(.03);
    expect(position().x).toBeCloseTo(car.x);
    expect(position().z).toBeCloseTo(car.z);
    damageCar(state, 0, {x:car.x,y:1.45,z:car.z});
    frame(.03);
    expect(panels.geometry.attributes.carScar.getW(0)).toBe(-1);
    expect(scene.children[3].visible).toBe(true);
    state.cars = createStreetCars('rematch');
    state.round++;
    frame(.03);
    expect(scene.children[3].visible).toBe(false);
    expect(panels.geometry.attributes.carScar.getW(0)).toBe(0);
  });

  it.each([true, false])('clears walls, shops, water and other cars on all three crossings (infantry: %s)', infantry => {
    const {simulation, frame, position, panels, scene} = setup(infantry);
    const barriers = [...delhiWalls([], infantry), ...DELHI_WATER];
    const crossings = new Set<number>();
    expect(scene.children).toHaveLength(3);
    expect(panels.count).toBeGreaterThan(10);
    const start = position();
    for (let n = 0; n < 1200; n++) {
      // Accelerate the visual clock for at least one full lap of every lane.
      frame(.1);
      const seen: THREE.Vector3[] = [];
      for (let i=0; i<panels.count; i++) {
        const p = position(i);
        if (Math.abs(p.x) < 2) crossings.add(Math.round(p.z / 108) || 0);
        if (tankPositionBlocked(p,barriers,2.1)) throw new Error('Traffic left road at ' + p.toArray());
        if (seen.some(q => q.distanceToSquared(p) < 4.4 ** 2)) throw new Error('Overlapping cars at ' + p.toArray());
        seen.push(p);
      }
    }
    expect(crossings).toEqual(new Set([-1,0,1]));
    const before = position();
    expect(start.distanceTo(before)).toBeGreaterThan(1);
    simulation.state.phase = 'paused';
    frame(.1);
    expect(position()).toEqual(before);
  });

  it('continues through infantry encounters without hurting players, wrecks or explosions', () => {
    const { simulation, emit, frame, position } = setup(true);
    const start = position();
    simulation.join('p1', 'Scout');
    const player = simulation.state.players[0];
    Object.assign(player, { x: start.x, z: start.z });
    const initial = { ...player };
    simulation.state.events.push({ id: 1, kind: 'impact', weapon: 'rifle', x: start.x, y: .8, z: start.z });
    for (let i = 0; i < 20; i++) frame(.05);
    expect(player).toEqual(initial);
    expect(emit).not.toHaveBeenCalled();
    expect(position().y).toEqual(start.y);
    expect(position().distanceTo(start)).toBeGreaterThan(8);
    const joined = setup(true);
    joined.frame(1);
    expect(joined.position()).toEqual(position());
  });

  it('keeps driving smoothly from the infantry countdown into play', () => {
    const { simulation, frame, position } = setup(true);
    simulation.state.phase = 'countdown';
    const start = position();
    frame(.05);
    const deploying = position();
    expect(start.distanceTo(deploying)).toBeCloseTo(.425);
    simulation.state.phase = 'playing';
    frame(.05);
    expect(deploying.distanceTo(position())).toBeCloseTo(.425);
  });

  it('tumbles once on contact without damaging the player, then resets for a new round', () => {
    const {simulation, emit, frame, position} = setup();
    const start = position();
    simulation.join('p1','Driver');
    const player = simulation.state.players[0];
    Object.assign(player, {x:start.x, z:start.z});
    const initial = {...player};
    for (let i=0; i<20; i++) frame(.05);
    expect(emit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({kind:'impact'}));
    expect(position().y).toBeGreaterThan(start.y);
    expect(player).toEqual(initial);
    simulation.state.round++;
    frame(0);
    expect(position()).toEqual(start);
  });

  it('catches fast crossings but ignores overhead shots, flash and smoke', () => {
    const {simulation, emit, frame, position} = setup();
    const start = position();
    const state = simulation.state;
    state.projectiles.push(
      {id:1,kind:'cannon',owner:'p1', x:start.x, y:4, z:start.z, vx:1,vy:0,vz:0,life:2},
      {id:2,kind:'smoke',owner:'p2', x:start.x, y:1, z:start.z, vx:0,vy:1,vz:0,life:2},
      {id:3,kind:'cannon',owner:'p2', x:start.x-2, y:1, z:start.z, vx:45,vy:0,vz:0,life:2},
    );
    state.events.push({id:4, kind:'flash', x:start.x, y:1, z:start.z});
    frame(.04);
    expect(emit).not.toHaveBeenCalled();
    state.projectiles[2].x += 4;
    frame(.04);
    expect(emit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({kind:'blast'}));
  });
});
