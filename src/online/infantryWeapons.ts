import * as THREE from 'three';
import { ArmorBatch, weatheredPaint } from './armorGeometry';
import { fieldKnife, slashPose } from './infantryKnife';
import type { InfantryWeapon } from './protocol';

/** Interpolated visual state only. Times are seconds, pitch is in radians;
 * reload progresses 0 → 1 (0 idle), all other intensities are normalized. */
export type InfantryPose = {
  weapon: InfantryWeapon;
  /** Remaining seconds of impaired vision for the street model. */
  blind?: number;
  smoked?: number;
  suppressed?: boolean;
  slash?: number;
  ads: number;
  crouch: number;
  reload: number;
  recoil: number;
  movement: number;
  airborne?: number;
  sprint: number;
  time: number;
  pitch: number;
};

// Viewmodel parts use millimetres, looking down -Z along the bore.
const BLACK = 0x171a1e, STEEL = 0x383f47, EDGE = 0x646969, INSET = 0x0c0e10;
const BROWN = 0xa64c25, HONEY = 0xd4783c, IVORY = 0xe6dbbf;
const FABRIC = 0x797353, HIDE = 0x333538, PAD = 0x494942;
const SIDES = [-1, 1];
const { lerp, smoothstep } = THREE.MathUtils;
type Point = [number, number, number];

/** One additive draw, no per-shot allocations or temporary scene lights. */
export function muzzleFlash() {
  const b = new ArmorBatch();
  b.drum(0xfff5bb, [0, 0, -42], 23, 84, 'z', 7);
  b.rail(0xffcd5d, [0, 0, -17], [0, 0, -208], 12);
  for (let i = 0; i < 7; i++) {
    const angle = Math.PI * 2 * i / 7;
    b.rail(0xfe932e, [0, 0, -20],
      [Math.sin(angle) * 64, Math.cos(angle) * 64, -70 - i % 3 * 24], 6);
  }
  const flash = new THREE.Mesh(b.finish(), new THREE.MeshBasicMaterial({
    vertexColors: true, blending: THREE.AdditiveBlending, transparent: true,
    toneMapped: false, depthWrite: false,
  }));
  flash.visible = false;
  return flash;
}

function bake(parts: ArmorBatch, material: THREE.Material, parent: THREE.Object3D) {
  const mesh = new THREE.Mesh(parts.finish(), material);
  parent.add(mesh);
  return mesh;
}

export function suppressor(b: ArmorBatch, [x, y, z]: Point, detailed = false) {
  const sections = detailed ? 24 : 10;
  b.drum(BLACK, [x, y, z - 78], 25, 195, 'z', sections);
  b.drum(STEEL, [x, y, z - 5], 28, 30, 'z', sections);
  b.drum(INSET, [x, y, z - 176], 10, 2, 'z', sections);
  if (!detailed) return;
  for (const dz of [4, 16, 37, 141, 163]) {
    b.drum(dz === 16 ? EDGE : STEEL, [x, y, z - dz], 26.5, 5, 'z', sections);
  }
  for (let i = 0; i < 10; i++) {
    const theta = i * Math.PI / 5;
    b.box(0x282a29, [x + 25 * Math.cos(theta), y + 25 * Math.sin(theta), z - 88],
      [2, 9, 89], [0, 0, theta]);
  }
}

/** Offset sight leaves the street visible past the shoulder tube. The two
 * apertures and the reticle line up at x - 103, y + 44 while aiming. */
export function launcher(b: ArmorBatch, [x, y, z]: Point, detailed = false) {
  const olive = 0x606540, enamel = 0xe3ae38;
  const tube = (color: number, at: number, radius: number, length: number) =>
    b.drum(color, [x, y, z + at], radius, length, 'z', detailed ? 36 : 12);
  tube(olive, -28, 61, 996);
  tube(BLACK, -502, 73, 65);
  tube(INSET, -535, 56, 3);
  tube(enamel, -445, 62, 22);
  tube(enamel, -423, 62, 7);
  tube(0x3f422f, 175, 68, 255);
  tube(BLACK, 441, 76, 84);
  tube(STEEL, 481, 81, 14);
  tube(INSET, 489, 65, 5);
  for (const at of [-344, -79, 37]) tube(BLACK, at, 66, 22);
  b.box(BLACK, [x, y - 88, z], [44, 136, 53], [-0.22, 0, 0], 9);
  b.box(BLACK, [x - 33, y - 58, z - 288], [53, 57, 152], undefined, 9);
  b.box(STEEL, [x - 67, y - 5, z - 82], [68, 26, 75]);
  b.box(BLACK, [x - 103, y + 1, z - 82], [102, 18, 64], undefined, 4);
  for (const side of SIDES) {
    b.box(STEEL, [x - 103 + side * 40, y + 44, z - 82], [8, 83, 26], undefined, 3);
  }
  b.box(STEEL, [x - 103, y + 84, z - 82], [86, 8, 26], undefined, 3);
  if (!detailed) return;
  // Ribbed rubber shoulder pad, safety band and inset access panel.
  for (let i = 0; i < 10; i++) tube(0x35382c, 58 + 25 * i, 70, 12);
  for (const at of [-518, -479, -334, -88, 28]) tube(EDGE, at, at < -400 ? 74 : 67, 4);
  b.box(0x484933, [x - 48, y + 29, z - 210], [21, 69, 172], [0, 0, -0.65], 6);
  b.box(BLACK, [x - 57, y + 35, z - 210], [3, 57, 130], [0, 0, -0.65]);
  for (let i = 0; i < 7; i++) {
    b.box(0x34372c, [x - 58, y + 36, z - 157 - i * 17], [4, 56, 7], [0, 0, -0.65]);
  }
  b.box(BLACK, [x, y + 58, z - 15], [54, 17, 179], undefined, 5);
  b.box(0x636653, [x, y + 66, z - 15], [45, 8, 135], undefined, 3);
  b.box(enamel, [x, y + 70, z - 30], [31, 2, 53]);
  for (let i = 0; i < 5; i++) b.box(BLACK, [x, y + 72, z - 47 + 7 * i], [23, 1, 2 + i % 2]);
  b.drum(STEEL, [x, y + 73, z + 24], 14, 9, 'y');
  b.drum(INSET, [x, y + 78, z + 24], 9, 2, 'y', 6);
  // Traverse knob and front post with a paired aiming chevron.
  b.drum(BLACK, [x - 157, y + 22, z - 82], 22, 24, 'x', 24);
  b.drum(EDGE, [x - 167, y + 22, z - 82], 23, 4, 'x', 24);
  b.box(STEEL, [x - 72, y - 16, z - 344], [74, 19, 18]);
  b.box(BLACK, [x - 103, y + 7, z - 344], [5, 43, 8]);
  for (const s of SIDES) {
    b.rail(enamel, [x - 103, y + 38, z - 344], [x - 103 + s * 9, y + 27, z - 344], 1.5);
    b.box(IVORY, [x - 103 + s * 40, y + 44, z - 68], [6, 2, 1]);
    for (const h of [13, 72]) {
      b.drum(BLACK, [x - 103 + s * 40, y + h, z - 69], 3, 3, 'z', 6);
    }
  }
}

/** Longitudinal, wavy grain on both the top and sides of the furniture. */
function walnut(parts: ArmorBatch, parent: THREE.Group) {
  const size = 128;
  const pixels = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const u = (i % size) / size * Math.PI * 2;
    const v = Math.floor(i / size) / size * Math.PI * 2;
    const ring = v * 9 + 2 * Math.cos(u + v) + Math.cos(2 * u - 2 * v);
    const shade = 206 + 26 * Math.sin(ring) + 20 * Math.sin(ring * 5 + u);
    pixels.set([shade, shade, shade, 255], 4 * i);
  }
  const map = new THREE.DataTexture(pixels, size, size);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.colorSpace = THREE.SRGBColorSpace;
  map.needsUpdate = true;
  const material = new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: 0.48 });
  material.addEventListener('dispose', () => map.dispose());
  const { position, uv } = bake(parts, material, parent).geometry.attributes;
  for (let i = 0; i < position.count; i++) {
    uv.setXY(i, position.getZ(i) / 215, (position.getY(i) + position.getX(i) * 0.7) / 60);
  }
}

/** A chamfered, open reflex hood. The optical axis passes through (0, 88). */
function reflex(b: ArmorBatch) {
  b.box(BLACK, [0, 42, -112], [63, 13, 104], undefined, 3);
  b.box(STEEL, [0, 50, -112], [65, 7, 98], undefined, 2);
  b.box(BLACK, [0, 56, -105], [68, 9, 93], undefined, 3);
  b.box(STEEL, [0, 61, -85], [53, 6, 51], undefined, 2);
  b.box(INSET, [0, 63, -72], [29, 5, 17], undefined, 2);
  b.box(0xfa5125, [0, 65, -73], [7, 2, 4]);
  for (const s of SIDES) {
    b.box(STEEL, [s * 34, 80, -131], [9, 56, 44], undefined, 3);
    b.box(STEEL, [s * 29, 108, -131], [9, 19, 44], [0, 0, s * 0.78], 2);
    b.box(BLACK, [s * 30, 81, -134], [4, 45, 39]);
    b.box(EDGE, [s * 34, 81, -108], [1.2, 39, 1]);
    b.drum(BLACK, [s * 39, 69, -131], 13, 10, 'x', 24);
    b.drum(EDGE, [s * 44, 69, -131], 11, 2, 'x', 24);
    b.drum(STEEL, [s * 45, 69, -131], 9, 2, 'x', 24);
    b.box(INSET, [s * 46, 69, -131], [1, 3, 14], [0.6, 0, 0]);
    b.drum(STEEL, [s * 19, 54, -58], 4, 4, 'z');
    b.drum(INSET, [s * 19, 54, -55], 2, 2, 'z', 6);
  }
  b.box(STEEL, [0, 114, -131], [50, 8, 44], undefined, 3);
  b.box(BLACK, [0, 110, -134], [44, 3, 39]);
  b.box(EDGE, [0, 116, -109], [42, 1, 1]);
  b.box(IVORY, [0, 114, -108], [8, 1.5, 1]);
  // Battery compartment and up/down pushers, visible above the dust cover.
  b.box(INSET, [0, 51, -57], [27, 14, 4], undefined, 2);
  for (const s of SIDES) {
    b.box(STEEL, [s * 6.5, 51, -54], [11, 10, 3], undefined, 1);
    b.box(IVORY, [s * 6.5, 51, -52], [6, 1, 1]);
  }
  b.box(IVORY, [6.5, 51, -52], [1, 6, 1]);
}

/** Rocking, curved steel magazine. Each section is tangent to the same arc. */
function rifleMagazine() {
  const b = new ArmorBatch();
  const arc = 355;
  for (let i = 0; i < 9; i++) {
    const angle = 0.064 * i;
    const rib = (color: number, offset: number, w: number, h: number, d: number) => {
      const r = arc + offset;
      b.box(color, [0, -r * Math.sin(angle), r * Math.cos(angle) - arc],
        [w, h, d], [angle, 0, 0]);
    };
    rib(BLACK, 0, 41, 27, 79);
    for (const z of [-31, -14, 3, 20, 35]) rib(STEEL, z, 44, 25, 6);
    if (i === 8) rib(STEEL, 0, 48, 13, 87);
    if (i === 5) rib(0xb58a4a, 0, 46, 21, 82);
  }
  b.drum(0xb68742, [-7, 14, 0], 7, 63, 'z');
  return b;
}

function rifle(group: THREE.Group, metal: THREE.Material) {
  const b = new ArmorBatch(), wood = new ArmorBatch(), bolt = new ArmorBatch();
  // Stamped lower receiver, rolled top cover, hinge pin and recoil latch.
  b.box(STEEL, [0, -18, -121], [49, 59, 265], undefined, 4);
  b.box(BLACK, [0, 7, -124], [54, 20, 272], undefined, 4);
  b.drum(STEEL, [0, 10, -120], 23, 266, 'z', 24);
  for (const z of [-219, -175, -39, -20, 5]) {
    b.drum(BLACK, [0, 10, z], 24, 7, 'z', 24);
    b.drum(EDGE, [0, 10, z + 3], 24, 1, 'z', 24);
  }
  b.box(INSET, [0, 10, 15], [24, 18, 6], undefined, 3);
  b.box(EDGE, [0, 10, 21], [19, 13, 13], undefined, 3);
  for (let i = -1; i < 2; i++) b.box(STEEL, [0, 10 + i * 3, 28], [13, 1.5, 1]);
  b.box(BLACK, [0, 32, -122], [26, 7, 209]);
  for (let i = 0; i < 18; i++) {
    b.box(STEEL, [0, 37, -24 - i * 11.5], [33, 6, 7], undefined, 1);
  }
  for (const side of SIDES) {
    for (const z of [-223, -202, -75, -36, -11]) {
      b.drum(EDGE, [side * 25, -19, z], 5.5, 4, 'x');
      b.drum(BLACK, [side * 27, -19, z], 3, 2, 'x', 6);
    }
    b.box(BLACK, [side * 24, -22, -145], [4, 18, 73], undefined, 2);
    b.box(STEEL, [side * 26, -22, -145], [2, 13, 68], undefined, 1);
    b.box(EDGE, [side * 26, -10, -145], [2, 1.4, 71]);
  }
  b.box(INSET, [27, 5, -164], [3, 19, 117]);
  bolt.drum(EDGE, [27, 6, -164], 9, 114, 'z');
  bolt.drum(STEEL, [43, 4, -142], 6, 39, 'x');
  bolt.drum(BLACK, [61, 4, -142], 10, 16, 'x');
  b.box(BLACK, [0, -56, -22], [43, 31, 55], undefined, 7);
  wood.box(BROWN, [0, -108, -9], [42, 115, 50], [-0.25, 0, 0], 10);
  wood.box(BROWN, [0, -27, 86], [52, 74, 157], [0.14, 0, 0], 15);
  b.box(BLACK, [0, -16, 23], [57, 64, 22], undefined, 6);
  b.box(STEEL, [0, -84, -83], [22, 6, 82]);
  b.box(STEEL, [0, -66, -121], [22, 38, 7]);
  b.rail(BLACK, [0, -46, -75], [0, -75, -83], 5);

  // Paired wood handguards, vent slots and a stepped gas block.
  b.drum(BLACK, [0, 0, -425], 13, 380, 'z');
  b.drum(STEEL, [0, 25, -351], 15, 236, 'z');
  wood.box(HONEY, [0, -14, -339], [58, 50, 177], undefined, 15);
  wood.box(BROWN, [0, 22, -339], [49, 30, 165], undefined, 11);
  for (const z of [-256, -421]) {
    b.box(STEEL, [0, 1, z], [62, 81, 14], undefined, 6);
    b.drum(BLACK, [0, 0, z], 33, 18, 'z');
  }
  for (let i = 0; i < 5; i++) {
    b.box(BLACK, [0, 9, -284 - i * 28], [53, 10, 18], undefined, 4);
  }
  b.rail(STEEL, [0, 26, -463], [0, 0, -486], 15);
  b.drum(STEEL, [0, 0, -475], 19, 38, 'z');
  b.drum(BLACK, [0, 0, -555], 18, 34, 'z');
  b.box(STEEL, [0, 19, -555], [22, 38, 24], undefined, 4);
  for (const s of SIDES) b.box(BLACK, [s * 11, 46, -555], [5, 23, 21], [0, 0, -s * 0.2]);
  b.box(STEEL, [0, 43, -555], [4, 23, 5]);
  b.drum(STEEL, [0, 0, -618], 18, 66, 'z');
  for (const z of [-596, -617, -638]) b.drum(BLACK, [0, 0, z], 19, 9, 'z');
  reflex(b);
  bake(b, metal, group);
  walnut(wood, group);

  const glass = new THREE.Mesh(new THREE.PlaneGeometry(56, 48),
    new THREE.MeshBasicMaterial({ color: 0x72dee5, transparent: true, opacity: 0.09, depthWrite: false }));
  glass.position.set(0, 86, -130);
  group.add(glass);
  return { action: bake(bolt, metal, group), mag: bake(rifleMagazine(), metal, group) };
}

function pistol(group: THREE.Group, metal: THREE.Material) {
  const slide = new ArmorBatch(), frame = new ArmorBatch(), clip = new ArmorBatch();
  frame.box(BLACK, [0, -23, -106], [40, 26, 221], undefined, 5);
  frame.box(PAD, [0, -87, -27], [46, 126, 59], [-0.18, 0, 0], 12);
  frame.box(BLACK, [0, -86, -25], [47, 84, 53], [-0.18, 0, 0], 9);
  frame.box(STEEL, [0, -65, -85], [24, 8, 79], undefined, 3);
  frame.box(STEEL, [0, -48, -121], [24, 38, 8], [-0.22, 0, 0], 3);
  frame.rail(BLACK, [0, -33, -80], [0, -56, -87], 5);
  frame.drum(BLACK, [0, 0, -153], 13, 157, 'z');
  frame.box(STEEL, [0, 8, -112], [31, 26, 43], undefined, 3);
  for (let i = 0; i < 5; i++) frame.box(BLACK, [0, -37, -143 - 14 * i], [44, 8, 9]);
  slide.box(STEEL, [0, 3, -106], [44, 37, 227], undefined, 6);
  slide.box(INSET, [0, 20, -108], [25, 4, 206]);
  slide.box(EDGE, [0, 22, -112], [28, 4, 44], undefined, 2);
  slide.box(INSET, [0, 3, 7], [31, 31, 5], undefined, 4);
  for (let i = 0; i < 6; i++) slide.box(STEEL, [0, -6 + 4 * i, 10], [25, 2, 2]);
  for (const s of SIDES) {
    for (const start of [-6, -170]) {
      for (let i = 0; i < 7; i++) {
        slide.box(BLACK, [s * 22, 3, start - i * 6], [3, 29, 3], [0.22, 0, 0]);
      }
    }
    slide.box(BLACK, [s * 14, 28, -10], [15, 17, 22], undefined, 2);
    slide.drum(IVORY, [s * 13, 32, 2], 3.5, 3, 'z');
    frame.drum(EDGE, [s * 21, -19, -43], 5, 4, 'x');
  }
  slide.box(BLACK, [0, 29, -202], [9, 15, 14]);
  // At full ADS the three sight marks share one projected horizontal line.
  slide.box(0x8cfdb6, [0, 27, -194], [5, 8, 2]);
  clip.box(STEEL, [0, 47, -9], [34, 115, 45], [-0.18, 0, 0], 4);
  clip.box(BLACK, [0, -7, 0], [54, 18, 69], undefined, 5);
  bake(frame, metal, group);
  return { action: bake(slide, metal, group), mag: bake(clip, metal, group) };
}

/** Arm is in wrist-local space, extending toward the elbow (+Z). */
function forearm(material: THREE.Material, parent: THREE.Group) {
  const b = new ArmorBatch();
  b.drum(HIDE, [0, 0, 54], 43, 126, 'z');
  b.drum(FABRIC, [0, 0, 225], 61, 266, 'z');
  b.drum(PAD, [0, 0, 80], 52, 30, 'z');
  for (const z of [8, 49, 56]) b.drum(BLACK, [0, 0, z], 45, 4, 'z');
  for (let i = 0; i < 4; i++) {
    b.drum(i % 2 ? 0x655f48 : 0x908563, [0, 0, 104 + 46 * i], 64, 18 + i * 3, 'z', 12);
  }
  b.box(BLACK, [0, 43, 34], [47, 9, 45], undefined, 4);
  b.box(STEEL, [0, 47, 34], [32, 5, 31], undefined, 2);
  for (const x of [-5, 6]) b.box(0xe8c484, [x, 50, 34], [5, 2, 18], [0, -0.4, 0]);
  return bake(b, material, parent);
}

function triggerHand(material: THREE.Material, parent: THREE.Group) {
  const b = new ArmorBatch();
  b.box(HIDE, [38, -89, -12], [54, 91, 100], [-0.22, 0, -0.14], 21);
  b.box(PAD, [43, -83, 12], [55, 75, 62], [-0.29, 0, 0], 18);
  b.box(HIDE, [-11, -64, 5], [88, 30, 41], [0, -0.4, 0.1], 13);
  b.box(HIDE, [-31, -60, -28], [28, 29, 63], [0.3, 0, 0], 12);
  for (let i = 0; i < 4; i++) {
    const y = -60 - i * 25, z = i ? -53 + i * 4 : -79;
    b.box(HIDE, [30, y, z + 13], [29, 26, 63], [0, 0.43, 0], 11);
    b.box(PAD, [3, y, z], [65, 25, 28], [0, 0.24, 0], 11);
  }
  bake(b, material, parent);
}

function supportHand(material: THREE.Material, parent: THREE.Group) {
  const b = new ArmorBatch();
  b.box(HIDE, [-43, -18, 4], [51, 78, 116], [-0.08, 0.12, 0.28], 21);
  b.box(PAD, [-62, -20, 2], [25, 57, 93], [0, 0.13, 0.32], 11);
  b.box(HIDE, [-46, 8, 9], [35, 44, 96], [0.29, 0, 0.12], 15);
  b.box(PAD, [-42, 21, -32], [30, 30, 52], [0, -0.18, 0], 13);
  for (let i = 0; i < 4; i++) {
    const z = -37 + i * 25;
    b.box(HIDE, [-6, -43, z], [86, 33, 27], [0, 0.06, 0.12], 12);
    b.box(PAD, [37, -18 + i * -1.5, z], [26, 58 - i * 4, 26], [0, 0, 0.1], 11);
    b.box(BLACK, [-66, -33, z], [23, 25, 20], [0.05, 0, 0.33], 8);
  }
  return bake(b, material, parent);
}

function makeWeapon(sidearm: boolean, metal: THREE.Material, cloth: THREE.Material) {
  const root = new THREE.Group();
  const { action, mag } = sidearm ? pistol(root, metal) : rifle(root, metal);
  let silencer: THREE.Mesh | undefined;
  if (!sidearm) {
    const cap = new ArmorBatch();
    suppressor(cap, [0, 0, -652], true);
    silencer = bake(cap, metal, root);
    silencer.name = 'AK suppressor';
  }
  const flash = muzzleFlash();
  flash.position.z = sidearm ? -232 : -652;
  root.add(flash);
  const support = supportHand(cloth, root);
  const left = forearm(cloth, root);
  const right = forearm(cloth, root);
  triggerHand(cloth, root);
  right.position.set(60, -104, 20);
  right.rotation.set(0.56, 0.47, 0);

  const grip: Point = sidearm ? [-23, -107, -45] : [0, -7, -337];
  const elbow = new THREE.Vector3(-290, -260, 12);
  const direction = new THREE.Vector3();
  const back = new THREE.Vector3(0, 0, 1);
  function animate({ reload, recoil, time, suppressed }: InfantryPose) {
    const reach = smoothstep(reload, 0, 0.18) - smoothstep(reload, 0.69, 0.92);
    const drop = smoothstep(reload, 0.18, 0.4) - smoothstep(reload, 0.46, 0.68);
    const pull = smoothstep(reload, 0.72, 0.8) - smoothstep(reload, 0.8, 0.88);
    mag.position.set(-15 * drop, (sidearm ? -150 : -49) - 305 * drop,
      (sidearm ? -15 : -173) + drop * (sidearm ? 52 : -71));
    mag.rotation.x = drop * (sidearm ? -0.16 : 0.29);
    action.position.z = Math.max(pull, recoil * recoil) * (sidearm ? 42 : 89);
    // The supporting hand travels with the magazine, elbow stays below the frame.
    const across = Math.sin(Math.PI * reach);
    support.position.set(lerp(grip[0], mag.position.x, reach) - 53 * across,
      lerp(grip[1], mag.position.y - (sidearm ? 30 : 81), reach) - 74 * across,
      lerp(grip[2], mag.position.z - (sidearm ? 0 : 15), reach));
    support.rotation.x = lerp(sidearm ? -1.05 : -0.04, -1.44 + mag.rotation.x, reach);
    left.position.copy(support.position);
    left.position.x -= 63;
    left.position.y -= 42;
    left.position.z += sidearm ? 17 : 30;
    direction.subVectors(elbow, left.position);
    left.scale.z = Math.max(1, direction.length() / 320);
    left.quaternion.setFromUnitVectors(back, direction.normalize());
    if (silencer) silencer.visible = !!suppressed;
    flash.visible = recoil > 0.7 && !silencer?.visible;
    flash.rotation.z = time * 65;
    flash.scale.setScalar(0.76 + 0.22 * Math.sin(time * 48));
  }
  return { root, animate };
}

function makeLauncher(metal: THREE.Material, cloth: THREE.Material) {
  const root = new THREE.Group();
  root.name = 'Bazooka';
  const tube = new ArmorBatch();
  launcher(tube, [0, 0, 0], true);
  bake(tube, metal, root);
  const flash = muzzleFlash();
  flash.position.z = -539;
  flash.scale.setScalar(2);
  root.add(flash);
  triggerHand(cloth, root);
  supportHand(cloth, root).position.set(-43, -44, -277);
  const left = forearm(cloth, root), right = forearm(cloth, root);
  left.position.set(-106, -83, -245);
  left.rotation.set(0.51, -0.55, 0);
  right.position.set(60, -104, 20);
  right.rotation.set(0.56, 0.47, 0);
  return { root, flash };
}

function makeKnife(metal: THREE.Material, cloth: THREE.Material) {
  const root = new THREE.Group(), grip = new THREE.Group();
  root.add(grip);
  const blade = new ArmorBatch();
  fieldKnife(blade, [0, 0, 0], true);
  bake(blade, metal, grip);

  // Closed fist around the hilt. Thumb folds back over the index finger.
  const fist = new ArmorBatch(), guard = new ArmorBatch();
  fist.box(HIDE, [28, 0, 8], [55, 105, 88], undefined, 21);
  fist.box(PAD, [43, 0, 0], [37, 85, 72], undefined, 15);
  fist.box(HIDE, [0, 15, 29], [75, 76, 37], undefined, 16);
  fist.box(HIDE, [-26, 33, 6], [31, 28, 74], [0.23, -0.13, 0], 12);
  fist.box(PAD, [-35, 40, -15], [20, 27, 39], [0.22, -0.27, 0], 8);
  for (let i = 0; i < 4; i++) {
    const y = 37 - i * 24;
    fist.box(HIDE, [3, y, -33], [76 - 3 * i, 24, 32], [0, -0.07, 0], 11);
    fist.box(PAD, [-25, y, -15], [26, 23, 44], [0, -0.24, 0], 9);
    fist.box(BLACK, [40, y, -35], [23, 20, 23], [0, 0.5, 0], 7);
  }
  bake(fist, cloth, grip);

  // Open off-hand, fingers relaxed and slightly curled toward the palm.
  guard.box(HIDE, [0, 0, -40], [94, 52, 114], undefined, 23);
  guard.box(PAD, [1, 23, -42], [75, 18, 69], undefined, 8);
  guard.box(HIDE, [47, -7, -49], [40, 46, 72], [0, -0.53, 0], 17);
  guard.box(PAD, [65, -16, -85], [31, 34, 55], [-0.3, -0.22, 0], 13);
  for (let i = 0; i < 4; i++) {
    const x = 33 - i * 22, z = -99 + (i === 3 ? 18 : i === 1 ? -4 : 0);
    guard.box(BLACK, [x, 17, -79], [20, 25, 27], [0.31, 0, 0], 7);
    guard.box(HIDE, [x, -2, z], [22, 31, 53], [-0.16, (i - 1) * 0.08, 0], 10);
    guard.box(PAD, [x + 3 - 3 * i, -21, z - 33], [20, 25, 44], [-0.81, 0, 0], 9);
  }
  const free = bake(guard, cloth, root);
  const left = forearm(cloth, root), right = forearm(cloth, root);
  const axis = new THREE.Vector3(0, 0, 1), direction = new THREE.Vector3();
  function sleeve(arm: THREE.Mesh, side: number) {
    direction.set(side * 276, -316, -34).sub(arm.position);
    arm.scale.z = Math.max(1, direction.length() / 330);
    arm.quaternion.setFromUnitVectors(axis, direction.normalize());
  }
  function animate(pose: InfantryPose, sway: number, rise: number) {
    const { wind, cut, reach } = slashPose(pose.slash ?? 0);
    const run = pose.sprint * (1 - reach);
    grip.position.set(236 + 11 * sway + 47 * wind - 303 * cut - 30 * reach,
      -178 + rise + 38 * wind + 115 * reach - 20 * cut - 34 * run,
      -405 + 30 * wind - 185 * reach - 16 * cut);
    grip.rotation.set(-1.18 + 0.16 * wind - 0.47 * cut + 0.05 * reach + 0.12 * run,
      0.63 - 0.35 * wind + 0.49 * cut + 0.29 * run, 0.13 + sway * 0.04, 'YXZ');
    right.position.set(24, -42, 20).applyQuaternion(grip.quaternion).add(grip.position);
    free.position.set(-207 - 19 * sway - 42 * cut, -207 - rise - 66 * cut - 21 * run, -392 + 85 * cut);
    free.rotation.set(0.34, -0.4, -0.57 + sway * 0.07);
    left.position.copy(free.position);
    sleeve(left, -1);
    sleeve(right, 1);
  }
  return { root, animate };
}

/** Render in camera space, vertical FOV 62°, near = 0.01. The optical axis
 * remains still at full ADS; bob and breathing apply to the hip pose only. */
export function createViewWeapon() {
  const group = new THREE.Group();
  const metal = weatheredPaint(), cloth = weatheredPaint();
  metal.map!.repeat.setScalar(1 / 100);
  metal.roughness = 0.45;
  cloth.map!.repeat.setScalar(1 / 54);
  cloth.roughness = 0.92;
  cloth.metalness = 0;
  const longGun = makeWeapon(false, metal, cloth);
  const sidearm = makeWeapon(true, metal, cloth);
  const knife = makeKnife(metal, cloth);
  const rocket = makeLauncher(metal, cloth);
  group.add(longGun.root, sidearm.root, knife.root, rocket.root);

  function update(pose: InfantryPose) {
    const { time, ads, movement, recoil, reload, crouch } = pose;
    const small = pose.weapon === 'pistol';
    const active = small ? sidearm : longGun;
    sidearm.root.visible = small;
    longGun.root.visible = pose.weapon === 'rifle';
    knife.root.visible = pose.weapon === 'knife';
    rocket.root.visible = pose.weapon === 'bazooka';
    const cycle = time * 11;
    const loading = smoothstep(reload, 0, 0.2) - smoothstep(reload, 0.71, 1);
    const hip = 1 - ads;
    const run = pose.sprint * hip * (1 - loading);
    const sway = movement * Math.sin(cycle) * hip;
    const rise = (movement * Math.cos(2 * cycle) * 6 + Math.sin(time * 2.4) * 2) * hip;
    const kick = recoil * (small ? 1.4 : 1) * (1 - 0.64 * ads);
    group.scale.setScalar(0.001);
    if (rocket.root.visible) {
      group.position.set(
        (lerp(213, 103, ads) + 12 * sway) * 0.001,
        (lerp(-162, -44, ads) + rise - 42 * run + 11 * kick) * 0.001,
        (lerp(-307, -231, ads) + 58 * kick) * 0.001,
      );
      group.rotation.set(0.05 * hip + kick * 0.12 - run * 0.21,
        0.14 * hip + run * 0.18, -0.035 * hip + sway * 0.03 + run * 0.12, 'YXZ');
      rocket.flash.visible = recoil > 0.7;
      rocket.flash.rotation.z = time * 37;
      return;
    }
    if (knife.root.visible) {
      group.position.set(0, 0, 0);
      group.rotation.set(0, 0, 0);
      knife.animate(pose, sway, rise);
      return;
    }
    group.position.set(
      ((small ? 119 : 168) * hip + 11 * sway - run * 16 - loading * 31) * 0.001,
      (lerp(small ? -133 : -165, small ? -40 : -88, ads) + rise + 7 * crouch * hip
        - 49 * run + loading * 114 + kick * 8) * 0.001,
      (lerp(small ? -353 : -268, small ? -321 : -159, ads) + kick * 38 - loading * 82) * 0.001,
    );
    group.rotation.set(0.042 * hip + kick * 0.095 - run * 0.22 + loading * 0.19,
      0.11 * hip + run * 0.45 + loading * 0.35,
      -0.052 * hip + sway * 0.036 - loading * 0.87 + run * 0.25, 'YXZ');
    active.animate(pose);
  }
  return { group, update };
}
