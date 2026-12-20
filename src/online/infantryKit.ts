import { Euler } from 'three';
import { CAMO, Uniform, type Point } from './infantryCloth';
import { wrappedHead } from './infantryHead';

export const SIDES = [-1, 1];
export const BLACK = 0x191c1c, DARK = 0x343733, EDGE = 0x63645c;
export const WEB = 0x776d50, SAND = 0xad9d79, STRAP = 0x514c39;
export const KURTA = 0xb2966f, SCARF = 0xa03723, TROUSERS = 0x82725b;
// Keep a common red armband and scarf but give the eight specialists
// recognisable, related field colours without creating a material per piece.
export const FIELD_DYES = [
  [KURTA, TROUSERS], [0x626453, 0x56513e], [0xb9ac92, 0x776952], [0x756557, 0x4e473e],
  [0x766f5a, 0x574d3e], [0x514e48, 0x474740], [0x84766a, 0x504941], [0x8a855f, 0x5c5a45],
];
const ORIGIN: Point = [0, 0, 0];

export function head(friendly: boolean) {
  if (!friendly) return wrappedHead();
  const b = new Uniform();
  // Close-fitting knit mask. The folds bridge the jaw and cheekbones, leaving
  // a recessed eye slit between the brow and the raised bridge of the nose.
  b.sew(DARK, ORIGIN, [
    [-146, 90, 102, -29, 0.48], [-129, 141, 153, -29], [-106, 156, 179, -23],
    [-79, 173, 191, -18, 0.63, 0.12], [-64, 184, 200, -19], [-28, 184, 210, -12],
    [18, 191, 215, -3, 0.55], [65, 197, 230], [110, 182, 221, 6],
    [142, 146, 177, 11], [160, 88, 103, 13], [166, 22, 41, 18],
  ], undefined, 16);
  for (const s of SIDES) {
    const angle: Point = [0, -s * 0.41, s * 0.05];
    b.box(BLACK, [s * 37, 5, -103], [84, 39, 22], angle, 10);
    b.box(0x917966, [s * 35, 2, -116], [58, 17, 5], angle);
    b.box(BLACK, [s * 35, 2, -119], [23, 15, 5], angle);
    b.rail(DARK, [s * 68, -20, -85], [0, -3, -129], 9);
  }

  // High-cut helmet, rim, rear tensioner, rails and suspended ear cups.
  b.sew(BLACK, ORIGIN, [[22, 225, 263], [36, 244, 280], [50, 243, 276]]);
  b.sew(CAMO, ORIGIN, [
    [34, 245, 281, 1, 0.56], [43, 247, 285], [81, 240, 275],
    [115, 215, 253], [142, 171, 212], [159, 118, 153], [169, 47, 66],
  ], undefined, 16);
  b.box(STRAP, [0, 55, 133], [119, 74, 35], [0.17, 0, 0], 12);
  b.box(DARK, [0, 49, 151], [106, 50, 12], [0.17, 0, 0], 5);
  b.box(SAND, [0, 48, 158], [58, 17, 4], [0.17, 0, 0]);
  b.box(DARK, [0, 79, -134], [74, 76, 23], [-0.26, 0, 0], 7);
  b.box(BLACK, [0, 81, -145], [49, 43, 14], [-0.26, 0, 0]);
  for (const s of SIDES) {
    b.rail(STRAP, [s * 47, 154, 43], [s * 80, 99, 96], 9);
    b.rail(STRAP, [s * 80, 99, 96], [s * 88, 41, 95], 9);
    b.rail(DARK, [s * 105, 53, 51], [s * 51, 12, 113], 15);
    b.box(STRAP, [s * 116, 57, -12], [17, 38, 119], [0.11, 0, s * 0.08], 7);
    for (const z of [-51, -16, 37]) b.drum(BLACK, [s * 126, 59, z], 7, 6, 'x', 6);
    b.sew(0x4b4e38, [s * 99, -1, 9], [
      [-68, 22, 47], [-56, 54, 91], [-5, 70, 113], [25, 54, 101], [36, 23, 70],
    ], undefined, 8);
    b.rail(DARK, [s * 121, 42, 21], [s * 135, -19, 25], 7);
    b.drum(BLACK, [s * 135, -19, 25], 13, 9, 'x', 8);
    b.rail(STRAP, [s * 90, -21, -42], [s * 50, -121, -91], 10);
    b.box(DARK, [s * 41, 5, -117], [91, 48, 23], [0, -s * 0.37, 0], 11);
    b.box(0x292b28, [s * 41, 7, -124], [84, 39, 21], [0, -s * 0.37, 0], 10);
  }
  b.rail(BLACK, [-128, -18, -2], [-110, -82, -110], 5);
  b.rail(BLACK, [-110, -82, -110], [-52, -86, -147], 5);
  b.box(BLACK, [-39, -86, -147], [43, 19, 20], undefined, 5);
  return b;
}

export function torso(friendly: boolean, shirt = KURTA, radio = false) {
  const b = new Uniform();
  const fabric = friendly ? CAMO : shirt;
  if (friendly) b.sew(CAMO, ORIGIN, [
    [-93, 207, 155, 23, 0.47], [-60, 346, 224, 19], [14, 377, 249, 9],
    [71, 359, 238],
  ]);
  b.sew(fabric, ORIGIN, [
    [59, 366, 233],
    [88, 339, 224, 2, 0.72], [134, 372, 244, 2, 1.1, 0.06],
    [151, 329, 215, 2, 0.45, 0.09], [188, 350, 252, 0, 1.12],
    [224, 340, 230, 0, 0.72, -0.1], [292, 372, 256, 2, 1.1, 0.11],
    [315, 359, 239, 0, 0.73, 0.12], [376, 399, 274],
    [465, 428, 271], [521, 448, 236], [562, 408, 216],
    [591, 297, 191, -18], [621, 181, 172, -33], [683, 157, 165, -50, 0.6],
  ], undefined, 16);
  if (friendly) {
    b.sew(DARK, ORIGIN, [[34, 388, 268], [48, 397, 275], [99, 380, 264], [106, 364, 244]]);
    b.box(EDGE, [0, 76, -136], [78, 52, 14]);
    b.box(BLACK, [0, 76, -146], [46, 32, 9]);
    carrier(b);
  } else {
    // Short field vest over the sand-colored tunic. The red scarf and arm
    // band identify this fictional unit at a distance.
    b.sew(0x49453c, ORIGIN, [
      [129, 386, 281, 0, 0.6], [139, 402, 290], [154, 402, 286, 0, 0.71],
      [210, 376, 268], [306, 409, 301], [337, 395, 295, 0, 0.7, 0.08],
      [350, 412, 300], [444, 441, 302], [494, 401, 270], [548, 340, 194],
    ], undefined, 16);
    for (const side of SIDES) {
      // Webbing follows both shoulders to the chest rig.
      b.box(0x524e41, [side * 124, 532, -4], [70, 92, 231], [0, 0, -side * 0.32], 27);
      for (const face of SIDES) {
        b.box(0x675f4c, [side * 126, 438, face * 113], [54, 185, 33], [face * -0.14, side * face * 0.38, side * 0.07], 11);
        b.box(DARK, [side * 126, 425, face * 134], [58, 45, 17], [0, side * face * 0.38, 0], 6);
        b.box(0x928264, [side * 126, 428, face * 144], [41, 20, 5], [0, side * face * 0.38, 0]);
      }
      for (let row = 0; row < 3; row++) {
        b.box(STRAP, [side * (184 + row * 6), 219 + row * 39, 0], [18, 23, 87], undefined, 8);
      }
    }
    b.box(BLACK, [0, 404, -150], [78, 188, 17]);
    b.box(shirt, [0, 411, -158], [63, 178, 9]);
    for (const y of [358, 415, 472]) b.drum(STRAP, [0, y, -165], 6, 5, 'z', 6);
    for (const s of SIDES) {
      b.box(BLACK, [s * 26, 367, s * 131], [64, 503, 28], [0, 0, s * 0.63], 12);
      b.box(0x836b4a, [s * 26, 367, s * 147], [47, 497, 14], [0, 0, s * 0.63]);
      b.box(DARK, [s * 93, 276, s * 156], [72, 62, 16], [0, 0, s * 0.63]);
    }
    b.box(STRAP, [137, 119, 99], [216, 180, 128], [0.11, 0.56, -0.22], 36);
    b.box(WEB, [152, 147, 143], [218, 90, 57], [0.11, 0.56, -0.22], 16);
    // Webbing down the back and an offset field radio on some specialists.
    for (const y of [210, 255, 300, 345]) {
      b.box(STRAP, [0, y, 147], [159, 24, 11]);
      for (const s of SIDES) b.box(STRAP, [s * 128, y, 116], [96, 24, 12], [0, s * 0.52, 0]);
    }
    if (radio) {
      b.box(DARK, [-129, 322, 151], [79, 203, 72], [0.04, -0.46, 0.09], 10);
      b.box(STRAP, [-121, 267, 168], [97, 136, 89], [0.04, -0.46, 0.09], 14);
      b.rail(BLACK, [-153, 400, 150], [-212, 711, 137], 5);
      b.rail(BLACK, [-120, 415, 160], [-89, 569, 114], 6);
      b.rail(BLACK, [-89, 569, 114], [-117, 601, -16], 6);
    }
    b.sew(0x74362a, [0, 0, -28], [
      [511, 269, 279, -23, 0.45, -0.25], [538, 320, 323, -17, 0.81, -0.2],
      [561, 299, 325, -12, 0.5, -0.12], [584, 326, 329, -6, 1.2, -0.09],
      [612, 308, 303, 0, 0.62, 0.11], [641, 283, 293, 0, 1, 0.08],
      [678, 243, 255, -23, 0.7, -0.09],
    ]);
    for (const [y, slope, w, d] of [[545, -0.18, 324, 333], [554, -0.15, 319, 336], [620, 0.1, 310, 315]]) {
      b.sew(0x976549, [0, 0, -28], [
        [y, w, d, y < 600 ? -16 : 0, 0.82, slope],
        [y + 4, w, d, y < 600 ? -16 : 0, 0.9, slope],
      ]);
    }
    b.sew(0x74362a, [-120, 512, 120], [
      [-165, 64, 23, 28, 0.67, 0.21], [-82, 80, 43, 37], [49, 56, 66, -14],
    ], new Euler(0, 0, -0.25), 8);
  }
  for (const x of [-96, 0, 96]) {
    b.box(BLACK, [x, 305, -181], [74, 124, 37]);
    b.box(friendly ? WEB : DARK, [x, 239, -173], [89, 147, 86], undefined, 14);
    b.box(friendly ? SAND : STRAP, [x, 264, -217], [67, 62, 10]);
    b.box(BLACK, [x, 243, -223], [29, 16, 8]);
    if (!friendly) {
      b.box(0x665b49, [x, 209, -217], [28, 69, 7]);
      b.box(DARK, [x, 206, -222], [14, 51, 4]);
      b.box(0x6e664f, [x, 284, -221], [50, 5, 4]);
      b.box(0x685f4c, [x, 318, -201], [82, 21, 8]);
    }
  }
  return b;
}

function carrier(b: Uniform) {
  // Curved carrier narrows between the shoulder blades. The exposed rows
  // and stitching remain visible around the radio and the utility pouch.
  b.sew(0x50503b, ORIGIN, [
    [168, 335, 273, 0, 0.46], [192, 383, 327], [365, 414, 333],
    [430, 394, 339], [510, 324, 314], [546, 229, 270],
  ], undefined, 16);
  b.sew(WEB, [0, 0, -32], [
    [567, 291, 246], [596, 273, 242, 0, 0.56, 0.06],
    [608, 277, 254, -4, 1.1], [643, 235, 213, -11, 0.7],
  ]);
  for (const s of SIDES) {
    b.box(STRAP, [s * 132, 546, -5], [78, 95, 234], [0, 0, -s * 0.24], 31);
    b.box(WEB, [s * 129, 509, 106], [74, 170, 58], [0.29, 0.26 * s, -0.12 * s], 17);
    b.box(SAND, [s * 131, 492, 136], [46, 110, 10], [0.28, 0.26 * s, -0.12 * s]);
    b.box(DARK, [s * 130, 479, 146], [65, 35, 21], [0.25, 0.26 * s, -0.12 * s]);
    b.box(WEB, [s * 129, 505, -108], [67, 166, 62], [-0.33, s * 0.26, -0.16 * s], 19);
    b.box(DARK, [s * 126, 477, -144], [53, 54, 27]);
    b.box(STRAP, [s * 179, 260, 0], [69, 142, 174], undefined, 23);
  }
  for (let row = 0; row < 5; row++) {
    for (let col = -2; col <= 2; col++) {
      b.box(row % 2 ? WEB : 0x887f60, [col * 48, 249 + row * 48, 168 - col * col * 5],
        [44, 23, 13], [0, col * 0.17, 0]);
    }
  }
  b.box(STRAP, [0, 503, 156], [165, 55, 18], [0.19, 0, 0], 7);
  b.box(0x938b68, [0, 510, 168], [119, 19, 8], [0.19, 0, 0]);
  b.rail(BLACK, [-58, 464, 172], [58, 464, 172], 10);
  // Offset radio, aerial and cable hand-routed over the left shoulder.
  b.box(DARK, [-138, 321, 153], [83, 219, 87], [0.06, -0.61, 0.1], 12);
  b.box(WEB, [-139, 276, 171], [102, 128, 96], [0.06, -0.61, 0.1], 17);
  b.drum(BLACK, [-149, 441, 170], 16, 41, 'y', 8);
  b.rail(BLACK, [-175, 398, 153], [-214, 689, 130], 6);
  b.rail(BLACK, [-214, 689, 130], [-246, 811, 128], 4);
  b.rail(DARK, [-104, 403, 198], [-90, 562, 139], 8);
  b.rail(DARK, [-90, 562, 139], [-128, 597, 87], 8);
  b.rail(DARK, [-128, 597, 87], [-136, 589, -83], 8);
  // Soft utility pouch with twin cinches.
  b.sew(WEB, [66, 0, 190], [
    [166, 119, 81, 0, 0.56], [189, 176, 115], [234, 188, 124],
    [258, 169, 111, 0, 0.59, 0.1], [272, 194, 130, 0, 1.13], [331, 148, 100],
  ], new Euler(0.04, 0.24, 0.04));
  for (const x of [10, 89]) {
    b.box(STRAP, [x, 245, 260 - x * 0.18], [26, 145, 17], [0.02, 0.25, 0.04]);
    b.box(BLACK, [x, 234, 269 - x * 0.18], [35, 47, 15], [0, 0.25, 0.04]);
    b.box(SAND, [x, 240, 278 - x * 0.18], [21, 21, 6], [0, 0.25, 0.04]);
  }
  b.box(0x625c43, [-70, 51, 137], [172, 124, 110], [0.07, -0.28, -0.11], 26);
  b.box(WEB, [-79, 79, 176], [167, 54, 45], [0.07, -0.28, -0.11], 12);
  b.box(STRAP, [102, 64, 115], [101, 119, 90], [0.06, 0.42, 0.12], 19);
}
