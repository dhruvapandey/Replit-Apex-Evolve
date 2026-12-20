import { Euler } from 'three';
import { Uniform } from './infantryCloth';

/** Cover the whites with a narrow lid and a curved crease when flinching. */
export function closedEyes() {
  const b = new Uniform();
  for (const side of [-1, 1]) {
    b.sew(0x774f38, [side * 32, 4, -112], [
      [-8, 16, 6], [-2, 36, 13], [5, 35, 13], [9, 18, 6],
    ], new Euler(0, -side * 0.34, side * 0.06), 8);
    b.rail(0x30221a, [side * 16, 4, -122], [side * 32, 2, -119], 1.8);
    b.rail(0x30221a, [side * 32, 2, -119], [side * 48, 6, -113], 1.8);
  }
  return b;
}

/** All layers share the character's cloth atlas and one animated head mesh. */
export function wrappedHead() {
  const b = new Uniform();
  const veil = 0x292929;
  // The veil narrows over the jaw, then gathers diagonally at the cheek.
  b.sew(veil, [0, 0, 0], [
    [-152, 123, 125, -4, 0.45], [-128, 142, 169, -15],
    [-111, 151, 177, -17, 0.57, 0.13], [-98, 171, 192, -16, 1.2, 0.13],
    [-77, 174, 193, -11, 0.52, -0.07, 4], [-65, 171, 205, -14, 1.15, -0.13, 8],
    [-48, 173, 202, -12, 0.67, -0.08, 15], [-31, 180, 207, -9, 1.1, 0.05, 23],
    [-16, 175, 208, -8, 1, 0, 23], [-9, 174, 207, -6, 1.3, 0, 18], [-6, 167, 189, -4, 0.42, 0, 13],
    [15, 166, 193, 3], [51, 177, 200, 7], [105, 153, 177, 11],
  ], undefined, 24);

  // Shallow orbital recess, raised bridge and separate lids. The tangent of
  // each lid follows the curvature of the forehead rather than a flat visor.
  b.sew(0x977157, [0, 0, -72], [
    [-19, 80, 43, 3, 0.5], [-8, 130, 81, 0, 1.02, 0, 13], [4, 146, 75, 0, 0.41, 0, 8],
    [15, 146, 87, 0, 0.76, 0, 2], [31, 130, 76, 2, 0.41], [49, 109, 63, 4, 0.26],
  ], undefined, 16);
  for (const side of [-1, 1]) {
    const tilt = new Euler(0, -side * 0.34, side * 0.06);
    b.sew(0x583727, [side * 32, 4, -106], [
      [-8, 22, 8], [-3, 39, 10], [4, 38, 12], [10, 29, 9],
    ], tilt, 8);
    b.sew(0x9f8d7b, [side * 32, 3, -109], [
      [-3, 14, 6], [0, 27, 8], [3, 16, 7],
    ], tilt, 8);
    b.drum(0x201914, [side * 31, 4, -113], 4.4, 2, 'z', 10);
    b.drum(0xb0a396, [side * 31 - 1.5, 4, -114.2], 0.65, 0.6, 'z', 6);
    b.rail(0x35221b, [side * 11, 14, -112], [side * 35, 18, -110], 3.6);
    b.rail(0x35221b, [side * 35, 18, -110], [side * 53, 15, -98], 2.4);
    b.rail(0x39261d, [side * 16, 5, -116], [side * 34, 7, -113], 1.8);
    b.rail(0x39261d, [side * 34, 7, -113], [side * 48, 5, -107], 1.5);
    b.rail(0x3d3a35, [side * 64, -11, -78], [side * 28, -8, -112], 2.5);
    b.rail(0x3d3a35, [side * 28, -8, -112], [0, -4, -126], 2.5);
  }

  // Layer the wrap in opposing directions. Narrow darker turns under the
  // rolled edges keep the seams visible without bright trim or extra passes.
  b.sew(0x655f50, [0, 0, 9], [
    [28, 169, 207, 5, 0.55], [63, 204, 229, 0], [117, 193, 209, 1, 0.71],
    [134, 183, 193, 4], [141, 159, 183, 7, 0.85, 0.07],
    [153, 121, 141, 7, 1.17, 0.09], [161, 88, 98, 12], [169, 45, 51, 16],
  ], undefined, 16);
  b.sew(0x766b56, [0, 0, 6], [
    [30, 184, 215, 0, 0.43, 0.16], [37, 203, 245, 0, 1.12, 0.19],
    [46, 211, 244, 3, 0.94, 0.2], [53, 208, 235, 4, 0.56, 0.24],
    [64, 214, 246, 4, 1.08, 0.28], [93, 202, 218, 5, 0.83, 0.26],
  ], new Euler(-0.09, 0, 0), 16);
  b.sew(0x615b47, [-4, 0, 10], [
    [54, 186, 211, 0, 0.48, -0.34], [64, 224, 248, 1, 0.95, -0.34],
    [74, 226, 252, 0, 1.14, -0.31], [81, 215, 246, 1, 0.61, -0.28],
    [93, 218, 246, 0, 1.02, -0.24], [110, 208, 232, 0, 0.66, -0.22],
    [119, 194, 221, 2, 1.16, -0.19], [127, 172, 192, 3, 0.87, -0.18],
  ], undefined, 16);
  // Knot near the left ear and a loose folded end hanging behind the neck.
  b.sew(0x726852, [-85, 33, 73], [
    [-29, 37, 44], [-12, 62, 55, 4, 0.72], [4, 67, 63], [28, 46, 39],
  ], new Euler(0.24, -0.4, 0.55), 8);
  b.sew(0x605844, [-86, 44, 82], [
    [-260, 51, 18, 57, 0.85, 0.25], [-234, 61, 25, 47], [-192, 71, 29, 47],
    [-151, 56, 36, 33, 0.7], [-131, 73, 44, 37], [-92, 74, 40, 23],
    [-63, 54, 55, 15, 0.61], [-33, 66, 42, 7], [-9, 33, 33],
  ], new Euler(0, -0.32, -0.07), 8);
  return b;
}
