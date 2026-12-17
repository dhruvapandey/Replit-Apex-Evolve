import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { DELHI_WATER, delhiWalls } from '../game/delhi';
import { tankPositionBlocked } from '../game/physics';
import { createDelhiTraffic } from './delhiTraffic';
import { OnlineSimulation } from './simulation';

function setup() {
  const scene = new THREE.Scene();
  const emit = vi.fn();
  const traffic = createDelhiTraffic(scene, emit);
  const simulation = new OnlineSimulation('ABC123', 'delhi');
  simulation.state.phase = 'playing';
  const frame = (dt: number) => traffic.update(simulation.snapshot(), dt);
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
  it('loops through all three crossings with no shortcuts through buildings or water', () => {
    const {simulation, frame, position, panels, scene} = setup();
    const barriers = [...delhiWalls([]), ...DELHI_WATER];
    const crossings = new Set<number>();
    expect(scene.children).toHaveLength(3);
    expect(panels.count).toBeGreaterThan(10);
    const start = position();
    for (let n = 0; n < 1200; n++) {
      // Accelerate the visual clock for at least one full lap of every lane.
      frame(.1);
      for (let i=0; i<panels.count; i++) {
        const p = position(i);
        if (Math.abs(p.x) < 2) crossings.add(Math.round(p.z / 108) || 0);
        if (tankPositionBlocked(p,barriers,2.1)) throw new Error('Traffic left road at ' + p.toArray());
      }
    }
    expect(crossings).toEqual(new Set([-1,0,1]));
    const before = position();
    expect(start.distanceTo(before)).toBeGreaterThan(1);
    simulation.state.phase = 'paused';
    frame(.1);
    expect(position()).toEqual(before);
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
