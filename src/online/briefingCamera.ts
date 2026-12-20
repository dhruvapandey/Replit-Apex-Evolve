import { PerspectiveCamera } from 'three';
import type { BriefingFrame, BriefingShot } from './briefing';
import type { OnlineSnapshot } from './protocol';
import { droneModel, LOCK_SECONDS, SEARCH_SECONDS } from './surveillance';

// A separate camera keeps the player's spawn orientation and weapon untouched.
export function createBriefingCamera() {
  const camera = new PerspectiveCamera(48, 1, 0.08, 1000);
  let current: BriefingShot | undefined;
  let elapsed = 0;
  return (frame: BriefingFrame, aspect: number, dt: number, state: OnlineSnapshot) => {
    const { shot, paused } = frame;
    if (shot !== current) elapsed = 0;
    current = shot;
    if (!paused) elapsed += dt;
    const t = 1 - Math.exp(-elapsed / 9);
    camera.aspect = aspect;
    camera.fov = aspect < 1 ? 67 : 48;
    let preview: OnlineSnapshot | undefined;
    switch (shot) {
      case 'insertion':
        camera.position.set(-76 - 5 * t, 6 + 3 * t, 123 - 16 * t);
        camera.lookAt(aspect < 1 ? -80 : -89, 9, 79);
        break;
      case 'gps':
        camera.position.set(35 - 42 * t, 82 + 22 * t, 116);
        camera.lookAt(-9, 0, 0);
        break;
      case 'cover':
        if (state.infantry) {
          camera.position.set(-80 - 3 * t, 1.9, 21 + 3 * t);
          camera.lookAt(aspect < 1 ? -84.6 : -82.8, 1.3, 29.6);
        } else {
          camera.position.set(17 - 24 * t, 5.5 - 1.2 * t, -1);
          camera.lookAt(-65, 3, 0);
        }
        break;
      case 'drone':
      case 'escape': {
        const tracking = shot === 'escape';
        const { range, halfAngle } = droneModel(1);
        const z = tracking ? -38 + 6 * t : 10 + 5 * t;
        // The actual beam renderer clips to city geometry. Never send its
        // demonstration drone back to the simulation, audio, or player GPS.
        preview = { ...state, phase: 'playing', time: elapsed,
          drone: { x: -80, y: 9, z, yaw: Math.PI, range, halfAngle,
            life: SEARCH_SECONDS, hp: 40, tracking, lock: tracking ? LOCK_SECONDS : 0 } };
        if (tracking) {
          camera.position.set(-100 + 12 * t, 34 - 8 * t, 9);
          camera.lookAt(aspect < 1 ? -80 : -91, 2, -23);
        } else {
          camera.position.set(-79, 5, 26 - 3 * t);
          camera.lookAt(aspect < 1 ? -80 : -83, 6.9, z);
        }
        break;
      }
    }
    camera.updateProjectionMatrix();
    return { camera, preview };
  };
}
