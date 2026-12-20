import { describe, expect, it } from 'vitest';
import { PerspectiveCamera, Ray, Raycaster, Vector2, Vector3 } from 'three';
import { CHASE_DISTANCE, CHASE_FOV, CHASE_PIVOT, CHASE_RETICLE_Y, CLASSIC_FOV, chaseAngles, chasePointer, edgePan, mouseLook, shoulderAim } from './mouseAim';
import { droneIntersection } from './simulation';
import { DELHI_HIDEOUTS, HIDEOUT_ROOF } from '../game/delhiHideouts';

function chaseView(x: number, z: number) {
  const camera = new PerspectiveCamera(CHASE_FOV, 16/9, 0.08, 1000);
  const {boom, tilt} = chaseAngles(0);
  camera.position.set(x, CHASE_PIVOT + Math.sin(boom)*CHASE_DISTANCE, z + Math.cos(boom)*CHASE_DISTANCE);
  camera.rotation.set(tilt, 0, 0, 'YXZ');
  camera.updateMatrixWorld();
  return camera;
}

describe('duel mouse response', () => {
  it.each([true, false])('converges the third-person sight on a nearby drone (infantry: %s)', infantry => {
    const player = new Vector3(-80, 0, 26);
    const eye = new Vector3(-80, infantry ? 1.65 : 1.12, 26);
    const drone = new Vector3(-80, 9, 13);
    const camera = infantry ? new Vector3(-79.32, 2, 29) : chaseView(-80, 26).position;
    const ray = new Ray(camera, drone.clone().sub(camera).normalize());
    const drones = [ray.at(32, new Vector3()), drone];
    const { yaw, pitch } = infantry ? shoulderAim(ray, eye, [], [], 'p1', true, drones)
      : chasePointer(ray, player, [], [], drones);
    const end = new Vector3(-Math.sin(yaw), Math.tan(pitch), -Math.cos(yaw)).multiplyScalar(30).add(eye);
    expect(droneIntersection(eye, end, drone)).not.toBeNull();
  });

  it('converges on a roof instead of a drone flying above the shelter', () => {
    const site = DELHI_HIDEOUTS[0];
    const eye = new Vector3(site.peek.x, 1.65, site.peek.z);
    const camera = eye.clone().add(new Vector3(0.68, 0.4, 0.5));
    const ray = new Ray(camera, new Vector3(0, 1, -1).normalize());
    const drone = ray.at(10, new Vector3());
    const { yaw, pitch } = shoulderAim(ray, eye, [], [], 'p1', true, [drone]);
    const target = ray.at((HIDEOUT_ROOF.bottom - camera.y) / ray.direction.y, new Vector3());
    const reach = (HIDEOUT_ROOF.bottom - eye.y) / Math.tan(pitch);
    expect(eye.x - Math.sin(yaw) * reach).toBeCloseTo(target.x);
    expect(eye.z - Math.cos(yaw) * reach).toBeCloseTo(target.z);
  });

  it('matches classic cockpit sensitivity and field of view', () => {
    expect(CLASSIC_FOV).toBe(58);
    const flick = mouseLook(0, 0, 640, -360, 1, false, false);
    expect(flick.yaw).toBeCloseTo(-1.536);
    expect(flick.pitch).toBeCloseTo(0.684);
  });

  it('keeps the full turn when a browser coalesces a fast flick', () => {
    for (const chase of [false, true]) {
      const single = mouseLook(0, 0, 700, -310, 1.25, chase, false);
      let split = {yaw: 0, pitch: 0};
      for (let i = 0; i < 10; i++) split = mouseLook(split.yaw, split.pitch, 70, -31, 1.25, chase, false);
      expect(single.yaw).toBeCloseTo(split.yaw);
      expect(single.pitch).toBeCloseTo(split.pitch);
    }
  });

  it('pans only at the edge of the unlocked viewport', () => {
    expect(edgePan(0.7)).toBe(0);
    expect(edgePan(1)).toBeCloseTo(-edgePan(-1));
    expect(edgePan(0.86)).toBeLessThan(edgePan(0.96));
  });

  it('frames the rear tracks and keeps the turret below the centered sight', () => {
    const camera = chaseView(0, 0);
    expect(camera.position.y).toBeLessThan(3.5);
    expect(new Vector3(0, 0, 2.6).project(camera).y).toBeGreaterThan(-0.9);
    expect(new Vector3(0, 2.2, 0).project(camera).y).toBeLessThan(-0.05);
    expect(chaseAngles(-0.04).boom).toBe(chaseAngles(0.04).boom);
  });

  it('converges on the same screen point for moving players, with no reticle jump', () => {
    const raycaster = new Raycaster();
    for (const x of [-81, -80, -79]) {
      const player = new Vector3(x, 0, 136);
      const camera = chaseView(x, player.z);
      const pointer = new Vector2(0, CHASE_RETICLE_Y);
      raycaster.setFromCamera(pointer, camera);
      const hit = chasePointer(raycaster.ray, player, [], [{ x, y: 0, z: 75 }, { x, y: 0, z: 93 }]);
      expect(hit.yaw).toBeCloseTo(0);
      const onScreen = new Vector3(x, 1.12 + Math.tan(hit.pitch) * (43 - 1.8), 93 + 1.8).project(camera);
      expect(onScreen.y).toBeCloseTo(pointer.y, 6);
    }
  });
});
