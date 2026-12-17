import * as THREE from 'three';
import type { OnlineEvent, OnlineSmoke } from './protocol';

const CAPACITY = 192;
const PUFFS_PER_CLOUD = 10;
const CLOUD_CAPACITY = 12; // Up to six tanks with two deployments each.
const TAU = Math.PI * 2;

// Bake a wispy, irregular silhouette once. Rotating and overlapping these
// sprites is much cheaper than running noise in every translucent fragment.
function vaporTexture() {
  const n = 128;
  const pixels = new Uint8Array(n * n * 4);
  const field = new Float32Array(n * n);
  for (let step = 32; step >= 2; step /= 2) {
    const stride = n / step + 1;
    const values = Float32Array.from({ length: stride * stride }, () => Math.random() - 0.5);
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const base = Math.floor(y / step) * stride + Math.floor(x / step);
        const u = THREE.MathUtils.smoothstep(x % step, 0, step);
        const v = THREE.MathUtils.smoothstep(y % step, 0, step);
        const a = THREE.MathUtils.lerp(values[base], values[base + 1], u);
        const b = THREE.MathUtils.lerp(values[base + stride], values[base + stride + 1], u);
        field[y * n + x] += THREE.MathUtils.lerp(a, b, v) * Math.sqrt(step / 32);
      }
    }
  }
  for (let i = 0; i < field.length; i++) {
    const dist = Math.hypot(i % n - 63.5, Math.floor(i / n) - 63.5) / 64;
    const tone = THREE.MathUtils.clamp(201 + 73 * field[i], 110, 255);
    const density = THREE.MathUtils.smoothstep(1 - dist + 0.31 * field[i], 0, 0.77);
    pixels.fill(tone, i * 4, i * 4 + 3);
    pixels[i * 4 + 3] = density * (1 - THREE.MathUtils.smoothstep(dist, 0.7, 1)) * 255;
  }
  const texture = new THREE.DataTexture(pixels, n, n);
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

// One draw per blend mode: ordinary smoke/dust and additive sparks/light.
function billboardBatch(scene: THREE.Scene, additive: boolean, texture: THREE.DataTexture) {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([
    -1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0,
  ], 3));
  const attribute = (name: string) => {
    const slots = CAPACITY + (additive ? 0 : CLOUD_CAPACITY * PUFFS_PER_CLOUD);
    const data = new THREE.InstancedBufferAttribute(new Float32Array(slots * 4), 4);
    geometry.setAttribute(name, data.setUsage(THREE.DynamicDrawUsage));
    return data;
  };
  const center = attribute('originSize');
  const shade = attribute('shade');
  const motion = attribute('motion');
  const material = new THREE.ShaderMaterial({
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), vapor: { value: texture } },
    fog: !additive, transparent: true, depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    vertexShader: `
      attribute vec4 originSize, shade, motion;
      varying vec2 offset;
      varying vec4 tint;
      #include <fog_pars_vertex>
      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(originSize.xyz, 1.0);
        vec2 direction = (mat3(modelViewMatrix) * motion.xyz).xy;
        float speed = length(direction);
        vec2 axis = speed > 0.001 ? direction / speed : vec2(cos(motion.w), sin(motion.w));
        vec2 radius = vec2(originSize.w + speed * 0.021, originSize.w);
        offset = position.xy;
        mvPosition.xy += mat2(axis, vec2(-axis.y, axis.x)) * (offset * radius);
        tint = shade;
        tint.a *= smoothstep(0.05, min(1.5, originSize.w + 0.1), -mvPosition.z);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform sampler2D vapor;
      varying vec2 offset;
      varying vec4 tint;
      #include <fog_pars_fragment>
      void main() {
        ${additive ? `
          float mask = max(0., 1. - dot(offset, offset));
          gl_FragColor = vec4(tint.rgb, tint.a * mask * mask * mask);` : `
          gl_FragColor = texture2D(vapor, offset * 0.5 + 0.5) * tint;`}
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = mesh.visible = false;
  mesh.renderOrder = additive ? 12 : 11;
  scene.add(mesh);
  let count = 0;
  return {
    put(x: number, y: number, z: number, radius: number, color: THREE.Color, opacity: number,
      spin: number, vx = 0, vy = 0, vz = 0) {
      if (count >= center.count) return;
      center.setXYZW(count, x, y, z, radius);
      shade.setXYZW(count, color.r, color.g, color.b, opacity);
      motion.setXYZW(count++, vx, vy, vz, spin);
    },
    flush() {
      mesh.visible = count > 0;
      geometry.instanceCount = count;
      if (count > 0) center.needsUpdate = shade.needsUpdate = motion.needsUpdate = true;
      count = 0;
    },
    dispose() {
      scene.remove(mesh);
      geometry.dispose();
      material.dispose();
    },
  };
}

const dust = new THREE.Color(0xe5c199);
const ash = new THREE.Color(0x5a534c);
const smoke = new THREE.Color(0xb7b5ae);
const gold = new THREE.Color(0xffbe5e).multiplyScalar(2.8);
const fire = new THREE.Color(0xff771e).multiplyScalar(2);
const white = new THREE.Color(0xfff5cf).multiplyScalar(5);
const crimson = new THREE.Color(0xb30810);
const darkRed = new THREE.Color(0x73060b);

export function createDelhiEffects(scene: THREE.Scene, infantry = false) {
  const texture = vaporTexture();
  const haze = billboardBatch(scene, false, texture);
  const light = billboardBatch(scene, true, texture);
  const previous = new THREE.Vector3();
  const pool = Array.from({ length: CAPACITY }, () => ({
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, spin: 0,
    age: 0, life: 0, size: 0, alpha: 0, color: ash, glow: false, spark: false, drop: false,
  }));
  let next = 0, trail = 0, initialized = false;
  function emit(x: number, y: number, z: number, color: THREE.Color, size: number, alpha: number,
    life: number, spread: number, rise: number, glow = false, spark = false) {
    const p = pool[next++ % CAPACITY];
    const angle = Math.random() * TAU, speed = spread * Math.random();
    p.x = x; p.y = y; p.z = z;
    p.vx = speed * Math.cos(angle); p.vz = speed * Math.sin(angle);
    p.vy = (0.35 + Math.random()) * rise;
    p.spin = Math.random() * TAU;
    p.age = 0; p.life = life; p.size = size; p.color = color;
    p.alpha = alpha; p.glow = glow; p.spark = spark; p.drop = false;
    return p;
  }

  // Keep this in the depth-tested world, not a marker visible through walls.
  function dazzle(at: THREE.Vector3, remaining: number, crouch: boolean) {
    const fade = THREE.MathUtils.smoothstep(remaining, 4.42, 5);
    if (!fade) return;
    const y = at.y + (crouch ? 1.14 : 1.64);
    light.put(at.x, y, at.z, 0.72, white, 0.9 * fade, 0);
    light.put(at.x, y, at.z, 0.12, white, fade, 0, 52, 0, 0);
    light.put(at.x, y, at.z, 0.12, white, fade, 0, 0, 0, 52);
  }
  function event(e: OnlineEvent) {
    const { kind, x, z } = e;
    const y = e.y + 0.12;
    if (kind === 'round') {
      // The end-of-round event follows the final impact in the same snapshot.
      // Leave that impact visible and clear the pool when the rematch starts.
      if (!e.player) for (const p of pool) p.life = 0;
      initialized = false;
      trail = 0;
      return;
    }
    if (kind === 'flash') {
      emit(x, y, z, white, 6, 1, 0.27, 0, 0, true);
      if (infantry) {
        // A short radial burst and a wisp of residue, not a screen-wide flash for the thrower.
        for (let i = 0; i < 13; i++) emit(x, y, z, white, 0.045, 1, 0.23, 11, 5, true, true);
        emit(x, y, z, smoke, 1.55, 0.48, 0.83, 0.5, 1.3);
      }
      return;
    }
    if (kind === 'smoke') {
      // Jets from the canister as the larger, persistent cloud forms.
      if (infantry) for (let i = 0; i < 7; i++) emit(x, y, z, smoke, 1.3, 0.86, 0.86, 3.8, 1.9);
      return;
    }
    if (infantry && (kind === 'shot' || kind === 'impact' || kind === 'hurt')) {
      // Weapon models supply their own flash. Keep bullet impacts small and
      // brief, so bursts don't hide the target behind cannon-sized smoke.
      if (kind === 'impact') {
        emit(x, e.y, z, dust, 0.39, 0.58, 0.35, 0.42, 0.58);
        for (let i = 0; i < 4; i++) emit(x, e.y, z, gold, 0.016, 1, 0.18, 3, 2, true, true);
      } else if (kind === 'hurt' && e.weapon === 'knife') {
        // Only a confirmed contact emits blood. Use the non-additive batch so
        // drops stay red against bright masonry, and fall away from the cut.
        emit(x, e.y, z, crimson, 0.28, 0.95, 0.23, 0.1, 0.18);
        for (let i = 0; i < 16; i++) {
          const p = emit(x, e.y, z, i % 3 ? crimson : darkRed,
            0.013 + Math.random() * 0.019, 1, 0.35 + Math.random() * 0.18, 1.6, 1.4);
          p.drop = true;
          p.vy -= 0.55;
        }
      } else if (kind === 'hurt') emit(x, e.y, z, white, 0.18, 0.8, 0.08, 0, 0, true);
      return;
    }
    if (kind === 'shot') {
      if (e.weapon === 'flash' || e.weapon === 'smoke') return;
      emit(x, y, z, gold, 1.28, 0.9, 0.115, 0, 0, true);
      emit(x, y, z, white, 0.58, 1, 0.09, 0, 0, true);
      emit(x, y, z, smoke, 1.08, 0.4, 0.65, 0.5, 0.66);
      return;
    }
    const large = kind === 'blast' || kind === 'breach';
    const size = large ? 3.6 : 1.15;
    emit(x, y, z, white, size * 0.7, 1, 0.15, 0, 0, true);
    emit(x, y, z, fire, size * 1.3, 1, large ? 0.39 : 0.2, 0, 1, true);
    for (let i = 0; i < (large ? 17 : 6); i++) {
      emit(x, y, z, i % 2 ? gold : fire, 0.045, 1, 0.24 + Math.random() * 0.47,
        large ? 14 : 8, large ? 9 : 6, true, true);
    }
    for (let i = 0; i < (large ? 8 : 3); i++) {
      emit(x, y, z, i % 2 ? ash : dust, size * (0.55 + Math.random() * 0.5),
        0.76, large ? 2.6 : 1.08, 0.8 * size, i % 2 ? 1.85 : 0.47);
      if (large) emit(x, y, z, fire, 1.7, 0.85, 0.24 + 0.27 * Math.random(), 6, 4, true);
    }
  }

  function update(dt: number, player: THREE.Vector3, smokes: OnlineSmoke[]) {
    const dx = player.x - previous.x, dz = player.z - previous.z;
    const travel = Math.hypot(dx, dz);
    if (!infantry && initialized && travel > 0.001 && travel < 3) {
      trail += travel;
      if (trail >= 0.62) {
        trail %= 0.62;
        for (let side = -1; side <= 1; side += 2) {
          emit(player.x - (dx * 1.85 + side * dz * 1.16) / travel, player.y + 0.24,
            player.z - (dz * 1.85 - side * dx * 1.16) / travel,
            dust, 1.06, 0.26, 0.92, 0.56, 0.37);
        }
      }
    }
    previous.copy(player);
    initialized = true;
    for (const p of pool) {
      if (p.age >= p.life) continue;
      const progress = p.age / p.life;
      const alpha = p.alpha * (1 - progress);
      if (p.drop) {
        haze.put(p.x, p.y, p.z, p.size, p.color, alpha, 0, p.vx, p.vy, p.vz);
        p.vy -= 9.8 * dt;
      } else if (p.spark) {
        light.put(p.x, p.y, p.z, p.size, p.color, alpha, 0, p.vx, p.vy, p.vz);
        p.vy -= 17 * dt;
      } else {
        const radius = p.size * (0.29 + 0.71 * Math.sqrt(progress));
        (p.glow ? light : haze).put(p.x, p.y, p.z, radius, p.color, alpha, p.spin + progress * 0.8);
      }
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      p.age += dt;
    }
    for (const cloud of smokes) {
      const age = 12 - cloud.life;
      const scale = cloud.radius * THREE.MathUtils.smoothstep(age + 0.21, 0, 0.85);
      const opacity = 0.94 * THREE.MathUtils.smoothstep(cloud.life, 0, 1.4);
      for (let i = 0; i < PUFFS_PER_CLOUD; i++) {
        const phase = cloud.id + i * 2.4 + age * 0.096;
        const offset = scale * Math.sqrt(i / PUFFS_PER_CLOUD) * 0.66;
        haze.put(cloud.x + Math.sin(phase) * offset, cloud.y + scale * (0.22 + Math.sin(phase * 5) * 0.1),
          cloud.z + Math.cos(phase) * offset, scale * 0.84, smoke, opacity, phase * 2);
      }
    }
    haze.flush();
    light.flush();
  }
  return { event, dazzle, update, dispose() { haze.dispose(); light.dispose(); texture.dispose(); } };
}
