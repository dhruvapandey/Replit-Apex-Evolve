import * as THREE from 'three';
import { createInfantryAudio } from './infantryAudio';
import { createCasualty } from './infantryFallen';
import { INFANTRY, isFirearm, isInfantryWeapon } from './infantry';
import { createSoldier, createViewWeapon, type InfantryPose } from './infantryModels';
import { ADS_ZOOM } from './mouseAim';
import type { OnlineEvent, OnlinePlayer, OnlineSnapshot, OnlineWeapon, PlayerId } from './protocol';
import { disposeOnlineScene } from './renderWorld';

// The view weapon gets its own depth buffer and lens. Optical zoom magnifies
// the street, not the hands, and the barrel cannot clip through a nearby wall.
export function createInfantryView(scene: THREE.Scene, host: HTMLElement, local: PlayerId, ids: readonly PlayerId[], solo: boolean) {
  const audio = createInfantryAudio();
  const arms = createViewWeapon();
  const view = new THREE.Scene();
  const lens = new THREE.PerspectiveCamera(62, 1, 0.01, 6);
  const sun = new THREE.DirectionalLight(0xffead3, 3.4);
  sun.position.set(-3, 5, 2);
  const rim = new THREE.DirectionalLight(0xbfdeff, 2.7);
  rim.position.set(3, 2, -4);
  const flare = new THREE.PointLight(0xffb556, 0, 1.4);
  flare.position.set(0.12, -0.06, -0.8);
  view.add(arms.group, sun, rim, flare, new THREE.HemisphereLight(0xfff8ec, 0x98826d, 1.8));
  function recruit(id: PlayerId) {
    const model = createSoldier(id === local, Math.max(0, Number(id.slice(1)) - 2));
    scene.add(model.group);
    return { model, casualty: createCasualty(model), last: new THREE.Vector3(),
      recoil: 0, launch: 0, movement: 0, sprint: 0, aim: 0, stride: 0, slash: 1 };
  }
  const units = new Map(ids.map(id => [id, recruit(id)]));
  const directions = new THREE.Vector3();
  const traces = Array.from({ length: 16 }, () => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({
      color: 0xffda88, transparent: true, depthWrite: false, toneMapped: false,
    }));
    mesh.visible = false;
    scene.add(mesh);
    return { mesh, life: 0 };
  });
  let next = 0, hit = 0, distanceWalked = 0, side = 1, reload = 0, danger = 0, bearing = 0;
  let weapon: OnlineWeapon = 'rifle';
  const marker = host.querySelector<HTMLElement>('.infantry-hit')!;
  const incoming = host.querySelector<HTMLElement>('.infantry-bearing')!;
  const reticle = host.querySelector<HTMLElement>('.infantry-aim')!;
  const confirmation = host.querySelector<HTMLElement>('.infantry-confirm')!;
  let confirmTime = 0;
  let carrying: PlayerId | undefined, dropped: PlayerId | undefined, lastAlarm = 0;
  let buildings: OnlineSnapshot['buildings'] = [];
  function sync(snapshot: OnlineSnapshot) {
    buildings = snapshot.buildings;
    const alarm = snapshot.phase === 'playing' ? snapshot.alarm ?? 0 : 0;
    // Pace the siren by simulation time, never by frame count or wall clock.
    if (alarm > 0 && (alarm > lastAlarm || lastAlarm - alarm >= 2.4)) {
      audio.alarm();
      lastAlarm = alarm;
    } else if (!alarm) lastAlarm = 0;
    if (snapshot.carrying !== carrying) {
      dropped = carrying;
      carrying = snapshot.carrying;
      if (carrying) units.get(carrying)?.casualty.reset();
    }
    if (snapshot.phase === 'countdown') dropped = undefined;
  }
  function event(e: OnlineEvent, listener: OnlinePlayer, yaw: number, volume: number) {
    const own = e.owner === local;
    if (e.kind === 'round') confirmTime = 0;
    if (own && e.affected && (e.kind === 'flash' || e.kind === 'smoke')) {
      confirmation.dataset.effect = e.kind;
      const label = e.kind === 'flash' ? 'ENEMY FLASHED' : 'ENEMY IN SMOKE';
      confirmation.textContent = e.affected === 1 ? label : label + ' ×' + e.affected;
      confirmTime = 1.45;
    }
    const dx = e.x - listener.x, dz = e.z - listener.z;
    const pan = (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / Math.max(1, Math.hypot(dx, dz));
    audio.event(e, volume, own && e.kind === 'shot' ? 0 : pan, own);
    if (e.kind === 'hurt' && own && e.player !== local) {
      const strong = e.headshot || e.weapon === 'knife';
      hit = strong ? 0.34 : 0.19;
      marker.classList.toggle('critical', strong);
    }
    if (e.kind === 'hurt' && e.player === local && e.owner) {
      const attacker = units.get(e.owner)?.model.group.position;
      if (attacker) {
        bearing = Math.atan2(attacker.x - listener.x, listener.z - attacker.z);
        danger = 0.84;
      }
    }
    if (e.kind !== 'shot' || !e.owner || !isInfantryWeapon(e.weapon)) return;
    const unit = units.get(e.owner);
    if (e.weapon === 'knife') {
      if (unit) unit.slash = 0;
      return;
    }
    if (unit) {
      unit.recoil = 1;
      if (e.weapon === 'bazooka') unit.launch = 0.15;
    }
    if (!e.end || e.weapon === 'bazooka' || e.suppressed) return;
    const length = directions.set(e.end.x - e.x, e.end.y - e.y, e.end.z - e.z).length();
    if (length < 1.4) return;
    const trace = traces[next++ % traces.length];
    trace.life = 0.083;
    const beam = trace.mesh;
    // Begin at the camera-side muzzle, not inside the eye. End at the actual
    // authority hit, including any spread applied by a prolonged burst.
    beam.position.set(e.x, e.y, e.z).addScaledVector(directions, 0.92 / length);
    const offset = own && units.get(local)!.aim > 0.5 ? 0.02 : 0.17;
    const horizontal = Math.hypot(directions.x, directions.z) || 1;
    beam.position.x -= offset * directions.z / horizontal;
    beam.position.z += offset * directions.x / horizontal;
    beam.position.y -= own ? offset : 0.25;
    directions.set(e.end.x, e.end.y, e.end.z);
    beam.lookAt(directions);
    const width = own ? 0.006 : 0.016;
    beam.scale.set(width, width, beam.position.distanceTo(directions));
    beam.position.lerp(directions, 0.5);
    beam.visible = true;
  }
  function pose(player: OnlinePlayer, dt: number, current: OnlineWeapon, pitch: number, ads: boolean) {
    const kit = player.infantry;
    if (!kit || !isInfantryWeapon(current)) return;
    const unit = units.get(player.id)!;
    unit.casualty.reset();
    // The last rocket causes an immediate automatic swap in the simulation.
    // Finish the discharge on the tube instead of flashing the replacement AK.
    if (unit.launch > 0) {
      current = 'bazooka';
      unit.launch = Math.max(0, unit.launch - dt);
    }
    const self = player.id === local;
    const pos = unit.model.group.position;
    const travel = Math.hypot(pos.x - unit.last.x, pos.z - unit.last.z);
    unit.last.copy(pos);
    const speed = travel < 1 ? travel / dt : 0;
    const blend = 1 - Math.exp(-16 * dt);
    unit.movement += (Math.min(1, speed / INFANTRY.walk) - unit.movement) * blend;
    unit.sprint += (+(!ads && speed > INFANTRY.walk + 1) - unit.sprint) * blend;
    unit.aim += (+(ads && !kit.reload) - unit.aim) * (1 - Math.exp(-24 * dt));
    if (current === 'knife') {
      unit.aim = unit.recoil = 0;
      unit.slash = Math.min(1, unit.slash + dt / INFANTRY.knife.interval);
    } else unit.slash = 1;
    unit.stride += dt;
    const state: InfantryPose = {
      weapon: current, ads: unit.aim, crouch: +kit.crouch, recoil: unit.recoil, slash: unit.slash,
      movement: unit.movement, sprint: unit.sprint, time: unit.stride, pitch,
      // Only bots stop firing in smoke. Keep a human's weapon visible.
      blind: player.blind, smoked: solo && !self ? player.smoked : 0, suppressed: kit.suppressed,
      reload: kit.reload && player.weapon === current && isFirearm(current) ? 1 - kit.reload / INFANTRY[current].reload : 0,
    };
    if (unit.model.group.visible) unit.model.update(state);
    if (self) {
      if (weapon !== current && current === 'knife') audio.drawKnife();
      else if (weapon !== current || !!reload !== !!kit.reload) audio.latch();
      weapon = current;
      reload = kit.reload;
      if (travel < 1 && !kit.vy) distanceWalked += travel;
      if (distanceWalked > (kit.crouch ? 1.12 : 1.78)) {
        distanceWalked = 0;
        audio.footstep((side *= -1) * 0.22, kit.crouch ? 0.25 : 0.55 + unit.sprint * 0.42);
      }
      arms.update(state);
      flare.intensity = current === 'rifle' && kit.suppressed ? 0 :
        Math.max(0, unit.recoil - 0.67) * (current === 'bazooka' ? 6 : 3);
      reticle.classList.toggle('scoped', unit.aim > 0.6);
      reticle.style.setProperty('--gap', Math.round(5 + kit.bloom * 9 + unit.recoil * 3 + unit.sprint * 4) + 'px');
      marker.style.opacity = String(Math.min(1, hit * 11));
      confirmation.style.opacity = String(Math.min(1, confirmTime * 3));
      confirmTime = Math.max(0, confirmTime - dt);
      hit = Math.max(0, hit - dt);
      if (danger > 0) {
        danger = Math.max(0, danger - dt);
        incoming.style.transform = 'translate(-50%, -50%) rotate(' + (bearing + unit.model.group.rotation.y) + 'rad)';
        incoming.style.opacity = String(Math.min(1, danger * 2));
      }
      for (const trace of traces) {
        if (!trace.mesh.visible) continue;
        trace.mesh.material.opacity = 0.45 * trace.life / 0.083;
        trace.life -= dt;
        trace.mesh.visible = trace.life > 0;
      }
    }
    unit.recoil = Math.max(0, unit.recoil - dt * 8.5);
  }
  function render(renderer: THREE.WebGLRenderer, aspect: number) {
    if (lens.aspect !== aspect) {
      lens.aspect = aspect;
      lens.updateProjectionMatrix();
    }
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(view, lens);
    renderer.autoClear = true;
  }
  return {
    unlock: audio.unlock, event, pose, render, sync,
    fallen(player: OnlinePlayer, dt: number) {
      const unit = units.get(player.id)!;
      if (player.id === carrying) {
        unit.model.group.visible = false;
        return;
      }
      // Settle directly in the new spot instead of replaying the fall.
      unit.casualty.update(player, player.id === dropped ? 2 : dt, buildings);
      if (player.id === dropped) dropped = undefined;
    },
    group(id: PlayerId) {
      if (!units.has(id)) units.set(id, recruit(id));
      return units.get(id)!.model.group;
    },
    get zoom() { return 1 + (ADS_ZOOM - 1) * units.get(local)!.aim; },
    pointer(x: number, y: number) {
      reticle.style.left = 50 * (1 + x) + '%';
      reticle.style.top = 50 * (1 - y) + '%';
    },
    dispose() { disposeOnlineScene(view); audio.close(); },
  };
}
