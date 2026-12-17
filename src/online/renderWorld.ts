import * as THREE from 'three';
import { ARENA_CONFIGS, type ArenaId } from '../game/arenas';
import { BREACH_RADIUS } from '../game/breaching';
import { createRampOverpass } from '../game/ramps';
import type { OnlineBuilding } from './protocol';

/** Deliberately shares the established game's tank silhouette, not its simulation. */
export function createOnlineTank(color: number, local: boolean) {
  const group = new THREE.Group();
  const bodyMaterial = new THREE.MeshStandardMaterial({ color, metalness: 0.55, roughness: 0.34 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x202a2b, metalness: 0.65, roughness: 0.48 });
  const glow = new THREE.MeshStandardMaterial({
    color: local ? 0x50ffdf : 0xffa35d,
    emissive: local ? 0x00ad97 : 0xf87930, emissiveIntensity: 1.7,
  });
  const body = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.65, 3.2), bodyMaterial);
  body.position.y = 0.55;
  body.castShadow = true;
  group.add(body);
  const nose = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.35, 1.05), bodyMaterial);
  nose.position.set(0, 0.87, -1.35);
  nose.rotation.x = -0.1;
  group.add(nose);
  const turret = new THREE.Group();
  turret.position.y = 1.07;
  const armor = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.92, 0.48, 8), bodyMaterial);
  armor.rotation.x = Math.PI / 2;
  turret.add(armor);
  const gunPitch = new THREE.Group();
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.15, 2.15, 10), dark);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.05, -1.4);
  gunPitch.add(barrel);
  turret.add(gunPitch);
  group.add(turret);
  [-1.2, 1.2].forEach((x) => {
    const track = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.55, 3.45), dark);
    track.position.set(x, 0.38, 0);
    track.castShadow = true;
    group.add(track);
  });
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.08, 0.08), glow);
  lamp.position.set(0, 0.73, -1.65);
  group.add(lamp);
  return { group, turret, gunPitch, bodyMaterial, glow };
}

function breachUniforms(material: THREE.MeshStandardMaterial) {
  const uniforms = {
    count: { value: 0 },
    centers: { value: Array.from({ length: 8 }, () => new THREE.Vector3()) },
    axes: { value: Array.from({ length: 8 }, () => 0) },
  };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.onlineBreachCount = uniforms.count;
    shader.uniforms.onlineBreachCenters = uniforms.centers;
    shader.uniforms.onlineBreachAxes = uniforms.axes;
    shader.vertexShader = `varying vec3 vOnlineWorld;\n${shader.vertexShader}`;
    shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>',
      '#include <project_vertex>\nvOnlineWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = `uniform int onlineBreachCount;
      uniform vec3 onlineBreachCenters[8]; uniform float onlineBreachAxes[8];
      varying vec3 vOnlineWorld;\n${shader.fragmentShader}`;
    shader.fragmentShader = shader.fragmentShader.replace('#include <clipping_planes_fragment>', `
      #include <clipping_planes_fragment>
      for (int i = 0; i < 8; i++) {
        if (i >= onlineBreachCount) break;
        vec3 delta = vOnlineWorld - onlineBreachCenters[i];
        float d = onlineBreachAxes[i] < 0.5 ? length(delta.yz) : length(delta.xy);
        if (d < ${BREACH_RADIUS.toFixed(3)}) discard;
      }`);
  };
  material.customProgramCacheKey = () => 'online-breach-v1';
  return uniforms;
}

export function createOnlineWorld(scene: THREE.Scene, arenaId: ArenaId) {
  const arena = ARENA_CONFIGS[arenaId];
  const city = arena.environment === 'city';
  scene.background = new THREE.Color(arena.colors.background);
  scene.fog = new THREE.Fog(arena.colors.fog, 70, 290);
  scene.add(new THREE.HemisphereLight(0xcdeeff, 0x283c35, 2.9));
  const sun = new THREE.DirectionalLight(city ? 0xffe5bf : 0xbceaff, 3.8);
  sun.position.set(-34, 64, 24);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -100, right: 100, top: 55, bottom: -55, far: 180 });
  scene.add(sun);
  const water = new THREE.Mesh(new THREE.PlaneGeometry(420, 260),
    new THREE.MeshStandardMaterial({ color: city ? 0x145d71 : 0x0a202d, metalness: 0.25, roughness: 0.4 }));
  water.rotation.x = -Math.PI / 2;
  water.position.y = -0.45;
  scene.add(water);
  const floor = new THREE.MeshStandardMaterial({ color: arena.colors.floor, roughness: 0.86, metalness: 0.15 });
  const accent = new THREE.MeshStandardMaterial({ color: arena.colors.accent,
    emissive: city ? 0x8c591a : 0x00b3a2, emissiveIntensity: 0.5, roughness: 0.5 });
  const road = new THREE.MeshStandardMaterial({ color: 0x273236, roughness: 0.92 });
  const line = new THREE.MeshBasicMaterial({ color: city ? 0xd8bd68 : 0x63c9bf });
  const box = (width: number, height: number, depth: number, material: THREE.Material,
    x: number, y: number, z: number, parent: THREE.Object3D = scene) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
    mesh.position.set(x, y, z);
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  arena.sectors.forEach((sector, sectorIndex) => {
    const centerX = (sector.minX + sector.maxX) / 2;
    const width = sector.maxX - sector.minX;
    const depth = sector.maxZ - sector.minZ;
    box(width, 0.5, depth, floor, centerX, -0.25, 0);
    const grid = new THREE.GridHelper(width, 38, arena.colors.gridMajor, arena.colors.gridMinor);
    grid.position.set(centerX, 0.015, 0);
    const gridMaterial = grid.material as THREE.Material;
    gridMaterial.transparent = true;
    gridMaterial.opacity = city ? 0.16 : 0.38;
    scene.add(grid);
    if (city) {
      [-22, 0, 22].forEach((offset) => {
        box(7.2, 0.025, depth, road, centerX + offset, 0.018, 0);
        for (let z = -34; z < 35; z += 7) box(0.12, 0.035, 3.2, line, centerX + offset, 0.04, z);
      });
      [-24, 0, 24].forEach((z) => {
        box(width, 0.025, 7.2, road, centerX, 0.03, z);
        for (let x = sector.minX + 3; x < sector.maxX - 2; x += 7) box(3.2, 0.03, 0.12, line, x, 0.055, z);
      });
    }
    // Deliberately leave exactly the physical single bridge's opening in each shore.
    [sector.minZ, sector.maxZ].forEach((z) => box(width, 0.18, 0.14, accent, centerX, 0.13, z));
    [sector.minX, sector.maxX].forEach((x) => {
      const inner = sectorIndex === 0 ? x === sector.maxX : x === sector.minX;
      if (!inner) box(0.14, 0.18, depth, accent, x, 0.13, 0);
      else {
        const bridge = arena.bridges[0];
        box(0.14, 0.18, bridge.minZ - sector.minZ, accent, x, 0.13, (sector.minZ + bridge.minZ) / 2);
        box(0.14, 0.18, sector.maxZ - bridge.maxZ, accent, x, 0.13, (bridge.maxZ + sector.maxZ) / 2);
      }
    });
  });
  arena.bridges.forEach((bridge) => {
    const length = bridge.maxX - bridge.minX;
    const width = bridge.maxZ - bridge.minZ;
    const x = (bridge.minX + bridge.maxX) / 2;
    const z = (bridge.minZ + bridge.maxZ) / 2;
    box(length, 0.3, width, road, x, -0.13, z);
    [bridge.minZ, bridge.maxZ].forEach((edge) => box(length, 0.38, 0.14, accent, x, 0.21, edge));
    for (let markX = bridge.minX + 2; markX < bridge.maxX; markX += 4) box(1.8, 0.04, 0.12, line, markX, 0.06, z);
  });

  const buildings = arena.cover.map(([x, z, width, height, depth], index) => {
    const group = new THREE.Group();
    scene.add(group);
    const material = new THREE.MeshStandardMaterial({ color: arena.colors.cover,
      roughness: city ? 0.8 : 0.55, metalness: city ? 0.06 : 0.3 });
    const breach = breachUniforms(material);
    const wall = box(width, height, depth, material, x, height / 2, z, group);
    wall.castShadow = true;
    const decorMaterial = new THREE.MeshStandardMaterial({ color: city ? 0xffd78a : 0x49e1c6,
      emissive: city ? 0xe6aa42 : 0x14c6b3, emissiveIntensity: 0.7 });
    const decorBreach = breachUniforms(decorMaterial);
    if (city) {
      for (let y = 1.1; y < height - 0.35; y += 1.45) {
        box(width * 0.66, 0.22, 0.05, decorMaterial, x, y, z - depth / 2 - 0.03, group);
        box(width * 0.66, 0.22, 0.05, decorMaterial, x, y, z + depth / 2 + 0.03, group);
        box(0.05, 0.22, depth * 0.66, decorMaterial, x - width / 2 - 0.03, y, z, group);
        box(0.05, 0.22, depth * 0.66, decorMaterial, x + width / 2 + 0.03, y, z, group);
      }
      if (!arena.rampBuildingIndices.includes(index)) {
        box(width * 0.42, 0.4, depth * 0.42, road, x, height + 0.2, z, group);
      }
    } else box(width * 0.72, 0.08, 0.06, decorMaterial, x, height - 0.28, z - depth / 2 - 0.04, group);
    const rubble = box(width * 0.86, 0.22, depth * 0.86, road, x, 0.11, z);
    rubble.visible = false;
    return { group, rubble, material, baseColor: material.color.clone(), breach, decorBreach };
  });
  const rampMaterial = new THREE.MeshStandardMaterial({ color: city ? 0x4b5455 : 0x2e515c, metalness: 0.6, roughness: 0.45 });
  const rampGroups = new Map<number, THREE.Group>();
  arena.rampBuildingIndices.forEach((index) => {
    const ramp = createRampOverpass(index, arena.cover[index]);
    const rampGroup = new THREE.Group();
    rampGroups.set(index, rampGroup);
    scene.add(rampGroup);
    const slopeLength = Math.hypot(ramp.approachLength, ramp.topHeight);
    const angle = Math.atan2(ramp.topHeight, ramp.approachLength);
    [-1, 1].forEach((side) => {
      const x = ramp.centerX + side * (ramp.buildingWidth + ramp.approachLength) / 2;
      const slope = box(slopeLength, 0.2, ramp.laneWidth, rampMaterial, x, ramp.topHeight / 2 - 0.1, ramp.centerZ, rampGroup);
      slope.rotation.z = side < 0 ? angle : -angle;
      [-1, 1].forEach((edge) => {
        const rail = box(slopeLength, 0.3, 0.12, accent, x, ramp.topHeight / 2 + 0.22,
          ramp.centerZ + edge * (ramp.laneWidth / 2 - 0.06), rampGroup);
        rail.rotation.z = slope.rotation.z;
      });
    });
    box(ramp.buildingWidth, 0.2, ramp.laneWidth, rampMaterial, ramp.centerX, ramp.topHeight - 0.1, ramp.centerZ, rampGroup);
    [-1, 1].forEach((edge) => box(ramp.buildingWidth, 0.3, 0.12, accent, ramp.centerX,
      ramp.topHeight + 0.22, ramp.centerZ + edge * (ramp.laneWidth / 2 - 0.06), rampGroup));
  });

  return {
    syncBuildings(states: OnlineBuilding[]) {
      states.forEach((state) => {
        const visual = buildings[state.id];
        if (!visual) return;
        visual.group.visible = !state.destroyed;
        visual.rubble.visible = state.destroyed;
        const rampGroup = rampGroups.get(state.id);
        if (rampGroup) rampGroup.visible = !state.destroyed;
        const health = Math.max(0, state.health / Math.max(1, state.maxHealth));
        visual.material.color.copy(visual.baseColor).multiplyScalar(0.5 + health * 0.5);
        [visual.breach, visual.decorBreach].forEach((uniforms) => {
          uniforms.count.value = Math.min(8, state.breaches.length);
          state.breaches.slice(0, 8).forEach((entry, i) => {
            uniforms.centers.value[i].set(entry.center.x, entry.center.y, entry.center.z);
            uniforms.axes.value[i] = entry.axis === 'x' ? 0 : 1;
          });
        });
      });
    },
  };
}

/** Shared meshes/materials are disposed once, including inactive pooled objects. */
export function disposeOnlineScene(scene: THREE.Scene) {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  scene.traverse((object) => {
    if (object instanceof THREE.Mesh || object instanceof THREE.LineSegments) {
      geometries.add(object.geometry);
      (Array.isArray(object.material) ? object.material : [object.material]).forEach((item) => materials.add(item));
    }
    if (object instanceof THREE.DirectionalLight) object.shadow.dispose();
  });
  geometries.forEach((geometry) => geometry.dispose());
  materials.forEach((material) => material.dispose());
}
