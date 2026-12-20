import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { contactShadow } from './armorGeometry';
import { CAMO, fieldCloth, Uniform, type Point } from './infantryCloth';
import { closedEyes } from './infantryHead';
import { BLACK, DARK, EDGE, FIELD_DYES, SCARF, SIDES, STRAP, WEB, head, torso } from './infantryKit';
import { leg } from './infantryLegs';
import { fieldKnife, slashPose } from './infantryKnife';
import { tailorTunic } from './infantryTunic';
import type { InfantryWeapon } from './protocol';
import { launcher, muzzleFlash, suppressor, type InfantryPose } from './infantryWeapons';
export { createViewWeapon, type InfantryPose } from './infantryWeapons';

// Street models face -Z, in millimetres. Both hands and their weapon share
// a draw and pivot, so the grip and cheek weld hold together under recoil.
function sleeve(b: Uniform, friendly: boolean, side: number, weapon: InfantryWeapon | 'shield', shirt: number) {
  const right = side > 0;
  const fabric = friendly ? CAMO : shirt;
  const shoulder: Point = weapon === 'shield' ? [0, 0, 0] : [side * 193, -3, side * 61];
  const elbow: Point = weapon === 'shield' ? [-82, 66, -233] :
    weapon === 'knife' ? [side * 258, -206, right ? -96 : -250] :
    weapon === 'pistol' ? [side * 221, -148, right ? -184 : -283] :
    right ? [319, -174, -92] : [-151, -174, -317];
  const hand: Point = weapon === 'shield' ? [176, 183, -136] :
    weapon === 'knife' ? right ? [202, -93, -378] : [-121, -15, -411] :
    weapon === 'pistol' ? [side * 34, -21, -484] :
    weapon === 'bazooka' ? right ? [207, 57, -243] : [134, 76, -500] :
    right ? [150, -32, -253] : [86, 22, -543];
  const axis = (a: Point, c: Point) => {
    const dir = new THREE.Vector3(...c).sub(new THREE.Vector3(...a));
    const length = dir.length();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir.normalize());
    return { length, angle: new THREE.Euler().setFromQuaternion(q) };
  };
  const upper = axis(shoulder, elbow);
  const y = -upper.length;
  b.sew(fabric, shoulder, friendly ? [
    [y - 63, 73, 80], [y - 42, 128, 134], [y - 7, 153, 154],
    [y + 24, 157, 158, 3, 1.14, -0.14], [y + 44, 134, 143, 0, 0.53, -0.11],
    [y + 77, 156, 159], [-88, 169, 165], [-53, 165, 169, 0, 0.72, 0.15],
    [-26, 188, 194, 0, 1.1, 0.14], [6, 183, 181], [48, 147, 168, 2, 1, -side * 0.16],
    [71, 91, 123, 8, 1, -side * 0.16], [83, 52, 72, 12],
  ] : [
    // Smooth shoulder cap, hanging fabric at the bicep, then a compressed
    // fold that runs diagonally into the inside of the bent elbow.
    [y - 52, 46, 58], [y - 42, 85, 93], [y - 19, 116, 119, 1],
    [y + 8, 125, 132, 3], [y + 36, 124, 130, 4, 0.83, -0.14 * side],
    [y + 55, 135, 141, 5, 1.04, -0.16 * side],
    [y + 73, 123, 132, 3, 0.76, -0.09 * side],
    [-132, 140, 152, 4], [-93, 145, 154, 4], [-73, 141, 148, 1, 0.9, 0.09 * side],
    [-42, 157, 158, 0, 1.04, 0.12 * side], [-6, 163, 161, 1],
    [27, 151, 151, 2], [57, 111, 122, 5], [76, 49, 62, 8],
  ], upper.angle);
  if (friendly) {
    const point = new THREE.Vector3(side * 75, -84, 0).applyEuler(upper.angle)
      .add(new THREE.Vector3(...shoulder));
    const angle: Point = [upper.angle.x, upper.angle.y, upper.angle.z];
    b.box(STRAP, [point.x, point.y, point.z], [44, 128, 113], angle, 17);
    point.add(new THREE.Vector3(side * 22, 12, 0).applyEuler(upper.angle));
    b.box(WEB, [point.x, point.y, point.z], [9, 75, 84], angle);
  } else if (!right) {
    b.sew(SCARF, shoulder, [
      [-126, 146, 158, 4, 0.48, 0.05], [-121, 151, 161, 4, 0.75, 0.05],
      [-99, 152, 162, 4, 0.66, 0.03], [-96, 148, 158, 4, 0.51, 0.03],
    ], upper.angle);
  }

  const fore = axis(elbow, hand);
  const w = -fore.length;
  b.sew(fabric, elbow, friendly ? [
    [w + 55, 95, 102], [w + 83, 114, 119], [w + 103, 142, 137, 0, 1.2, 0.13],
    [w + 126, 117, 125, 0, 0.62, 0.08], [w + 147, 145, 141],
    [-51, 154, 152], [-27, 146, 147, 0, 0.66, 0.06], [0, 138, 146], [32, 106, 111],
  ] : [
    [w + 52, 89, 94, 0, 0.55], [w + 55, 92, 98], [w + 86, 94, 99],
    [w + 90, 96, 101, 1, 0.64], [w + 100, 114, 116, 3, 1.06, -0.1 * side],
    [w + 117, 109, 113, 4, 0.84, -0.11 * side], [w + 141, 118, 121, 5],
    [-95, 127, 134, 4], [-75, 132, 138, 3, 1.04, 0.16 * side],
    [-59, 118, 126, 2, 0.74, 0.13 * side], [-43, 129, 139, 3, 1.04, 0.07 * side],
    [-14, 127, 134, 2], [10, 119, 127], [31, 99, 106], [47, 62, 72],
  ], fore.angle);
  if (weapon === 'shield') {
    // The open glove cups the brow. Curl the fingertips around the far temple.
    b.sew(BLACK, elbow, [[w + 12, 73, 78], [w + 39, 89, 93], [w + 72, 80, 87]], fore.angle, 8);
    b.box(BLACK, hand, [100, 92, 52], [0, -0.29, 0.19], 19);
    b.rail(DARK, [143, 202, -128], [171, 250, -117], 14);
    for (let i = 0; i < 4; i++) {
      const h = 218 - i * 21;
      b.rail(DARK, [201, h, -133], [249, h + 5, -118], 11);
      b.rail(BLACK, [249, h + 5, -118], [263 - 4 * i, h + 7, -97], 10);
    }
    return;
  }
  if (!friendly) {
    // A fitted glove narrows under the cuff; keep the thumb and knuckle
    // pads on the grip rather than following the sleeve's bending axis.
    b.sew(BLACK, elbow, [
      [w + 12, 70, 80], [w + 39, 84, 90], [w + 51, 84, 91, 0, 0.73], [w + 65, 81, 87],
    ], fore.angle, 8);
    b.sew(BLACK, hand, [
      [-46, 44, 64], [-33, 72, 93], [0, 84, 112], [32, 75, 108], [46, 49, 88],
    ], new THREE.Euler(right ? -0.25 : 0.42, 0, 0), 8);
    const [x, h, z] = hand;
    b.rail(DARK, [x + 20 * side, h + 16, z + 19], [x - 25 * side, h + 41, z - 27], 14);
    for (let i = 0; i < 4; i++) {
      if (weapon === 'rifle' && !right) {
        b.box(DARK, [132, 20, -517 - 20 * i], [70, 33, 18], [0.09, 0, 0.28], 6);
      } else {
        const fingerY = h + 29 - i * 18;
        b.rail(DARK, [x + side * 27, fingerY, z - 29], [x - side * 18, fingerY - 2, z - 53], 9);
      }
    }
    return;
  }
  b.sew(DARK, elbow, [[w + 27, 113, 107], [w + 71, 122, 124]], fore.angle, 8);
  b.sew(BLACK, hand, [
    [-50, 63, 79], [-24, 84, 123], [23, 95, 133], [49, 75, 106],
  ], new THREE.Euler(right ? -0.25 : 0.42, 0, 0), 8);
  b.box(DARK, [hand[0] + 33 * side, hand[1], hand[2]], [47, 78, 85], [0.23, 0, 0], 13);
  if (weapon === 'rifle' && !right) {
    for (let i = 0; i < 4; i++) {
      b.box(DARK, [135, 23, -517 - 20 * i], [69, 39, 18], [0.09, 0, 0.28], 5);
    }
  }
}

function shoulders(weapon: InfantryWeapon, friendly: boolean, shirt: number) {
  const b = new Uniform();
  sleeve(b, friendly, 1, weapon, shirt);
  if (weapon === 'pistol') {
    b.box(BLACK, [0, 1, -505], [44, 140, 52], [-0.2, 0, 0]);
    b.box(EDGE, [0, 68, -582], [47, 54, 226], undefined, 7);
    b.drum(BLACK, [0, 68, -682], 16, 45, 'z', 8);
    b.box(DARK, [0, 103, -673], [11, 18, 11]);
  } else if (weapon === 'knife') {
    fieldKnife(b, [194, -93, -393]);
  } else if (weapon === 'bazooka') {
    launcher(b, [197, 154, -239]);
  } else {
    // Timber stock and handguard, stamped receiver, curved magazine and reflex sight.
    const x = 128;
    b.box(BLACK, [x, 28, -47], [66, 118, 25], undefined, 6);
    b.box(0x985128, [x, 43, -148], [57, 82, 202], [0.13, 0, 0], 14);
    b.box(EDGE, [x, 62, -357], [55, 74, 261], undefined, 8);
    b.drum(DARK, [x, 100, -355], 26, 260, 'z', 10);
    b.box(BLACK, [x, 0, -262], [45, 142, 52], [-0.22, 0, 0], 7);
    b.box(BLACK, [x, -5, -329], [20, 6, 88]);
    b.box(BLACK, [x, 15, -359], [20, 45, 5]);
    for (const side of SIDES) {
      b.box(DARK, [x + side * 28, 77, -311], [4, 16, 92]);
      b.box(BLACK, [x + side * 29, 65, -440], [3, 24, 56]);
      b.box(DARK, [x + side * 33, 79, -570], [4, 11, 125]);
      b.box(DARK, [x + side * 33, 64, -643], [5, 74, 14]);
    }
    b.box(BLACK, [x, 123, -351], [43, 12, 196]);
    for (let i = 0; i < 6; i++) {
      const a = i * 0.095;
      b.box(i === 4 ? WEB : DARK, [x, 17 - 328 * Math.sin(a), -709 + 328 * Math.cos(a)],
        [47, 36, 83], [a, 0, 0]);
    }
    b.drum(BLACK, [x, 74, -674], 15, 427, 'z', 10);
    b.drum(EDGE, [x, 101, -603], 16, 236, 'z', 10);
    b.box(0xab582b, [x, 68, -567], [65, 79, 173], undefined, 12);
    b.box(DARK, [x, 152, -339], [73, 62, 63], undefined, 6);
    b.box(0x324747, [x, 155, -339], [54, 36, 67]);
    b.box(BLACK, [x, 105, -797], [23, 75, 23]);
    b.drum(DARK, [x, 74, -868], 21, 76, 'z', 10);
    b.drum(0x090909, [x, 74, -906], 12, 3, 'z', 8);
  }
  // Keep the support arm last so it can release the weapon without a second
  // draw in normal play, or building a second weapon during the explosion.
  const support = new Uniform();
  sleeve(support, friendly, -1, weapon, shirt);
  const grip = b.finish();
  const parts = [grip, support.finish()];
  // Draw the attachment before the grip: changing either end of the range
  // toggles the suppressor or supporting arm without another shadow draw.
  if (weapon === 'rifle') {
    const cap = new Uniform();
    suppressor(cap, [128, 74, -908]);
    parts.unshift(cap.finish());
  }
  const geometry = mergeGeometries(parts);
  geometry.userData.capCount = weapon === 'rifle' ? parts[0].attributes.position.count : 0;
  geometry.userData.gripCount = geometry.userData.capCount + grip.attributes.position.count;
  geometry.setDrawRange(geometry.userData.capCount, Infinity);
  return geometry;
}

/** Parent owns world position, yaw, visibility and disposal (disposeOnlineScene). */
export function createSoldier(friendly: boolean, specialist = 0) {
  const [shirt, trousers] = FIELD_DYES[specialist % FIELD_DYES.length];
  const group = new THREE.Group(), hips = new THREE.Group(), spine = new THREE.Group();
  const arms = new THREE.Group();
  const cloth = fieldCloth(!friendly);
  const shadow = contactShadow();
  shadow.scale.set(0.19, 0.145, 1);
  shadow.position.y = 0.026;
  group.add(hips, shadow);
  hips.scale.setScalar(0.001);
  hips.add(spine);
  spine.add(arms);
  const part = (batch: Uniform | THREE.BufferGeometry, parent: THREE.Object3D) => {
    const mesh = new THREE.Mesh(batch instanceof Uniform ? batch.finish() : batch, cloth);
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const body = part(torso(friendly, shirt, specialist % 2 === 0), spine);
  const drape = friendly ? undefined : tailorTunic(body, shirt);
  const headgear = part(head(friendly), spine);
  const lids = friendly ? undefined : part(closedEyes(), headgear);
  const guard = new Uniform();
  sleeve(guard, friendly, -1, 'shield', shirt);
  const shield = part(guard, spine);
  shield.name = 'face-shield';
  shield.visible = false;
  if (lids) {
    lids.name = 'closed-eyes';
    lids.visible = false;
  }
  const legs = SIDES.map(side => leg(hips, cloth, side, friendly, trousers));
  const rifle = part(shoulders('rifle', friendly, shirt), arms);
  const pistol = part(shoulders('pistol', friendly, shirt), arms);
  const knife = part(shoulders('knife', friendly, shirt), arms);
  let rocket: THREE.Mesh | undefined;
  const flash = muzzleFlash();
  arms.add(flash);
  let cycle = 0, previous = 0;

  function coverFace(raised: boolean) {
    if (shield.visible === raised) return;
    shield.visible = raised;
    if (lids) lids.visible = raised;
    for (const weapon of [rifle, pistol, knife, rocket]) {
      if (!weapon) continue;
      const { geometry } = weapon;
      const start = geometry.drawRange.start;
      geometry.setDrawRange(start, raised ? geometry.userData.gripCount - start : Infinity);
    }
  }

  function update(pose: InfantryPose) {
    const { time, crouch, movement, pitch, ads, recoil, reload, sprint, blind = 0, smoked = 0 } = pose;
    cycle += (time - previous) * (11 + 4.5 * sprint - 2.5 * crouch);
    previous = time;
    const stride = Math.sin(cycle) * movement;
    const sway = Math.cos(cycle) * movement;
    const lowering = Math.sin(reload * Math.PI);
    const breath = Math.sin(2.8 * time) * (1 - movement) * (1 - ads);
    const dip = (26 + 28 * sprint - 17 * crouch) * stride * stride;
    hips.position.set(-0.023 * sway, (922 - 528 * crouch - dip) * 0.001, 0.046 + 0.124 * crouch);
    const left = legs[0].pose(cycle, pose);
    const right = legs[1].pose(cycle, pose);

    body.rotation.set(0, -0.32 + 0.073 * stride, 0.033 + 0.032 * sway);
    const small = pose.weapon === 'pistol';
    rifle.visible = pose.weapon === 'rifle';
    pistol.visible = small;
    knife.visible = pose.weapon === 'knife';
    if (pose.weapon === 'bazooka' && !rocket) {
      rocket = part(shoulders('bazooka', friendly, shirt), arms);
      rocket.name = 'Bazooka';
    }
    if (rocket) {
      rocket.visible = pose.weapon === 'bazooka';
      rocket.geometry.setDrawRange(0, shield.visible ? rocket.geometry.userData.gripCount : Infinity);
    }
    const capStart = pose.suppressed ? 0 : rifle.geometry.userData.capCount;
    rifle.geometry.setDrawRange(capStart, shield.visible ? rifle.geometry.userData.gripCount - capStart : Infinity);
    coverFace(blind > 0 || smoked > 0);
    if (shield.visible) {
      // The head recoils from the flash, then turns away behind the glove.
      // Smoke has a lower guard at the mouth and a short double cough.
      const flinch = THREE.MathUtils.smoothstep(blind, 4.6, 5);
      const lift = THREE.MathUtils.smoothstep(blind, 4.85, 5);
      const cough = blind ? 0 : Math.max(0, Math.sin(5 * time)) * Math.sin(11 * time) ** 4;
      const stagger = Math.sin(5.4 * time) + 0.38 * sway;
      // Keep the head inside its hit volume, even at full stride.
      spine.rotation.set(-0.17 - 0.16 * crouch + flinch * 0.3 - cough * 0.044,
        0.13 * stagger, 0.08 * stagger);
      drape?.(left, right, spine, stride);
      headgear.position.set(8, 755 - cough * 12, -41);
      headgear.rotation.set(-0.25 - cough * 0.1, -0.17 + 0.11 * stagger, 0.08);
      if (blind) {
        shield.position.set(-193, 545, -72);
        shield.rotation.set(-0.05 + 0.05 * sway - 1.28 * lift, -0.06, -0.03 + 0.03 * stagger);
      } else {
        shield.position.set(-212, 517 - 16 * cough, -46);
        shield.rotation.set(-0.13 + 0.04 * sway, 0, -0.26 + 0.03 * stagger);
      }
      arms.position.set(14, 524, -9);
      arms.rotation.set(-0.94 + 0.45 * crouch + 0.16 * stride, -0.25 + 0.09 * sway, 0, 'YXZ');
      flash.visible = false;
      return;
    }
    // Left shoulder leads. Brace further forward in a crouch or sprint;
    // counter-rotate the weapon and head so pitch stays in player space.
    const lean = -0.12 - 0.21 * crouch - 0.105 * sprint + 0.024 * recoil;
    spine.rotation.set(lean, 0, 0);
    drape?.(left, right, spine, stride);
    headgear.position.set(small ? 14 : rocket?.visible ? 22 : 52 + 16 * ads, 767 - 18 * ads + 3 * breath, -35 - 17 * ads);
    headgear.rotation.set(pitch * 0.65 - lean - 0.09 - lowering * 0.27, 0.04, small ? 0 : -0.12);
    if (knife.visible) {
      const { wind, cut, reach } = slashPose(pose.slash ?? 0);
      spine.rotation.x -= 0.16 * reach;
      body.rotation.y += 0.55 * cut - 0.12 * wind;
      arms.position.set(0, 535 + 4 * breath + 68 * reach, -19 - 85 * reach);
      arms.rotation.set(pitch - lean - 0.14 + 0.22 * wind + 0.27 * reach - 0.17 * cut,
        0.12 + 0.76 * cut - 0.21 * wind, -0.12 - 0.33 * cut + 0.08 * stride, 'YXZ');
      flash.visible = false;
      return;
    }
    arms.position.set(0, 548 + 24 * ads + 4 * breath, -11 + 28 * recoil);
    arms.rotation.set(pitch - lean + recoil * 0.09 - lowering * 0.49 - sprint * 0.42,
      0.041 * stride + 0.2 * sprint, -0.53 * lowering + 0.03 * sway, 'XYZ');
    if (rocket?.visible) flash.position.set(197, 154, -778);
    else flash.position.set(small ? 0 : 128, small ? 68 : 74, small ? -706 : -908);
    flash.scale.setScalar(rocket?.visible ? 2 : 1);
    flash.visible = recoil > 0.7 && !(rifle.visible && pose.suppressed);
    flash.rotation.z = time * 65;
  }
  // Let the knees give way first. Fold both arms and the weapon across
  // the chest, instead of leaving the muzzle pointing up out of cover.
  function collapse(t: number, side: number, crouch: boolean) {
    coverFace(false);
    const fall = THREE.MathUtils.smoothstep(t, 0.13, 0.92);
    const bend = (crouch ? 1.23 : 0.34 + 0.8 * THREE.MathUtils.smoothstep(t, 0, 0.56)) * (1 - fall);
    const tilt = Math.PI / 2 * fall;
    const settle = THREE.MathUtils.smoothstep(t, 0, 0.8);
    hips.rotation.x = tilt;
    hips.position.set(0, 0.11 + 0.86 * Math.cos(tilt) * Math.cos(bend) + 0.05 * fall, 0);
    const left = legs[0].buckle(bend, fall, side < 0);
    const right = legs[1].buckle(bend, fall, side > 0);
    spine.rotation.set(-0.19 + 0.09 * fall, 0, 0);
    body.position.z = -28 * settle;
    body.rotation.set(0, -0.32 + (0.32 + side * 0.14) * settle, 0.06 * side * settle);
    drape?.(left, right, spine, 0);
    headgear.position.set(35 * side, 767, -35 + 20 * settle);
    headgear.rotation.set(-0.22, settle * 0.91, -side * 0.11);
    arms.position.set(0, 548, -11 - 65 * settle);
    arms.rotation.set(-1.39 * settle, side * 0.08 * settle, side * 0.27 * settle, 'XYZ');
    flash.visible = false;
    shadow.scale.set(0.19, 0.145 + 0.18 * fall, 1);
  }
  function stand() {
    hips.rotation.x = 0;
    body.position.z = 0;
    shadow.scale.set(0.19, 0.145, 1);
  }
  return { group, update, collapse, stand };
}
