import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

type Point = [number, number, number];
type Ring = [number, number][];
const QUARTER = Math.PI / 2;
const block = new THREE.BoxGeometry().toNonIndexed();
const circle = new Map<number, THREE.BufferGeometry>();

/** Bake detail pieces and paint into one vertex-colored draw per moving part.
 * Local planar texture coordinates keep the wear pattern the same scale on
 * the largest hull plates and the smallest fittings. */
export class ArmorBatch {
  private positions: number[] = [];
  private normals: number[] = [];
  private uvs: number[] = [];
  private colors: number[] = [];
  private point = new THREE.Vector3();
  private normal = new THREE.Vector3();
  private tint = new THREE.Color();
  private transform = new THREE.Matrix4();
  private normalTransform = new THREE.Matrix3();

  private vertex() {
    const { x, y, z } = this.point;
    const { x: nx, y: ny, z: nz } = this.normal;
    this.positions.push(x, y, z);
    this.normals.push(nx, ny, nz);
    const ux = Math.abs(nx) > Math.max(Math.abs(ny), Math.abs(nz));
    const uy = Math.abs(ny) > Math.max(Math.abs(nx), Math.abs(nz));
    this.uvs.push((ux ? z : x) * 0.44, (uy ? -z : y) * 0.44);
    this.colors.push(this.tint.r, this.tint.g, this.tint.b);
  }

  private add(source: THREE.BufferGeometry, color: number, center: Point, scale: Point,
    angles: Point = [0, 0, 0]) {
    this.transform.makeRotationFromEuler(new THREE.Euler(...angles));
    this.transform.scale(this.point.set(...scale)).setPosition(...center);
    this.normalTransform.getNormalMatrix(this.transform);
    this.tint.setHex(color);
    const { position, normal } = source.attributes;
    for (let i = 0; i < position.count; i++) {
      this.point.fromBufferAttribute(position, i).applyMatrix4(this.transform);
      this.normal.fromBufferAttribute(normal, i).applyNormalMatrix(this.normalTransform);
      this.vertex();
    }
  }

  box(color: number, center: Point, size: Point, angles?: Point, bevel = 0) {
    if (!bevel) this.add(block, color, center, size, angles);
    else {
      const box = new RoundedBoxGeometry(...size, 1, bevel);
      this.add(box, color, center, [1, 1, 1], angles);
      box.dispose();
    }
  }

  drum(color: number, center: Point, radius: number, length: number,
    axis: 'x' | 'y' | 'z' = 'y', segments = 16) {
    let shape = circle.get(segments);
    if (!shape) {
      shape = new THREE.CylinderGeometry(1, 1, 1, segments).toNonIndexed();
      circle.set(segments, shape);
    }
    this.add(shape, color, center, [radius, length, radius],
      axis === 'x' ? [0, 0, QUARTER] : axis === 'z' ? [QUARTER, 0, 0] : [0, 0, 0]);
  }

  rail(color: number, a: Point, b: Point, radius = 0.016) {
    const start = new THREE.Vector3(...a);
    const end = new THREE.Vector3(...b);
    const delta = end.clone().sub(start);
    const mid = start.lerp(end, 0.5);
    const rotation = new THREE.Euler().setFromQuaternion(
      new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.clone().normalize()),
    );
    const rod = new THREE.CylinderGeometry(radius, radius, delta.length(), 6, 1, true).toNonIndexed();
    this.add(rod, color, [mid.x, mid.y, mid.z], [1, 1, 1], [rotation.x, rotation.y, rotation.z]);
    rod.dispose();
  }

  /** Closed convex plate, with independent bottom and top outlines for raked sides. */
  plate(color: number, low: number, high: number, base: Ring, roof: Ring) {
    const lower = base.map(([x, z]) => new THREE.Vector3(x, low, z));
    const upper = roof.map(([x, z]) => new THREE.Vector3(x, high, z));
    const face = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, light: number) => {
      this.normal.subVectors(b, a).cross(this.point.subVectors(c, a)).normalize();
      this.tint.setHex(color).multiplyScalar(light);
      for (const vertex of [a, b, c]) {
        this.point.copy(vertex);
        this.vertex();
      }
    };
    for (let i = 0; i < base.length; i++) {
      const j = (i + 1) % base.length;
      const shade = i % 3 === 0 ? 1.07 : 1;
      face(lower[i], upper[i], upper[j], shade);
      face(lower[i], upper[j], lower[j], shade);
      if (i > 0 && j > 0) {
        face(lower[0], lower[i], lower[j], 0.54);
        face(upper[0], upper[j], upper[i], 1.08);
      }
    }
  }

  finish() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    return geometry;
  }
}

/** Deterministic grain, patches of worn paint, flecks and scratches. */
export function weatheredPaint() {
  let seed = 731;
  const random = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const size = 256;
  const pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const k = (x + y * size) * 4;
      const v = Math.PI * 2 / size;
      const patch = Math.sin(x * v * 2 + 2 * Math.cos(y * v * 4))
        + Math.sin((x + y) * v * 3 + Math.cos((y - x) * v * 7))
        + Math.sin((x - 2 * y) * v * 5);
      const grain = random() * 26 - 13;
      const tone = Math.min(255, 235 + grain + patch * 6 - (patch < -1.13 ? 35 : 0));
      pixels[k] = tone;
      pixels[k + 1] = tone - (patch < -1.13 ? 5 : 1);
      pixels[k + 2] = tone - (patch > 0.9 ? 14 : 4);
      pixels[k + 3] = 255;
    }
  }
  for (let i = 0; i < 550; i++) {
    const x = Math.floor(random() * size);
    const y = Math.floor(random() * size);
    const length = random() ** 5 * 13 + 1;
    const slope = random() * 0.56 - 0.28;
    const tone = random() > 0.45 ? 255 : 110 + random() * 50;
    for (let step = 0; step < length; step++) {
      const offset = ((x + step) % size + ((y + size + Math.round(step * slope)) % size) * size) * 4;
      pixels.fill(tone, offset, offset + 3);
    }
  }
  const texture = new THREE.DataTexture(pixels, size, size);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  const paint = new THREE.MeshStandardMaterial({
    vertexColors: true, map: texture, roughness: 0.66, metalness: 0.29,
    bumpMap: texture, bumpScale: 0.002,
  });
  paint.addEventListener('dispose', () => texture.dispose());
  return paint;
}

export function contactShadow() {
  const size = 64;
  const rgba = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const x = ((i % size) - 31.5) / 32;
    const y = (Math.floor(i / size) - 31.5) / 32;
    const radius = Math.pow(x ** 6 + y ** 6, 1 / 6);
    rgba[i * 4 + 3] = Math.max(0, Math.min(178, (1 - radius) * 505));
  }
  const map = new THREE.DataTexture(rgba, size, size);
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  const material = new THREE.MeshBasicMaterial({
    map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
  });
  material.addEventListener('dispose', () => map.dispose());
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(4.45, 6.9), material);
  shadow.rotation.x = -QUARTER;
  shadow.position.y = 0.062;
  return shadow;
}
