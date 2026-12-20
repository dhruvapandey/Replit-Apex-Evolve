import { Box3, Mesh, Scene, type BufferGeometry, type MeshBasicMaterial } from 'three';
import { expect, it, vi } from 'vitest';
import { DELHI_HIDEOUTS } from '../game/delhiHideouts';
import { createDroneView } from './droneView';
import { OnlineSimulation } from './simulation';
import { droneFan, litSkylights } from './surveillance';

function sceneFixture() {
  const game = new OnlineSimulation('DRONE1', 'delhi', true, true, 1);
  game.join('p1', 'You');
  game.state.phase = 'playing';
  Object.assign(game.state.players[0], { x: -80, z: 20 });
  game.state.drones = [{ id: 0, mode: 'patrol', x: -80, z: 2, y: 9, yaw: Math.PI, halfAngle: .45,
    range: 40, tracking: false, hp: 40 }];
  const scene = new Scene(), effects = vi.fn(), rotor = vi.fn();
  const view = createDroneView(scene, effects, rotor);
  const bodies = scene.children.filter(c => c.name === 'Surveillance quadcopter');
  const beams = scene.children.filter(c => c.name === 'Camera sweep') as Mesh[];
  const frame = (yaw = 0, silent = false) => view.update(game.snapshot(), 1 / 30, yaw, silent);
  return { game, frame, scene, bodies, beams, body: bodies[0], beam: beams[0], view, effects, rotor };
}

it('matches the physical drone and the clipped scan footprint, including through smoke', () => {
  const { game, frame, body, beam, rotor, view } = sceneFixture();
  const bounds = new Box3().setFromObject(body, true);
  expect(bounds.min.y).toBeGreaterThanOrEqual(-.55);
  expect(bounds.max.y).toBeLessThanOrEqual(.4);
  expect(bounds.max.x).toBeCloseTo(1, 1);
  frame();
  expect([body.visible, beam.visible]).toEqual([true, true]);
  game.state.smokes = [{ x: -80, y: 0, z: 19, id: 1, radius: 8, life: 3 }];
  game.state.drones![0].tracking = true;
  frame(Math.PI / 2);
  const positions = beam.geometry.getAttribute('position');
  droneFan(game.state, game.state.drones![0]).forEach((point, i) => {
    expect(positions.getX(i)).toBeCloseTo(point.x);
    expect(positions.getZ(i)).toBeCloseTo(point.z);
  });
  expect(positions.getZ(25)).toBeCloseTo(11);
  const [distance, pan, tracking] = rotor.mock.calls.at(-1)!;
  expect(distance).toBeCloseTo(Math.hypot(18, 9));
  expect(pan).toBeGreaterThan(.8);
  expect(tracking).toBe(true);
  view.silence();
  expect(rotor).toHaveBeenLastCalledWith();
});

it.each([true, false])('animates a crash only on destruction, not after a preview (destroyed: %s)', destroyed => {
  const { game, frame, body, beam, effects, rotor } = sceneFixture();
  frame(0, !destroyed);
  if (!destroyed) expect(rotor).toHaveBeenLastCalledWith();
  game.state.drones = [];
  frame();
  expect(beam.visible).toBe(false);
  expect(body.visible).toBe(destroyed);
  expect(rotor).toHaveBeenLastCalledWith();
  for (let i = 0; i < 60; i++) frame();
  expect(body.visible).toBe(false);
  expect(effects).toHaveBeenCalledTimes(destroyed ? 1 : 0);
  if (destroyed) expect(effects.mock.calls[0][0]).toMatchObject({ kind: 'blast', y: .24 });
});

it('keeps all four models independent through concurrent losses and pans only the nearest rotor', () => {
  const { game, frame, bodies, beams, effects, rotor, view } = sceneFixture();
  const d = game.state.drones![0];
  game.state.drones = [d, { ...d, x: 80, id: 1 }, { ...d, z: 21, id: 2, tracking: true },
    { ...d, x: 80, z: 40, id: 3 }];
  frame();
  expect(bodies.filter(b => b.visible)).toHaveLength(4);
  expect(beams.filter(b => b.visible)).toHaveLength(4);
  expect(rotor).toHaveBeenCalledTimes(1);
  expect(rotor).toHaveBeenCalledWith(Math.hypot(9, 1), 0, true);
  game.state.drones = game.state.drones.filter(unit => unit.id % 2).reverse();
  // Pause can land between a missile impact and the first falling frame.
  view.update(game.snapshot(), 0, 0);
  frame();
  expect(beams.map(b => b.visible)).toEqual([false, true, false, true]);
  expect(bodies[1].position.z).toBe(2);
  expect(bodies[3].position.z).toBe(40);
  expect(rotor.mock.calls.at(-1)![2]).toBe(false);
  for (let n = 0; n < 60; n++) frame();
  expect(bodies.map(b => b.visible)).toEqual([false, true, false, true]);
  expect(effects).toHaveBeenCalledTimes(2);
  expect(effects.mock.calls.map(([event]) => event.z)).toEqual(expect.arrayContaining([2, 21]));
});

it('adds pooled violet roamers without reallocating survivors or changing their tracking lights', () => {
  const { game, frame, scene, beam, effects } = sceneFixture();
  const [d] = game.state.drones!;
  game.state.generation = 3;
  const roamer = { ...d, id: 5, z: 11 };
  game.state.drones = [roamer, d, { ...d, id: 4, x: 30 }];
  frame();
  const lights = scene.children.filter(c => c.name === 'Camera sweep') as Mesh<BufferGeometry, MeshBasicMaterial>[];
  expect(lights).toHaveLength(6);
  expect(lights.filter(b => b.visible)).toHaveLength(3);
  expect(lights[0]).toBe(beam);
  expect(lights[5].material.color.getHex()).toBe(0xc299ff);
  roamer.tracking = true;
  game.state.drones = [roamer];
  frame();
  expect(lights[5].material.color.getHex()).toBe(0xff4021);
  game.state.round++;
  game.state.generation = 1;
  game.state.drones = [d];
  frame();
  expect(lights.filter(b => b.visible)).toEqual([beam]);
  expect(effects).not.toHaveBeenCalled();
  game.state.generation = 3;
  game.state.drones.push(roamer);
  frame();
  expect(lights[5].visible).toBe(true);
  expect(scene.children.filter(c => c.name === 'Camera sweep')).toHaveLength(6);
});

it('paints visible skylight scans onto the hideout floor without leaving stale patches', () => {
  const { game, frame, beam } = sceneFixture();
  const { geometry } = beam;
  const drone = game.state.drones![0];
  frame();
  const before = geometry.drawRange.count;
  const { x, z } = DELHI_HIDEOUTS[0];
  Object.assign(drone, { x, z, yaw: 0 });
  const patches = litSkylights(game.state, drone);
  expect(patches.length).toBeGreaterThan(0);
  frame();
  expect(geometry.drawRange.count).toBeGreaterThan(before);
  const points = geometry.getAttribute('position'), first = geometry.index!.getX(before);
  expect(points.getX(first)).toBeCloseTo(patches[0].minX);
  expect(points.getY(first)).toBeGreaterThan(.19);
  expect(points.getZ(first)).toBeCloseTo(patches[0].minZ);
  Object.assign(drone, { x: -80, z: 2 });
  frame();
  expect(geometry.drawRange.count).toBe(before);
});
