import * as THREE from 'three';
import { ArmorBatch, contactShadow, weatheredPaint } from './armorGeometry';
import type { PlayerId } from './protocol';
import { specialist } from './squadRoles';

// Original fictional vehicle model. Local +Y is up, local –Z is forward.
const SIDES = [-1, 1];
const IRON = 0x3d403d;
const RUBBER = 0x242725;
const SHADOW = 0x161b1c;
const TRIM = 0x989586;
const INK = 0xe8dfbd;
const TRACK = 1.193;
const RADIUS = 0.38;
const RUN = 4.03;
const BEND = Math.PI * RADIUS;
const LAP = (RUN + BEND) * 2;
const LINKS = 56;
type Outline = [number, number][];

const LOCAL_PAINT = {
  primary: 0x777960, light: 0x91947a, dark: 0x535748, stripe: 0xe5bb62, trimColor: 0x96e8ff, emissive: 0x12595e,
};
const RIVAL_PAINT = {
  primary: 0x806655, light: 0x987765, dark: 0x604e43, stripe: 0xd96843, trimColor: 0xff9260, emissive: 0xb3270a,
};

// Keep the radar hue across the weathered armor, reserving the undiluted
// identification color for recognition stripes and optical glass.
function squadPaint(color: string) {
  const accent = new THREE.Color(color);
  const { h } = accent.getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
  const coat = (s: number, l: number) => new THREE.Color().setHSL(h, s, l, THREE.SRGBColorSpace).getHex();
  return {
    primary: coat(0.62, 0.47), light: coat(0.61, 0.57), dark: coat(0.47, 0.31),
    stripe: accent.getHex(), trimColor: accent.getHex(), emissive: accent.multiplyScalar(0.46).getHex(),
  };
}

function buildChassis(paint: THREE.MeshStandardMaterial, group: THREE.Group, color: number) {
  // A moving loop of individually raised pads and pins. Share geometry and
  // dynamic instance buffers across both tracks, including during a pivot.
  const tread = new ArmorBatch();
  tread.box(0x665d50, [0, 0, 0], [0.568, 0.083, 0.174]);
  tread.box(0x333029, [0, -0.043, 0], [0.39, 0.036, 0.127]);
  tread.box(0x8a8171, [0, -0.044, 0.073], [0.544, 0.041, 0.025]);
  tread.box(0x8d8270, [0, 0, -0.06], [0.609, 0.069, 0.063]);
  const links = new THREE.InstancedMesh(tread.finish(), paint, LINKS * 2);

  const wheel = new ArmorBatch();
  wheel.drum(RUBBER, [0, 0, 0], 0.332, 0.422, 'x', 24);
  for (const side of SIDES) {
    wheel.drum(0x514c40, [side * 0.212, 0, 0], 0.283, 0.026, 'x', 24);
    wheel.drum(color, [side * 0.231, 0, 0], 0.241, 0.036, 'x', 24);
    wheel.drum(IRON, [side * 0.255, 0, 0], 0.13, 0.019, 'x');
    wheel.drum(TRIM, [side * 0.266, 0, 0], 0.079, 0.026, 'x', 8);
    for (let i = 0; i < 7; i++) {
      const a = Math.PI * 2 * i / 7;
      wheel.box(0x33342f, [side * 0.25, Math.sin(a) * 0.189, Math.cos(a) * 0.189],
        [0.008, 0.05, 0.071], [-a, 0, 0]);
    }
  }
  const wheels = new THREE.InstancedMesh(wheel.finish(), paint, 14);
  for (const mesh of [wheels, links]) {
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.castShadow = mesh.receiveShadow = true;
    // All moving components remain within the chassis bounds.
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.45, 0), 3.15);
    paint.addEventListener('dispose', () => mesh.dispose());
    group.add(mesh);
  }
  const matrix = new THREE.Matrix4();
  const travel = [0, 0];
  const advance = (distance: number, turn: number) => {
    for (let side = 0; side < 2; side++) {
      const x = SIDES[side] * TRACK;
      travel[side] += distance + turn * x;
      for (let index = 0; index < LINKS; index++) {
        const t = THREE.MathUtils.euclideanModulo(index * LAP / LINKS + travel[side], LAP);
        let y = 0.446 - RADIUS;
        let z = t - RUN / 2;
        let angle = 0;
        if (t >= RUN && t < RUN + BEND) {
          angle = (t - RUN) / RADIUS;
          z = RUN / 2 + RADIUS * Math.sin(angle);
          y = 0.446 - RADIUS * Math.cos(angle);
        } else if (t >= RUN + BEND && t < RUN * 2 + BEND) {
          angle = Math.PI;
          y = 0.446 + RADIUS;
          z = RUN * 1.5 + BEND - t;
        } else if (t >= RUN * 2 + BEND) {
          angle = Math.PI + (t - RUN * 2 - BEND) / RADIUS;
          z = -RUN / 2 + RADIUS * Math.sin(angle);
          y = 0.446 - RADIUS * Math.cos(angle);
        }
        links.setMatrixAt(side * LINKS + index, matrix.makeRotationX(-angle).setPosition(x, y, z));
      }
      matrix.makeRotationX(-travel[side] / 0.332);
      for (let i = 0; i < 7; i++) {
        wheels.setMatrixAt(side * 7 + i, matrix.setPosition(x, 0.446, (i / 6 - 0.5) * RUN));
      }
    }
    links.instanceMatrix.needsUpdate = wheels.instanceMatrix.needsUpdate = true;
  };
  advance(0, 0);
  return advance;
}

// Painted stencil, batched directly into the armor. Spaces at the joins keep
// the numerals legible even when viewed obliquely or with mipmapped paint.
function stencil(batch: ArmorBatch, local: boolean, width: number, y: number, z: number) {
  const digits = local ? ['abc', 'bc'] : ['abged', 'fgbc'];
  for (const side of SIDES) {
    for (let digit = 0; digit < 2; digit++) {
      const center = z + side * (0.5 - digit) * 0.177;
      for (const segment of digits[digit]) {
        const horizontal = 'agd'.includes(segment);
        const offsetY = horizontal ? (1 - 'agd'.indexOf(segment)) * 0.116
          : ('fb'.includes(segment) ? 0.058 : -0.058);
        const offsetZ = horizontal ? 0 : side * ('fe'.includes(segment) ? 0.058 : -0.058);
        batch.box(INK, [width * side, y + offsetY, center + offsetZ],
          horizontal ? [0.005, 0.031, 0.14] : [0.005, 0.095, 0.029]);
      }
    }
  }
}

export function createArmor(local: boolean, squadId?: PlayerId) {
  const unit = !local && squadId ? specialist(squadId) : undefined;
  const { primary, light, dark, stripe, trimColor, emissive } =
    unit ? squadPaint(unit.color) : local ? LOCAL_PAINT : RIVAL_PAINT;
  const group = new THREE.Group();
  group.name = unit?.name ?? (local ? 'Vanguard 71' : 'Vanguard 24');
  const turret = new THREE.Group();
  turret.position.set(0, 1.155, -0.115);
  const gunPitch = new THREE.Group();
  gunPitch.position.set(0, 0.394, -0.83);
  turret.add(gunPitch);
  group.add(turret, contactShadow());
  const bodyMaterial = weatheredPaint();
  const glow = new THREE.MeshStandardMaterial({
    vertexColors: true, emissive, emissiveIntensity: 1.45,
    roughness: 0.24, metalness: 0.38,
  });
  const drive = buildChassis(bodyMaterial, group, dark);
  const hull = new ArmorBatch();
  const head = new ArmorBatch();
  const tube = new ArmorBatch();
  const lenses = new ArmorBatch();

  // Recessed belly, bevels at the nose, upturned fenders and hanging skirts.
  hull.box(IRON, [0, 0.56, 0.036], [1.87, 0.611, 4.27], undefined, 0.11);
  const underside: Outline = [[-0.81,-2.13],[0.81,-2.13],[0.97,-1.81],[0.97,2.08],
    [0.87,2.19],[-0.87,2.19],[-0.97,2.08],[-0.97,-1.81]];
  const lip: Outline = [[-0.99,-2.586],[0.99,-2.586],[1.16,-2.27],[1.16,2.23],
    [1.02,2.4],[-1.02,2.4],[-1.16,2.23],[-1.16,-2.27]];
  const deck: Outline = [[-0.92,-1.55],[0.92,-1.55],[1.13,-1.25],[1.13,2.2],
    [1.01,2.32],[-1.01,2.32],[-1.13,2.2],[-1.13,-1.25]];
  hull.plate(dark, 0.32, 0.821, underside, lip);
  hull.plate(primary, 0.821, 1.104, lip, deck);
  hull.box(TRIM, [0, 0.823, -2.581], [1.95, 0.023, 0.016]);
  hull.box(IRON, [0, 0.982, -2.028], [1.14, 0.031, 0.32], [-0.267, 0, 0]);
  hull.box(dark, [0, 1.007, -2.013], [1.108, 0.035, 0.31], [-0.267, 0, 0]);
  hull.drum(SHADOW, [0, 1.114, -0.115], 1.04, 0.036, 'y', 32);
  hull.drum(IRON, [0, 1.155, -0.115], 0.893, 0.078, 'y', 28);
  for (const s of SIDES) {
    hull.box(RUBBER, [s * TRACK, 0.888, 0], [0.64, 0.043, 4.56]);
    hull.box(dark, [s * TRACK, 0.972, 0.02], [0.678, 0.13, 4.69], undefined, 0.033);
    for (const end of SIDES) {
      hull.box(primary, [s * TRACK, 0.836, end * 2.422], [0.67, 0.084, 0.445],
        [end * 0.718, 0, 0], 0.025);
      hull.box(IRON, [s * TRACK, 0.964, end * 2.265], [0.648, 0.037, 0.042]);
    }
    for (let panel = 0; panel < 6; panel++) {
      const z = (panel - 2.5) * 0.746;
      hull.box(0x443e34, [s * 1.456, 0.627, z], [0.042, 0.285, 0.721]);
      hull.box(panel % 3 === 0 ? light : primary, [s * 1.493, 0.85, z],
        [0.118, 0.474, 0.727], [0, 0, s * 0.069], 0.024);
      hull.box(IRON, [s * 1.554, 0.655, z], [0.022, 0.027, 0.7]);
      hull.box(dark, [s * 1.312, 1.053, z], [0.343, 0.055, 0.725]);
      for (const edge of SIDES) {
        hull.box(TRIM, [s * 1.55, 1.01, z + edge * 0.265], [0.035, 0.037, 0.037]);
        hull.box(IRON, [s * 1.276, 1.09, z + edge * 0.269], [0.37, 0.028, 0.04]);
      }
    }
    hull.box(stripe, [s * 1.559, 0.85, -1.83], [0.007, 0.433, unit ? 0.22 : 0.087], [0, 0, s * 0.069]);
    if (unit) hull.box(stripe, [s * 0.745, 0.967, -2.069], [0.201, 0.012, 0.995], [-0.267, 0, 0]);
    // Raised headlamp housings and tail lights.
    hull.box(IRON, [s * 1.269, 1.106, -2.08], [0.346, 0.194, 0.265], undefined, 0.03);
    hull.box(0xdcd9bd, [s * 1.269, 1.117, -2.215], [0.237, 0.097, 0.015]);
    for (let i = -1; i <= 1; i++) {
      hull.box(dark, [s * 1.269 + i * 0.124, 1.125, -2.249], [0.017, 0.169, 0.026]);
    }
    hull.box(IRON, [s * 1.215, 0.816, 2.522], [0.392, 0.172, 0.082], undefined, 0.023);
    hull.box(0xe53217, [s * 1.249, 0.829, 2.566], [0.204, 0.067, 0.018]);
    hull.box(0xffb639, [s * 1.097, 0.829, 2.566], [0.061, 0.067, 0.018]);
    hull.box(RUBBER, [s * TRACK, 0.518, 2.509], [0.627, 0.458, 0.043], [-0.061, 0, 0]);
    // Vent banks sit below the turret bustle. Their rhythm breaks up the rear deck.
    hull.box(IRON, [s * 0.54, 1.111, 1.741], [0.991, 0.04, 1.095]);
    hull.box(SHADOW, [s * 0.54, 1.13, 1.741], [0.885, 0.034, 0.961]);
    for (let j = 0; j < 15; j++) {
      hull.box(j % 5 === 0 ? light : dark, [s * 0.54, 1.157, 1.3 + j * 0.064],
        [0.861, 0.026, 0.045], [-0.4, 0, 0]);
    }
    hull.box(IRON, [s * 0.53, 1.183, 1.749], [0.032, 0.018, 0.972]);
    hull.box(SHADOW, [s * 0.52, 0.787, 2.404], [0.868, 0.305, 0.074]);
    for (let j = 0; j < 6; j++) {
      hull.box(IRON, [s * 0.52, 0.645 + j * 0.054, 2.451], [0.836, 0.031, 0.048], [-0.23, 0, 0]);
    }
    hull.rail(dark, [s * 0.79, 0.61, 2.289], [s * 0.785, 0.533, 2.484], 0.042);
    hull.rail(dark, [s * 0.602, 0.61, 2.289], [s * 0.606, 0.533, 2.484], 0.042);
    hull.rail(TRIM, [s * 0.606, 0.533, 2.484], [s * 0.785, 0.533, 2.484], 0.035);
  }

  const waist: Outline = [[-0.479,-1.26],[0.479,-1.26],[1.122,-0.51],[1.097,0.741],
    [0.83,1.122],[-0.83,1.122],[-1.097,0.741],[-1.122,-0.51]];
  const crown: Outline = [[-0.48,-0.889],[0.48,-0.889],[0.941,-0.364],[0.924,0.692],
    [0.702,1.008],[-0.702,1.008],[-0.924,0.692],[-0.941,-0.364]];
  head.plate(dark, 0.038, 0.225, crown, waist);
  head.plate(primary, 0.225, 0.72, waist, crown);
  head.plate(light, 0.72, 0.75, crown, crown);
  head.box(IRON, [0, 0.392, -1.15], [0.658, 0.416, 0.24], undefined, 0.075);
  head.box(dark, [0, 0.389, 1.062], [1.791, 0.459, 0.477], undefined, 0.046);
  for (const s of SIDES) {
    head.box(unit ? primary : dark, [s * 0.866, 0.383, -0.842], [0.896, 0.327, 0.238],
      [-0.37, -s * 0.849, 0], 0.043);
    head.box(primary, [s * 1.014, 0.448, 0.122], [0.255, 0.415, 1.182], undefined, 0.048);
    head.box(dark, [s * 1.074, 0.668, 0.134], [0.141, 0.025, 1.042]);
    head.box(stripe, [s * 1.144, 0.45, -0.283], [0.01, 0.331, unit ? 0.125 : 0.058]);
    head.box(stripe, [s * 1.144, 0.45, -0.185], [0.01, 0.331, 0.023]);
    head.rail(IRON, [s * 1.157, 0.193, -0.361], [s * 1.157, 0.193, 0.723], 0.018);
    for (let j = 0; j < 3; j++) {
      head.rail(IRON, [s * 1.157, 0.193, -0.361 + j * 0.541],
        [s * 1.098, 0.338, -0.361 + j * 0.541]);
    }
    // Optical prisms, recessed hatches, hinges, guards and handles.
    const z = s > 0 ? -0.063 : 0.135;
    head.drum(IRON, [s * 0.444, 0.785, z], 0.376, 0.075, 'y', 24);
    head.drum(dark, [s * 0.444, 0.829, z], 0.344, 0.064, 'y', 24);
    head.drum(primary, [s * 0.444, 0.857, z], 0.309, 0.053, 'y', 24);
    head.drum(IRON, [s * 0.444, 0.876, z + 0.273], 0.045, 0.327, 'x', 8);
    for (const end of SIDES) {
      head.rail(TRIM, [s * 0.444 + end * 0.096, 0.872, z], [s * 0.444 + end * 0.096, 0.949, z]);
    }
    head.rail(TRIM, [s * 0.444 - 0.096, 0.949, z], [s * 0.444 + 0.096, 0.949, z]);
    for (let j = 0; j < 6; j++) {
      const a = j * Math.PI / 3;
      head.box(IRON, [s * 0.444 + 0.349 * Math.sin(a), 0.85, z + 0.349 * Math.cos(a)],
        [0.141, 0.082, 0.054], [0, a, 0]);
    }
    // Canvas roll, webbing straps and a low rear basket.
    head.drum(0x615a43, [s * 0.444, 0.726, 1.042], 0.174, 0.838, 'x');
    for (const end of SIDES) {
      head.drum(0x34362c, [s * 0.444 + end * 0.268, 0.726, 1.042], 0.179, 0.052, 'x');
      head.rail(IRON, [s * 0.435 + end * 0.289, 0.181, 1.352], [s * 0.435 + end * 0.289, 0.61, 1.352]);
    }
    head.box(primary, [s * 0.447, 0.416, 1.273], [0.793, 0.299, 0.105], undefined, 0.031);
    head.box(IRON, [s * 0.422, 0.416, 1.336], [0.298, 0.086, 0.033]);
    lenses.box(trimColor, [s * 0.422, 0.416, 1.357], [0.217, 0.036, 0.031]);
    head.drum(dark, [s * 0.781, 0.766, 0.623], 0.071, 0.147);
    head.drum(IRON, [s * 0.781, 0.855, 0.623], 0.033, 0.084);
    const height = s > 0 ? 2.1 : 1.778;
    head.rail(RUBBER, [s * 0.781, 0.851, 0.623], [s * 0.811, height, 0.766], 0.008);
    head.box(TRIM, [s * 0.811, height, 0.766], [0.018, 0.06, 0.018]);
  }
  stencil(head, local, 1.144, 0.454, 0.22);
  head.rail(IRON, [-0.903, 0.605, 1.346], [0.903, 0.605, 1.346], 0.022);
  head.rail(IRON, [-0.903, 0.215, 1.346], [0.903, 0.215, 1.346], 0.022);
  head.box(dark, [0.428, 0.877, -0.646], [0.411, 0.242, 0.284], undefined, 0.026);
  head.box(SHADOW, [0.428, 0.886, -0.794], [0.331, 0.166, 0.035]);
  lenses.box(trimColor, [0.426, 0.886, -0.815], [0.228, 0.091, 0.029]);
  head.box(light, [0.428, 1.012, -0.679], [0.425, 0.027, 0.335]);

  tube.drum(dark, [0, 0, -0.377], 0.212, 0.604, 'z');
  tube.drum(IRON, [0, 0, -1.913], 0.089, 2.72, 'z');
  tube.drum(primary, [0, 0, -1.127], 0.132, 0.991, 'z');
  tube.drum(dark, [0, 0, -1.815], 0.155, 0.451, 'z');
  tube.drum(primary, [0, 0, -2.471], 0.106, 0.823, 'z');
  for (const z of [-0.706, -1.591, -1.993, -2.822]) {
    tube.drum(IRON, [0, 0, z], z > -2 ? 0.158 : 0.115, 0.058, 'z');
  }
  tube.drum(INK, [0, 0, -2.919], 0.092, 0.062, 'z');
  tube.drum(dark, [0, 0, -3.187], 0.123, 0.316, 'z');
  tube.drum(SHADOW, [0, 0, -3.347], 0.086, 0.009, 'z');

  const attach = (batch: ArmorBatch, parent: THREE.Group, material = bodyMaterial) => {
    const mesh = new THREE.Mesh(batch.finish(), material);
    mesh.castShadow = mesh.receiveShadow = material !== glow;
    parent.add(mesh);
  };
  attach(hull, group);
  attach(head, turret);
  attach(tube, gunPitch);
  attach(lenses, turret, glow);

  const last = new THREE.Vector3();
  let lastYaw = group.rotation.y;
  let initialized = false;
  function update(distance = 0, dt = 0) {
    if (initialized && dt > 0) {
      const yaw = group.rotation.y;
      const travel = distance || -(group.position.x - last.x) * Math.sin(yaw)
        - (group.position.z - last.z) * Math.cos(yaw);
      const turn = Math.atan2(Math.sin(yaw - lastYaw), Math.cos(yaw - lastYaw));
      if (Math.abs(travel) + Math.abs(turn) > 0.0001 && Math.abs(travel) < 5) drive(travel, turn);
    }
    last.copy(group.position);
    lastYaw = group.rotation.y;
    initialized = true;
  }
  return { group, turret, gunPitch, bodyMaterial, glow, update };
}
