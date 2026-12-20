import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ArmorBatch } from './armorGeometry';

export type Point = [number, number, number];
// Front pull shapes a ridge in the centre of the cloth, fading to the sides.
type Section = [y: number, width: number, depth: number, z?: number, shade?: number, slope?: number, pull?: number];
export const CAMO = 0xffffff;

/** Smooth cross sections for fabric, sharing a draw with the hard fittings.
 * Each row can have a different centre and pitch. Normals follow the profile
 * across rows, except at the cut ends and the texture seam. */
export class Uniform extends ArmorBatch {
  private panels: THREE.BufferGeometry[] = [];

  sew(color: number, origin: Point, rows: Section[], rotation?: THREE.Euler, sides = 12) {
    const positions: number[] = [], colors: number[] = [], uv: number[] = [], index: number[] = [];
    const center = new THREE.Vector3(...origin);
    const point = new THREE.Vector3();
    const tint = new THREE.Color();
    for (let j = 0; j < rows.length; j++) {
      const [y, w, d, z = 0, shade = 1, slope = 0, pull = 0] = rows[j];
      tint.setHex(color).multiplyScalar(shade);
      for (let i = 0; i <= sides; i++) {
        const t = i / sides, a = t * Math.PI * 2;
        const x = w * Math.sin(a) / 2;
        const front = Math.cos(a);
        const ridge = pull && front > 0 ? pull * front ** 18 : 0;
        point.set(x, y + x * slope, z - d * front / 2 - ridge);
        if (rotation) point.applyEuler(rotation);
        point.add(center);
        positions.push(point.x, point.y, point.z);
        colors.push(tint.r, tint.g, tint.b);
        uv.push((color === CAMO ? 0.01 : 0.51) + 0.48 * t, (y + center.y + center.x) / 365);
        if (i < sides && j > 0) {
          const k = j * (sides + 1) + i, prev = k - sides - 1;
          index.push(prev, k, k + 1, prev, k + 1, prev + 1);
          if (i > 0 && i < sides - 1 && j === rows.length - 1) {
            const top = k - i;
            index.push(0, i, i + 1, top, k + 1, k);
          }
        }
      }
    }
    const panel = new THREE.BufferGeometry();
    panel.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    panel.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    panel.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    panel.setIndex(index);
    panel.computeVertexNormals();
    const n = panel.attributes.normal;
    for (let i = 0; i < n.count; i += sides + 1) {
      point.set(n.getX(i) + n.getX(i + sides), n.getY(i) + n.getY(i + sides),
        n.getZ(i) + n.getZ(i + sides)).normalize();
      n.setXYZ(i, point.x, point.y, point.z);
      n.setXYZ(i + sides, point.x, point.y, point.z);
    }
    this.panels.push(panel.toNonIndexed());
  }

  override finish() {
    const fittings = super.finish();
    const uv = fittings.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, 0.75 + uv.getX(i) / 900, uv.getY(i) / 85);
    }
    return mergeGeometries([fittings, ...this.panels]);
  }
}

/** Left half is printed twill, right is plain for the dyed gear and fittings.
 * Seeded, layered noise gives irregular olive, bark and sand islands; mipmaps
 * blend these into one muted tone as the character recedes. */
export function fieldCloth(weathered = false) {
  const size = 128;
  const data = new Uint8Array(2 * size * size * 4);
  let seed = 1744;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const pattern = new Float32Array(size * size);
  for (const scale of [32, 16, 8, 4, 2]) {
    const count = size / scale;
    const randoms = Float32Array.from({ length: count * count }, () => random() - 0.5);
    const sample = (x: number, y: number) => randoms[x % count + (y % count) * count];
    for (let i = 0; i < pattern.length; i++) {
      const u = (i % size) / scale, v = i / size / scale;
      const x = Math.floor(u), y = Math.floor(v);
      const lerp = THREE.MathUtils.lerp;
      pattern[i] += Math.sqrt(scale) * lerp(
        lerp(sample(x, y), sample(x + 1, y), u - x),
        lerp(sample(x, y + 1), sample(x + 1, y + 1), u - x), v - y);
    }
  }
  for (let i = 0; i < pattern.length; i++) {
    const x = i % size, y = Math.floor(i / size);
    const tone = pattern[i];
    const dye = tone < -1.25 ? 0x363931 : tone < -0.42 ? 0x685742 :
      tone < 0.65 ? 0x697252 : tone < 1.86 ? 0x93916a : 0xb6a47b;
    const offset = 4 * (x + y * size * 2);
    const grain = Math.round(16 * random() - 8) + ((x + y) % 2 ? 4 : -4);
    data.set([(dye >> 16) + grain, ((dye >> 8) & 255) + grain, (dye & 255) + grain, 255], offset);
    // Uneven dye, twill and dust worn into the fabric. Share the existing
    // atlas and mipmaps to avoid extra texture samples at combat distance.
    const plain = weathered
      ? Math.min(255, Math.round(224 + grain * 1.55 + tone * 7 + (x % 3 === y % 3 ? 6 : -3)))
      : 242 + grain;
    data.set([plain, plain, plain, 255], offset + size * 4);
  }
  const map = new THREE.DataTexture(data, size * 2, size);
  map.wrapT = THREE.RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.colorSpace = THREE.SRGBColorSpace;
  map.needsUpdate = true;
  const material = new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: 0.9 });
  material.addEventListener('dispose', () => map.dispose());
  return material;
}
