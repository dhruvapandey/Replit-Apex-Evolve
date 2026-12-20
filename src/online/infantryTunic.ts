import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { KURTA } from './infantryKit';

// Two cloth panels wrap the legs and open at the side seams. Deform only
// this small grid, then stream it into the torso's existing draw call.
export function tailorTunic(body: THREE.Mesh, shirt = KURTA) {
  const columns = 17;
  const rows = [0, 0.095, 0.19, 0.29, 0.45, 0.72, 0.958, 0.978, 1];
  const width = [181, 195, 213, 229, 229, 235, 245, 245, 242];
  const shades = [0.44, 0.94, 0.71, 0.99, 0.89, 1, 0.78, 1.05, 0.53];
  const surface = new THREE.BufferGeometry();
  const rgb = new THREE.Color(shirt);
  const color: number[] = [], uv: number[] = [], index: number[] = [];
  const grid: {face: number; t: number; u: number; fold: number; width: number}[] = [];
  for (const face of [-1, 1]) {
    for (const [row, t] of rows.entries()) {
      for (let i = 0; i < columns; i++) {
        const u = 2 * i / (columns - 1) - 1;
        const fold = Math.sin(16 * u + 1.4 * t + face) + 0.54 * Math.cos(22 * u - 2 * t);
        const shade = shades[row] * (0.89 + 0.15 * fold);
        color.push(rgb.r * shade, rgb.g * shade, rgb.b * shade);
        uv.push(0.75 + u * 0.22, t * 1.5);
        const k = grid.length;
        if (i && row) {
          const a = k - columns - 1, b = k - columns, c = k - 1;
          if (face < 0) index.push(a, b, k, a, k, c);
          else index.push(a, k, b, a, c, k);
        }
        grid.push({ face, t, u, fold, width: width[row] });
      }
    }
  }
  const positions = new THREE.Float32BufferAttribute(new Float32Array(grid.length * 3), 3);
  surface.setAttribute('position', positions);
  surface.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  surface.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  surface.setIndex(index);
  surface.computeVertexNormals();
  const normals = surface.attributes.normal as THREE.BufferAttribute;
  const start = body.geometry.attributes.position.count;
  const original = body.geometry;
  body.geometry = mergeGeometries([original, surface.toNonIndexed()]);
  original.dispose();
  body.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 150, 0), 860);
  const position = body.geometry.attributes.position as THREE.BufferAttribute;
  const normal = body.geometry.attributes.normal as THREE.BufferAttribute;
  position.setUsage(THREE.DynamicDrawUsage);
  normal.setUsage(THREE.DynamicDrawUsage);
  const inverse = new THREE.Quaternion();
  const point = new THREE.Vector3();
  return (left: THREE.Vector3, right: THREE.Vector3, spine: THREE.Group, stride: number) => {
    inverse.copy(spine.quaternion).multiply(body.quaternion).invert();
    for (let i = 0; i < grid.length; i++) {
      const { face, t, u, fold, width } = grid[i];
      const mix = THREE.MathUtils.smoothstep(u, -0.68, 0.68);
      const kneeZ = THREE.MathUtils.lerp(left.z, right.z, mix);
      const kneeY = THREE.MathUtils.lerp(left.y, right.y, mix);
      const fall = THREE.MathUtils.smoothstep(t, 0.15, 1);
      const edge = Math.abs(u);
      const slit = fall * edge ** 5;
      const swing = face < 0 ? Math.min(0, kneeZ) : Math.max(-80, kneeZ);
      const shift = u < 0 ? left.x + 96 : right.x - 96;
      const depth = (148 + 14 * fall + 9 * fold) * Math.sqrt(1 - edge ** 4);
      // Slide the front edge up the raised thigh, not beyond the knee.
      // The back hangs under gravity independently of the front.
      const raised = THREE.MathUtils.smoothstep(kneeY, -320, 70);
      const front = face < 0;
      const lift = (439 + kneeY) * (front ? 1.02 : 0.26);
      const x = u * width + shift * edge * fall * (front ? 0.62 : 0.23);
      const z = 6 + swing * t * (front ? 0.84 - 0.35 * raised : 0.45) + face * (depth + 34 * slit)
        + stride * 14 * fall - (front ? 49 * raised * (1 - t) : 0);
      const y = 162 - 552 * t + lift * t + 32 * slit + fold * 4 - u * 10
        + (front ? raised * (37 * Math.sin(t * Math.PI) - 135 * slit - 16 * t) : 0);
      point.set(x, y, z).applyQuaternion(inverse);
      positions.setXYZ(i, point.x, point.y, point.z);
    }
    surface.computeVertexNormals();
    for (let i = 0; i < index.length; i++) {
      position.copyAt(start + i, positions, index[i]);
      normal.copyAt(start + i, normals, index[i]);
    }
    for (const attr of [position, normal]) {
      attr.clearUpdateRanges();
      attr.addUpdateRange(start * 3, index.length * 3);
      attr.needsUpdate = true;
    }
  };
}
