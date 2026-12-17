import * as THREE from 'three';
import type { ArmorBatch } from './armorGeometry';
import type { Point } from './infantryCloth';

const GRAPHITE = 0x222831, OXIDE = 0x4f5a60, EDGE = 0xdce6ee, BRASS = 0xcc8a43;

/** A single profile for street models and the first-person rig. +Y points
 * to the tip, -Z toward the cutting edge. Separate facets catch the light
 * along the grind as the wrist turns, even on the untextured street model. */
export function fieldKnife(b: ArmorBatch, [x, y, z]: Point, detailed = false) {
  const at = (u: number, v: number, w: number): Point => [x + u, y + v, z + w];
  b.box(GRAPHITE, at(0, 0, 0), [35, 147, 48], undefined, 11);
  b.box(OXIDE, at(0, -72, 1), [37, 16, 51], undefined, 5);
  b.box(GRAPHITE, at(0, 73, -7), [36, 14, 87], undefined, 5);
  b.box(BRASS, at(0, 63, 0), [35, 5, 49]);
  b.box(OXIDE, at(0, 80, 1), [19, 10, 48], undefined, 3);
  if (detailed) {
    for (let i = -2; i <= 2; i++) b.box(0x13171b, at(0, 22 * i, 0), [37, 9, 49], undefined, 4);
    for (const v of [-56, 55]) {
      b.drum(BRASS, at(0, v, 0), 5, 37, 'x', 12);
      b.drum(GRAPHITE, at(0, v, 0), 3, 38, 'x', 6);
    }
    for (let i = 0; i < 6; i++) b.box(GRAPHITE, at(0, 91 + i * 6, 21), [8, 3, 5]);
    b.box(BRASS, at(0, 75, -45), [36.5, 5, 4]);
  }

  // Length, leading edge, spine, half thickness. The spine breaks into
  // a clip near the point while the belly rounds up to meet it.
  const sections = [
    [84, -19, 21, 4], [107, -23, 21, 4], [204, -23, 21, 4],
    [239, -19, 17, 3.5], [270, -10, 12, 2.6], [298, 8, 8.5, 0.2],
  ];
  const facet = ([, edge, spine, width]: number[], start: number, end: number, a: number, c: number) => {
    const near = z + THREE.MathUtils.lerp(edge, spine, start);
    const far = z + THREE.MathUtils.lerp(edge, spine, end);
    return [[x - a * width, near], [x + a * width, near],
      [x + c * width, far], [x - c * width, far]] as [number, number][];
  };
  for (let i = 1; i < sections.length; i++) {
    const low = sections[i - 1], high = sections[i];
    const band = (color: number, start: number, end: number, a: number, c: number) =>
      b.plate(color, y + low[0], y + high[0],
        facet(low, start, end, a, c), facet(high, start, end, a, c));
    band(EDGE, 0, 0.065, 0.04, 0.27);
    band(0x90a1ae, 0.065, 0.38, 0.27, 1);
    band(0x475362, 0.38, 0.92, 1, 1);
    band(0xb0bec4, 0.92, 1, 1, 0.6);
  }
  if (detailed) {
    b.box(GRAPHITE, at(0, 160, 6), [8.3, 113, 7], undefined, 3);
    b.box(0x89959c, at(0, 160, 3), [8.4, 107, 0.8]);
    for (let i = 0; i < 3; i++) b.box(i === 2 ? BRASS : EDGE, at(0, 92 + i * 3, 6), [8.4, 1.5, 10]);
  }
}

/** Wind up, cut across the reticle, follow through, and settle. Return
 * separate values so the shoulder leads the wrist by a fraction of a beat. */
export function slashPose(phase: number) {
  const slide = THREE.MathUtils.smoothstep;
  const wind = slide(phase, 0, 0.12) - slide(phase, 0.12, 0.26);
  const cut = slide(phase, 0.1, 0.4) - slide(phase, 0.45, 1);
  const reach = slide(phase, 0.11, 0.28) - slide(phase, 0.29, 0.71);
  return { wind, cut, reach };
}
