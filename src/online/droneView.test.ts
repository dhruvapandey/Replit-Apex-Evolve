import { Box3, Mesh, Scene } from 'three';
import { expect, it, vi } from 'vitest';
import { createDroneView } from './droneView';
import { OnlineSimulation } from './simulation';
import { droneFan } from './surveillance';

function sceneFixture() {
  const game = new OnlineSimulation('DRONE1', 'delhi', true, true, 1);
  game.join('p1', 'You');
  game.state.phase = 'playing';
  Object.assign(game.state.players[0], { x: -80, z: 20 });
  game.state.drone = { x: -80, z: 2, y: 9, yaw: Math.PI, halfAngle: .45, range: 40,
    tracking: false, lock: 0, life: 30, hp: 40 };
  const scene = new Scene(), effects = vi.fn(), rotor = vi.fn();
  const view = createDroneView(scene, effects, rotor);
  const body = scene.getObjectByName('Surveillance quadcopter')!;
  const beam = scene.getObjectByName('Camera sweep') as Mesh;
  const frame = (yaw = 0) => view.update(game.snapshot(), 1 / 30, yaw);
  return { game, frame, body, beam, view, effects, rotor };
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
  game.state.drone!.tracking = true;
  frame(Math.PI / 2);
  const positions = beam.geometry.getAttribute('position');
  droneFan(game.state).forEach((point, i) => {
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

it.each([true, false])('animates a crash only on destruction, not on expiry (destroyed: %s)', destroyed => {
  const { game, frame, body, beam, effects, rotor } = sceneFixture();
  frame();
  delete game.state.drone;
  if (destroyed) game.state.droneCooldown = 60;
  frame();
  expect(beam.visible).toBe(false);
  expect(body.visible).toBe(destroyed);
  expect(rotor).toHaveBeenLastCalledWith();
  for (let i = 0; i < 60; i++) frame();
  expect(body.visible).toBe(false);
  expect(effects).toHaveBeenCalledTimes(destroyed ? 1 : 0);
  if (destroyed) expect(effects.mock.calls[0][0]).toMatchObject({ kind: 'blast', y: .24 });
});
