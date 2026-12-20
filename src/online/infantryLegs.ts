import * as THREE from 'three';
import { CAMO, Uniform } from './infantryCloth';
import { BLACK, DARK, EDGE, SAND, STRAP, TROUSERS, WEB } from './infantryKit';
import type { InfantryPose } from './infantryWeapons';

const LENGTH = 439, SOLE = 102;

/** Hip, knee and ankle move independently. An outward cant gives each knee
 * a sagittal plane of its own, including when the rear foot folds underneath. */
export function leg(hips: THREE.Group, cloth: THREE.Material, side: number, friendly: boolean, trousers = TROUSERS) {
  const thigh = new Uniform(), calf = new Uniform(), boot = new Uniform();
  const pants = friendly ? CAMO : trousers;
  const leather = friendly ? 0x6c5940 : DARK;
  // Loose trousers gather at the knee and ankle. Offset the extra volume
  // outwards and mirror each fold so the legs stay distinct in motion.
  thigh.sew(pants, [friendly ? 0 : 8 * side, 0, 0], friendly ? [
    [-469, 97, 104], [-438, 157, 161], [-389, 155, 157, 3, 0.67, 0.11],
    [-369, 181, 184], [-337, 160, 169, 4, 0.8, -0.07], [-266, 184, 198, 5],
    [-159, 196, 211], [-83, 206, 232, 6], [-32, 200, 237, 16], [18, 177, 208, 23],
  ] : [
    [-480, 117, 135], [-438, 186, 198, 0, 0.88], [-397, 183, 203, 7, 0.75, 0.09 * side],
    [-367, 211, 232, 11, 1.08, 0.12 * side], [-347, 197, 211, 8, 0.68, 0.07 * side],
    [-307, 215, 240, 12, 1.05, -0.12 * side], [-235, 224, 255, 16],
    [-143, 219, 247, 12, 0.87], [-51, 212, 244, 9, 0.81], [23, 186, 215, 20],
  ]);
  if (friendly && side > 0) {
    // Retention strap, high drop holster and belt hanger.
    thigh.sew(STRAP, [0, 0, 0], [[-242, 187, 208], [-196, 195, 218]]);
    thigh.box(DARK, [102, -86, 9], [34, 180, 65], [0, 0, 0.12]);
    thigh.box(BLACK, [116, -168, 10], [67, 178, 117], [0.12, 0, 0], 18);
    thigh.box(STRAP, [135, -183, 3], [46, 128, 105], [0.12, 0, 0], 12);
    thigh.box(EDGE, [159, -144, -15], [7, 39, 25]);
  } else if (friendly) {
    thigh.box(WEB, [side * 84, -196, 15], [70, 174, 163], [0.1, 0, 0], 24);
    thigh.box(SAND, [side * 108, -151, 11], [30, 50, 161], [0.1, 0, 0], 9);
  }
  calf.sew(pants, [0, 0, 0], friendly ? [
    [-361, 111, 111], [-326, 132, 146], [-307, 158, 170, 12, 1.1, 0.1],
    [-287, 129, 131, 9, 0.58, 0.15], [-249, 149, 165, 14],
    [-134, 167, 188, 11], [-85, 172, 171, 6, 0.81], [-59, 151, 161, 1, 0.48, -0.18],
    [-37, 164, 172], [6, 159, 159], [51, 122, 128], [66, 74, 81],
  ] : [
    [-351, 144, 154, 0, 0.65], [-343, 146, 156], [-318, 143, 154, 2, 0.78],
    [-311, 148, 157, 4, 0.52], [-293, 195, 209, 11, 1.08, 0.08 * side],
    [-266, 181, 191, 18, 0.67, 0.15 * side], [-219, 203, 220, 15, 1.04, -0.14 * side],
    [-155, 212, 230, 17], [-79, 197, 211, 12, 0.83, 0.12 * side],
    [-54, 177, 187, 8, 0.62, 0.08 * side], [-23, 187, 198, 3], [10, 183, 190],
    [50, 154, 158], [74, 98, 111],
  ]);
  if (friendly) {
    calf.sew(STRAP, [0, 0, 0], [[-117, 172, 189, 9], [-86, 176, 181, 6]]);
    calf.sew(DARK, [0, 0, -61], [
      [-104, 76, 61, 7], [-61, 131, 87], [9, 147, 99], [63, 87, 66, 7],
    ], undefined, 8);
    calf.box(0x777153, [0, -10, -98], [108, 110, 42], undefined, 19);
    calf.box(STRAP, [0, -11, -119], [74, 27, 8], undefined, 4);
  } else {
    calf.sew(STRAP, [0, 0, 0], [[-134, 216, 234, 16], [-105, 209, 225, 14]]);
    calf.sew(DARK, [0, 0, -85], [
      [-111, 67, 51, 7], [-79, 108, 83], [-10, 124, 94], [43, 83, 66, 7],
    ], undefined, 8);
    for (const y of [-58, -24]) calf.box(BLACK, [0, y, -126], [72, 9, 12]);
  }
  boot.sew(leather, [0, 0, 0], [
    [-81, 142, 288, -59], [-58, 143, 287, -58], [-27, 138, 270, -57],
    [-8, 127, 207, -34], [19, 121, 155, -13], [64, 123, 148],
    [94, 135, 140], [109, 123, 139, 0, 0.6],
  ]);
  boot.sew(BLACK, [0, 0, 0], [[-SOLE, 145, 289, -59], [-81, 152, 303, -60], [-69, 144, 291, -59]]);
  boot.sew(DARK, [0, 0, 0], [[64, 130, 149], [87, 139, 152]]);
  for (let i = 0; i < 4; i++) {
    boot.rail(BLACK, [-37, i * 18 - 8, -120 + i * 12], [37, i * 18, -117 + i * 12], 4);
    boot.rail(BLACK, [37, i * 18 - 8, -120 + i * 12], [-37, i * 18, -117 + i * 12], 4);
  }

  const [upper, lower, shoe] = [thigh, calf, boot].map(batch => {
    const mesh = new THREE.Mesh(batch.finish(), cloth);
    mesh.castShadow = mesh.receiveShadow = true;
    hips.add(mesh);
    return mesh;
  });
  upper.position.set(side * 96, 0, 0);
  const delta = new THREE.Vector3();

  function pose(cycle: number, { movement, crouch, sprint, airborne = 0 }: InfantryPose) {
    const swing = Math.max(0, Math.cos(cycle) * side);
    // Tuck the leading knee and trail the other foot instead of running in air.
    const lift = THREE.MathUtils.lerp(swing * movement * (129 + sprint * 82 - crouch * 63), side < 0 ? 280 : 180, airborne);
    const stride = Math.sin(cycle) * movement * (302 + 95 * sprint - 165 * crouch);
    const stagger = (133 + 86 * crouch) * (1 - movement);
    const forward = THREE.MathUtils.lerp(side * (stride - stagger) + crouch * (132 - 56 * movement), -side * 180, airborne);
    // Tuck the back foot onto its toes to leave room for the shin. Rotate
    // around the sole's front edge rather than driving the toe underground.
    const heel = crouch * THREE.MathUtils.smoothstep(-forward, -90, 80);
    const height = hips.position.y * 1000 - SOLE * Math.cos(heel) - 204 * Math.sin(heel) - lift;
    const spread = side * (92 - 49 * movement + 17 * crouch - 46 * heel) - hips.position.x * 1000;
    const yaw = -side * (0.21 + 0.08 * crouch - 0.12 * movement - 0.1 * heel);
    const localX = spread * Math.cos(yaw) + forward * Math.sin(yaw);
    const localF = forward * Math.cos(yaw) - spread * Math.sin(yaw);
    const lean = Math.atan2(localX, height);
    const pitch = Math.atan2(localF, Math.hypot(height, localX));
    const bend = Math.acos(Math.min(1, Math.hypot(height, forward, spread) / (2 * LENGTH)));
    upper.rotation.set(pitch + bend, yaw, lean, 'YZX');
    lower.rotation.set(pitch - bend, yaw, lean, 'YZX');
    shoe.rotation.set(-heel - 0.0026 * lift, yaw, 0, 'YXZ');
    return connect();
  }
  function connect() {
    lower.position.copy(upper.position).add(delta.set(0, -LENGTH, 0).applyQuaternion(upper.quaternion));
    shoe.position.copy(lower.position).add(delta.set(0, -LENGTH, 0).applyQuaternion(lower.quaternion));
    return lower.position;
  }
  function buckle(bend: number, fall: number, loose: boolean) {
    const spread = side * (0.12 + fall * (loose ? 0.12 : -0.05));
    const flex = bend + (loose ? 0.34 : 0.06) * fall;
    upper.rotation.set(flex, 0, spread, 'YZX');
    lower.rotation.set(-flex - 0.14 * fall, 0, spread * 0.7, 'YZX');
    shoe.rotation.set(-0.13 * fall, -side * (0.2 + 0.58 * fall), 0, 'YXZ');
    return connect();
  }
  return { pose, buckle };
}
