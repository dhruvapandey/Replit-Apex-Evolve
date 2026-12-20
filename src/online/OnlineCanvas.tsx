import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { ARENA_CONFIGS } from '../game/arenas';
import { installCombatBrowserGuards } from '../game/browserGuards';
import {
  CHASE_DISTANCE, CHASE_FOV, CHASE_PIVOT, CHASE_RETICLE_Y, CLASSIC_FOV, INFANTRY_FOV,
  chaseAngles, chasePointer, edgePan, infantryLook, mouseLook, shoulderAim,
} from './mouseAim';
import { createCombatAudio, soundVolumeForDistance, type CombatSound } from '../game/combatAudio';
import { shouldSuppressCombatKey, tacticalLookAhead } from '../game/input';
import { tankPositionBlocked } from '../game/physics';
import { createRampOverpass, rampClearsBuilding } from '../game/ramps';
import { positionOnPlayableSurface } from '../game/worldTopology';
import {
  emptyOnlineInput, ONLINE_MORTAR_RANGE, SQUAD_IDS,
  type OnlineInput, type OnlinePlayer, type OnlineSnapshot, type OnlineWeapon, type PlayerId,
} from './protocol';
import { predictOnlineMovement } from './simulation';
import { reachableBody } from './operation';
import { onlineAimAppearance } from './aimAppearance';
import { createArmor } from './armor';
import { cycleWeapon, eyeHeight, INFANTRY, isInfantryWeapon, usableWeapon } from './infantry';
import { createInfantryView } from './infantryView';
import './infantryView.css';
import { createDelhiEffects } from './delhiEffects';
import { createDroneView } from './droneView';
import type { BriefingFrame } from './briefing';
import { createBriefingCamera } from './briefingCamera';
import { SurveillanceHud } from './SurveillanceHud';
import { createDelhiTraffic } from './delhiTraffic';
import { createPatrolVisuals } from './delhiPatrols';
import { createDelhiWorld } from './delhiWorld';
import { delhiWalls } from '../game/delhi';
import { hasHideouts, hideoutRoofHit } from '../game/delhiHideouts';
import type { Preferences } from '../ui/preferences';
import { createOnlineWorld, disposeOnlineScene } from './renderWorld';
import { TouchControls } from './TouchControls';
import type { TouchAction, TouchHandlers } from './touchInput';

export type CameraMode = 'CHASE' | 'COCKPIT' | 'TACTICAL';
export const DEFAULT_CAMERA: CameraMode = 'COCKPIT';
type Props = {
  briefing?: BriefingFrame | null;
  touch: boolean;
  snapshot: OnlineSnapshot;
  playerId: PlayerId;
  solo: boolean;
  onInput: (input: OnlineInput) => void;
  onCameraChange?: (camera: CameraMode) => void;
  onWeaponChange?: (weapon: OnlineWeapon) => void;
  controls: { current: {capture: () => void; release: () => void} | null };
  settings: Preferences;
  onCapture: (active: boolean) => void;
};
type Prediction = { input: OnlineInput; dt: number };
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const angleDelta = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
const gameKeys = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'ShiftRight',
  'KeyV', 'KeyQ', 'KeyC', 'KeyF', 'KeyR', 'Escape']);
const actions: Partial<Record<string, TouchAction>> = {
  KeyV: 'camera', KeyQ: 'weapon', KeyR: 'center', KeyC: 'smoke', KeyF: 'flash', Escape: 'pause',
};
const footActions: Partial<Record<string, TouchAction>> = {
  ...actions, KeyR: 'reload', Space: 'jump', Digit1: 'rifle', Digit2: 'pistol', Digit3: 'knife',
  Digit4: 'bazooka', KeyG: 'carry', KeyB: 'suppress',
};
const footKeys = new Set([...gameKeys, 'Space', 'ControlLeft', 'ControlRight', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'KeyB', 'KeyG', 'KeyE', 'KeyX']);

export function OnlineCanvas(props: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const callbacks = useRef(props);
  callbacks.current = props;
  const sequence = useRef(0);
  const captureRef = useRef<() => void>(() => undefined);
  const touchInput = useRef<TouchHandlers | null>(null);
  const [captured, setCaptured] = useState(false);
  const [hasPlayed, setHasPlayed] = useState(false);
  const [cameraMode, setCameraMode] = useState<CameraMode>(DEFAULT_CAMERA);
  const [aimWeapon, setAimWeapon] = useState<OnlineWeapon>('cannon');
  const [fallback, setFallback] = useState(false);
  const [failure, setFailure] = useState('');
  const [patrolsCleared, setPatrolsCleared] = useState(0);
  const arenaId = props.snapshot.arenaId;
  const playerId = props.playerId;
  const touch = props.touch;
  const infantry = !!props.snapshot.infantry;
  const hideouts = hasHideouts(props.snapshot);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !touch || callbacks.current.settings.scale > 1,
        powerPreference: 'high-performance',
      });
    } catch {
      setFailure('WebGL is unavailable. Enable hardware acceleration, then reload to enter the arena.');
      return;
    }
    const scene = new THREE.Scene();
    const arena = ARENA_CONFIGS[arenaId];
    const arenaRamps = arena.rampBuildingIndices.map((index) => createRampOverpass(index, arena.cover[index]));
    const city = arenaId === 'delhi' ? createDelhiWorld(scene, hideouts) : null;
    const effects3D = city ? createDelhiEffects(scene, infantry) : null;
    const combatAudio = infantry ? null : createCombatAudio();
    const traffic = city && (infantry || callbacks.current.solo) ? createDelhiTraffic(scene, event => {
      effects3D?.event(event);
      const player = callbacks.current.snapshot.players[0];
      const distance = Math.hypot(player.x-event.x, player.z-event.z);
      combatAudio?.play(event.kind === 'blast' ? 'explosion' : 'tank-hit', .55 * soundVolumeForDistance(distance));
    }, infantry) : null;
    const patrols = !infantry && effects3D && callbacks.current.snapshot.squad
      ? createPatrolVisuals(scene, effects3D.event, setPatrolsCleared) : null;
    const world = city ?? createOnlineWorld(scene, arenaId);
    const settings = callbacks.current.settings;
    const controls = callbacks.current.controls;
    const camera = new THREE.PerspectiveCamera(70, 1, 0.08, city ? 1000 : 360);
    const reel = callbacks.current.briefing ? createBriefingCamera() : null;
    const reduceMotion = reel && window.matchMedia('(prefers-reduced-motion: reduce)');
    const canvas = renderer.domElement;
    canvas.tabIndex = 0;
    canvas.setAttribute('aria-label', infantry ? touch
      ? 'Infantry. Left stick to move, swipe to aim, hold Fire to shoot, tap ADS to zoom.'
      : 'Infantry. Click to control. WASD move, Shift sprint, X or Ctrl crouch, Space jump, right click or E aim, left click attack, R reload, Q cycle weapons, 1 AK-47, 2 pistol, 3 knife, V camera, C smoke, F flash, Escape release.'
      : touch
      ? 'Tank arena. Left stick to drive, swipe to aim, hold Fire to shoot.'
      : 'Tank arena. Click to control. WASD move, Shift sprint in Delhi, mouse aim, V camera, Q weapon, C smoke, F flash, Escape release.');
    Object.assign(canvas.style, { display: 'block', width: '100%', height: '100%', outline: 'none', touchAction: 'none' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, settings.scale));
    // Keep the default phone profile at native CSS resolution without a second shadow pass.
    renderer.shadowMap.enabled = touch ? settings.scale > 1 : settings.scale >= 1;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = city ? 1.15 : 1.4;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.prepend(canvas);
    scene.add(camera);
    let bounds = canvas.getBoundingClientRect();
    const resize = () => {
      const width = Math.max(1, host.clientWidth);
      const height = Math.max(1, host.clientHeight);
      renderer.setSize(width, height, false);
      bounds = canvas.getBoundingClientRect();
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(host);
    resize();

    const ids = callbacks.current.snapshot.squad ? callbacks.current.snapshot.players.map(p => p.id) : SQUAD_IDS.slice(0, 2);
    const foot = infantry ? createInfantryView(scene, host, playerId, ids, callbacks.current.solo) : null;
    const alarm = foot?.alarm ?? combatAudio!.alarm;
    const drone = effects3D && callbacks.current.solo && callbacks.current.snapshot.squad
      ? createDroneView(scene, effects3D.event, foot?.rotor ?? combatAudio!.rotor) : null;
    function addModel(id: PlayerId) {
      const tank = foot ? null : createArmor(id === playerId, callbacks.current.snapshot.squad ? id : undefined);
      const group = tank?.group ?? foot!.group(id);
      group.visible = false;
      if (tank) scene.add(group);
      return { group, tank };
    }
    const models = new Map(ids.map(id => [id, addModel(id)]));
    const localModel = models.get(playerId)!;
    const visibleRivals: THREE.Vector3[] = [];
    // Warm bounce off the road keeps the hull readable in deep street shadows.
    const bounce = new THREE.PointLight(0xffefd5, 27, 10);
    if (city) scene.add(bounce);
    const cockpit = new THREE.Group();
    if (localModel.tank) {
      const visor = localModel.tank.gunPitch.clone();
      visor.position.set(0.47, -0.43, -0.3);
      visor.scale.setScalar(0.87);
      visor.traverse(piece => { piece.castShadow = false; });
      cockpit.add(visor);
      camera.add(cockpit);
    }

    // Retained pools avoid allocations and GPU churn during cannon exchanges.
    const sphere = new THREE.SphereGeometry(1, 10, 7);
    const projectileMaterials = {
      local: new THREE.MeshBasicMaterial({ color: 0xffe3a1 }),
      opponent: new THREE.MeshBasicMaterial({ color: 0xff9459 }),
      mortar: new THREE.MeshBasicMaterial({ color: 0xffcb69 }),
      bazooka: new THREE.MeshBasicMaterial({ color: 0xff9332 }),
      smoke: new THREE.MeshBasicMaterial({ color: 0xb9c9c6 }),
      flash: new THREE.MeshBasicMaterial({ color: 0xffffff }),
    };
    const shellPool: THREE.Mesh[] = [];
    const shells = new Map<number, THREE.Mesh>();
    const smokePool: THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>[] = [];
    const smokeClouds = new Map<number, THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>>();
    const effects = Array.from({ length: 36 }, () => {
      const material = new THREE.MeshBasicMaterial({ color: 0xffb65d, transparent: true,
        opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
      const mesh = new THREE.Mesh(sphere, material);
      mesh.visible = false;
      scene.add(mesh);
      return { mesh, age: 0, life: 0, radius: 0 };
    });
    let effectIndex = 0;
    const effectAt = (x: number, y: number, z: number, radius: number, life: number, color: number) => {
      if (effects3D) return;
      const effect = effects[effectIndex++ % effects.length];
      effect.mesh.position.set(x, Math.max(0.2, y), z);
      effect.mesh.material.color.setHex(color);
      effect.mesh.visible = true;
      effect.age = 0;
      effect.life = life;
      effect.radius = radius;
    };
    const aimMarker = new THREE.Mesh(new THREE.RingGeometry(0.38, 0.48, 28),
      new THREE.MeshBasicMaterial({ color: 0x9affea, transparent: true, opacity: 0.85,
        side: THREE.DoubleSide, depthWrite: false }));
    aimMarker.rotation.x = -Math.PI / 2;
    scene.add(aimMarker);

    const inputKeys = new Set<string>();
    const activeKeys = infantry ? footKeys : gameKeys;
    let ads = false;
    let crouch = false;
    let jump = false;
    let aimButton = false;
    let stickX = 0;
    let stickZ = 0;
    let sprint = false;
    const pointer = new THREE.Vector2();
    const raycaster = new THREE.Raycaster();
    const aimPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const aimPoint = new THREE.Vector3();
    const cameraTarget = new THREE.Vector3();
    const cameraPosition = new THREE.Vector3();
    const fixedPointer = new THREE.Vector2(0, CHASE_RETICLE_Y);
    const correction = new THREE.Vector3();
    const previousPosition = new THREE.Vector3();
    const initial = callbacks.current.snapshot.players.find((entry) => entry.id === playerId);
    let predicted: OnlinePlayer | undefined = initial ? { ...initial } : undefined;
    let yaw = initial?.yaw ?? 0;
    let pitch = initial?.pitch ?? 0;
    let weapon: OnlineWeapon = initial?.weapon ?? (infantry ? 'rifle' : 'cannon');
    let mode: CameraMode = DEFAULT_CAMERA;
    const viewRay = new THREE.Ray();
    const impact = new THREE.Vector3();
    const wallBounds = new THREE.Box3();
    const wallDistance = (max: number) => {
      for (const wall of delhiWalls(callbacks.current.snapshot.buildings, hideouts)) {
        wallBounds.min.set(wall.minX - 0.28, 0, wall.minZ - 0.28);
        wallBounds.max.set(wall.maxX + 0.28, wall.height, wall.maxZ + 0.28);
        if (viewRay.intersectBox(wallBounds, impact)) max = Math.min(max, impact.distanceTo(viewRay.origin));
      }
      if (hideouts) {
        const roof = hideoutRoofHit(viewRay.origin, viewRay.at(max, impact), callbacks.current.snapshot.buildings, 0.12);
        if (roof) max *= roof.t;
      }
      return max;
    };
    let engaged = false;
    let fallbackLook = false;
    let fire = false;
    let smoke = false;
    let flash = false;
    let aimDistance: number | undefined;
    let ignoreUnlock = false;
    let snapCamera = true;
    let disposed = false;
    let lastSnapshot: OnlineSnapshot | null = null;
    let lastPhase = callbacks.current.snapshot.phase;
    let lastRound = callbacks.current.snapshot.round;
    let pending: Prediction[] = [];
    let recoil = 0;
    let damage = 0;
    let receivedAt = performance.now();
    let lastFrame = performance.now();
    let animationFrame = 0;
    let edgeTurn = 0;
    let tacticalPointer = false;
    let freePointer = false;
    const seenEvents = new Set<number>();
    const eventOrder: number[] = [];
    const flashOverlay = host.querySelector<HTMLElement>('[data-online-flash]');
    const smokeOverlay = host.querySelector<HTMLElement>('[data-online-smoke]');
    const damageOverlay = host.querySelector<HTMLElement>('[data-online-damage]');

    callbacks.current.onCameraChange?.(mode);
    callbacks.current.onWeaponChange?.(weapon);
    setCameraMode(mode);
    setCaptured(false);
    setFallback(false);
    const updateAimAppearance = () => {
      if (weapon === 'knife') ads = aimButton = false;
      const appearance = onlineAimAppearance(weapon);
      canvas.style.cursor = !engaged ? 'default' : mode === 'TACTICAL' || fallbackLook ? appearance.cursor : 'none';
      aimMarker.material.color.setHex(appearance.color);
      aimMarker.scale.setScalar(appearance.markerScale);
      setAimWeapon(weapon);
    };
    updateAimAppearance();
    const sendInput = (input: OnlineInput) => {
      sequence.current = Math.max(sequence.current + 1,
        (callbacks.current.snapshot.players.find((entry) => entry.id === playerId)?.ack ?? 0) + 1);
      input.seq = sequence.current;
      callbacks.current.onInput(input);
      return input;
    };
    const clearInput = () => {
      inputKeys.clear();
      ads = crouch = jump = aimButton = false;
      stickX = stickZ = 0;
      sprint = false;
      fire = false;
      smoke = false;
      flash = false;
      freePointer = false;
      edgeTurn = 0;
      pending = [];
      sendInput({ ...emptyOnlineInput(), yaw, pitch, weapon });
    };
    const release = () => {
      clearInput();
      alarm(0);
      drone?.silence();
      combatAudio?.drive(-1);
      engaged = false;
      fallbackLook = false;
      if (!disposed) {
        setCaptured(false);
        callbacks.current.onCapture(false);
        setFallback(false);
      }
      canvas.style.cursor = 'default';
      if (document.pointerLockElement === canvas) document.exitPointerLock();
    };
    const enableFreePointer = () => {
      if (disposed || !engaged || mode === 'TACTICAL' || document.pointerLockElement === canvas) return;
      fallbackLook = true;
      updateAimAppearance();
      setFallback(true);
    };
    const requestCapture = () => {
      if (callbacks.current.snapshot.phase !== 'playing' || document.hidden) return;
      combatAudio?.unlock();
      foot?.unlock();
      canvas.focus({ preventScroll: true });
      // Solo stops emitting while paused. Give either transport a fresh
      // heartbeat window when the player resumes after looking at the map.
      receivedAt = performance.now();
      engaged = true;
      if (touch) setHasPlayed(true);
      setCaptured(true);
      callbacks.current.onCapture(true);
      updateAimAppearance();
      if (touch || mode === 'TACTICAL') {
        return;
      }
      try {
        const request = canvas.requestPointerLock();
        request?.catch(enableFreePointer);
      } catch {
        enableFreePointer();
      }
    };
    captureRef.current = requestCapture;
    controls.current = { capture: requestCapture, release };
    const eye = new THREE.Vector3();
    let shoulder = false;
    const setFootCamera = () => {
      if (!foot || !predicted) return;
      eye.copy(localModel.group.position);
      eye.y += eyeHeight(predicted);
      camera.rotation.set(pitch, yaw, 0, 'YXZ');
      camera.zoom = foot.zoom;
      camera.fov = INFANTRY_FOV;
      shoulder = mode === 'CHASE' && !ads;
      if (shoulder) {
        viewRay.origin.copy(eye);
        // Leave room for the trailing boot at full stride when aiming level.
        viewRay.direction.set(0.68, 0.42, 3.68).applyQuaternion(camera.quaternion);
        const distance = viewRay.direction.length();
        viewRay.direction.normalize();
        const ground = viewRay.direction.y < 0 ? (eye.y - 0.2) / -viewRay.direction.y : 4;
        const behind = Math.min(ground, wallDistance(distance + 0.21) - 0.21);
        shoulder = behind > 1.25;
        if (shoulder) viewRay.at(behind, camera.position);
      }
      if (!shoulder) camera.position.copy(eye);
    };
    const setChaseCamera = (p: THREE.Vector3) => {
      const look = weapon === 'mortar' ? 0 : pitch;
      const {boom, tilt} = chaseAngles(look);
      viewRay.origin.set(p.x, p.y + CHASE_PIVOT, p.z);
      viewRay.direction.set(Math.sin(yaw)*Math.cos(boom), Math.sin(boom), Math.cos(yaw)*Math.cos(boom));
      const behind = Math.max(0.1, wallDistance(CHASE_DISTANCE + 0.3) - 0.3);
      const close = behind < 3.45;
      if (close) camera.position.set(p.x, p.y + 1.12, p.z);
      else viewRay.at(behind, camera.position);
      camera.rotation.set(close ? look : tilt, yaw, 0, 'YXZ');
      camera.fov = CHASE_FOV;
      return close;
    };

    // Resolve on both input edges and rendered frames. Keep look angles
    // independent of the shot's offset so movement never feeds back into aim.
    const resolveAim = (onClick = false) => {
      const self = localModel.group.position;
      const free = freePointer && document.pointerLockElement !== canvas;
      aimDistance = undefined;
      if (foot) {
        if (onClick) {
          setFootCamera();
          camera.updateProjectionMatrix();
          camera.updateMatrixWorld();
        }
        foot.pointer(free ? pointer.x : 0, free ? pointer.y : 0);
        if (!shoulder && !free) return { yaw, pitch };
        raycaster.setFromCamera(free ? pointer : fixedPointer, camera);
        const { players, buildings } = callbacks.current.snapshot;
        return shoulderAim(raycaster.ray, eye, buildings, players, playerId, hideouts, callbacks.current.snapshot.drones);
      }
      if (mode === 'TACTICAL') {
        if (tacticalPointer && !snapCamera) {
          raycaster.setFromCamera(pointer, camera);
          aimPlane.constant = -self.y;
          if (raycaster.ray.intersectPlane(aimPlane, aimPoint)) {
            const dx = aimPoint.x - self.x;
            const dz = aimPoint.z - self.z;
            if (Math.hypot(dx, dz) > 0.01) yaw = Math.atan2(-dx, -dz);
            aimDistance = clamp(Math.hypot(dx, dz), 3, ONLINE_MORTAR_RANGE);
          }
        }
        return {yaw, pitch: weapon === 'mortar' ? Math.PI / 4 : 0};
      }
      if (onClick && mode === 'CHASE' && !free) {
        setChaseCamera(self);
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld();
      }
      if (free) {
        raycaster.setFromCamera(pointer, camera);
        const {x, y, z} = raycaster.ray.direction;
        if (weapon === 'mortar') {
          return { yaw: Math.atan2(-x, -z), pitch: (pointer.y + 1) * Math.PI / 4 };
        }
        if (mode === 'COCKPIT') return { yaw: Math.atan2(-x, -z), pitch: Math.atan2(y, Math.hypot(x, z)) };
      } else {
        if (mode === 'COCKPIT' || weapon === 'mortar') return {yaw, pitch};
        raycaster.setFromCamera(fixedPointer, camera);
      }
      return chasePointer(raycaster.ray, self, callbacks.current.snapshot.buildings, visibleRivals, callbacks.current.snapshot.drones);
    };
    const makeInput = (resolve = true): OnlineInput => {
      const active = engaged && callbacks.current.snapshot.phase === 'playing' && !document.hidden;
      let moveX = active ? stickX + Number(inputKeys.has('KeyD')) - Number(inputKeys.has('KeyA')) : 0;
      let moveZ = active ? stickZ + Number(inputKeys.has('KeyS')) - Number(inputKeys.has('KeyW')) : 0;
      const magnitude = Math.hypot(moveX, moveZ);
      if (magnitude > 1) { moveX /= magnitude; moveZ /= magnitude; }
      if (mode !== 'TACTICAL') {
        const x = moveX * Math.cos(yaw) + moveZ * Math.sin(yaw);
        moveZ = -moveX * Math.sin(yaw) + moveZ * Math.cos(yaw);
        moveX = x;
      }
      const aim = resolve ? resolveAim(true) : { yaw, pitch };
      return { seq: 0, moveX, moveZ, ...aim, weapon,
        ...(infantry && { ads: active && ads, jump: active && jump, crouch: active &&
          (crouch || inputKeys.has('KeyX') || inputKeys.has('ControlLeft') || inputKeys.has('ControlRight')) }),
        sprint: !!city && active && (sprint || inputKeys.has('ShiftLeft') || inputKeys.has('ShiftRight')),
        fire: active && fire, smoke: active && smoke, flash: active && flash,
        ...(resolve && aimDistance !== undefined ? { aimDistance } : {}) };
    };
    const switchCamera = () => {
      if (!touch) fire = false;
      const previousMode = mode;
      mode = mode === 'COCKPIT' ? (city ? 'CHASE' : 'TACTICAL') : 'COCKPIT';
      snapCamera = true;
      setCameraMode(mode);
      callbacks.current.onCameraChange?.(mode);
      pointer.set(0, 0);
      freePointer = false;
      tacticalPointer = false;
      aimDistance = undefined;
      edgeTurn = 0;
      if (mode === 'TACTICAL' || previousMode === 'TACTICAL') {
        fallbackLook = false;
        setFallback(false);
      }
      if (mode === 'TACTICAL') {
        pitch = 0;
        updateAimAppearance();
        if (document.pointerLockElement === canvas) {
          ignoreUnlock = true;
          document.exitPointerLock();
        }
      } else {
        if (previousMode === 'TACTICAL') pitch = weapon === 'mortar' ? Math.PI / 4 : 0;
        if (!touch && document.pointerLockElement !== canvas && !fallbackLook) requestCapture();
      }
    };
    const aimDownSights = (active: boolean) => {
      if (ads === active || weapon === 'knife') return;
      // Outside pointer lock, move the optic onto the point under the cursor.
      // From there, sights and shot direction both follow the centered lens.
      if (active && freePointer) {
        ({ yaw, pitch } = resolveAim(true));
        freePointer = false;
        edgeTurn = 0;
      }
      ads = active;
      sendInput(makeInput());
    };
    const keyDown = (event: KeyboardEvent) => {
      if (!engaged) return;
      if (event.metaKey || (!infantry && event.ctrlKey) || event.altKey) { clearInput(); return; }
      if (event.target instanceof HTMLElement && event.target !== canvas
        && event.target.matches('input, textarea, select, button, [contenteditable="true"]')) return;
      if (!activeKeys.has(event.code)) {
        if (shouldSuppressCombatKey(event.code)) event.preventDefault();
        return;
      }
      event.preventDefault();
      inputKeys.add(event.code);
      if (event.repeat) return;
      if (infantry && event.code === 'KeyE') aimDownSights(true);
      const action = (infantry ? footActions : actions)[event.code];
      if (action) perform(action);
    };
    const perform = (action: TouchAction) => {
      if (!engaged || callbacks.current.snapshot.phase !== 'playing') return;
      if (action === 'pause') { release(); return; }
      if (action === 'camera') switchCamera();
      if (action === 'weapon' || isInfantryWeapon(action)) {
        if (infantry) {
          const kit = callbacks.current.snapshot.players.find(p => p.id === playerId)?.infantry;
          if (!kit || !isInfantryWeapon(weapon)) return;
          const next = action === 'weapon' ? cycleWeapon(kit, weapon) : action;
          if (next !== usableWeapon(kit, next)) return;
          weapon = next;
        } else {
          weapon = weapon === 'cannon' ? 'mortar' : 'cannon';
          if (mode !== 'TACTICAL') pitch = weapon === 'mortar' && !fallbackLook ? Math.PI / 4 : 0;
        }
        updateAimAppearance();
        callbacks.current.onWeaponChange?.(weapon);
      }
      if (action === 'ads') aimDownSights(!ads);
      if (action === 'crouch') crouch = !crouch;
      // Only the movement frame enters the prediction/replay queue. Latch
      // jumps there for one frame so local and server vertical velocity agree.
      if (action === 'jump') jump = true;
      if (action === 'carry' || action === 'suppress') sendInput({ ...makeInput(), [action]: true });
      if (action === 'reload' && weapon !== 'knife') sendInput({ ...makeInput(), reload: true });
      if (action === 'center') {
        pointer.set(0, 0);
        edgeTurn = 0;
        freePointer = tacticalPointer = false;
        if (mode !== 'TACTICAL') pitch = weapon === 'mortar' ? Math.PI / 4 : 0;
      }
      if (action === 'smoke') smoke = true;
      if (action === 'flash') flash = true;
      if (smoke || flash) {
        sendInput(makeInput());
        smoke = false;
        flash = false;
      }
    };
    const keyUp = (event: KeyboardEvent) => {
      inputKeys.delete(event.code);
      if (infantry && engaged && event.code === 'KeyE') aimDownSights(aimButton);
      if (event.code === 'KeyC') smoke = false;
      if (event.code === 'KeyF') flash = false;
      if (engaged && activeKeys.has(event.code) && !event.metaKey && !event.altKey) event.preventDefault();
    };
    const pointAt = (event: Pick<MouseEvent, 'clientX' | 'clientY'>) => {
      pointer.set(clamp((event.clientX - bounds.left) * 2 / bounds.width - 1, -1, 1),
        clamp(1 - (event.clientY - bounds.top) * 2 / bounds.height, -1, 1));
      tacticalPointer = mode === 'TACTICAL';
      freePointer = !tacticalPointer;
      edgeTurn = freePointer ? edgePan(pointer.x) : 0;
    };
    if (touch) touchInput.current = {
      drive(x, z, fast) {
        if (!engaged) return;
        stickX = x;
        stickZ = z;
        sprint = fast;
        if (!x && !z) sendInput(makeInput());
      },
      look(dx, dy, clientX, clientY, firing) {
        if (!engaged) return;
        if (mode === 'TACTICAL') {
          if (firing) {
            pointer.x = clamp(pointer.x + dx * 2 / bounds.width, -1, 1);
            pointer.y = clamp(pointer.y - dy * 2 / bounds.height, -1, 1);
            tacticalPointer = true;
          } else pointAt({ clientX, clientY });
          return;
        }
        // A phone thumb has much less travel than a mouse. Scale in CSS pixels,
        // independently of device pixel ratio, screen orientation and frame rate.
        const gain = clamp(1400 / Math.min(bounds.width, bounds.height), 2, 4);
        ({ yaw, pitch } = foot ? infantryLook(yaw, pitch, dx, dy * 0.68, settings.sensitivity * gain, foot.zoom)
          : mouseLook(yaw, pitch, dx, dy * 0.68,
          settings.sensitivity * gain, mode === 'CHASE', weapon === 'mortar'));
      },
      fire(held) {
        if (!engaged) return;
        fire = held;
        sendInput(makeInput());
      },
      action: perform,
    };
    const mouseMove = (event: MouseEvent) => {
      if (touch || !engaged || callbacks.current.snapshot.phase !== 'playing') return;
      if (mode === 'TACTICAL' || document.pointerLockElement !== canvas) {
        pointAt(event);
        if (!foot || !ads) return;
        freePointer = false;
      }
      ({ yaw, pitch } = foot ? infantryLook(yaw, pitch, event.movementX, event.movementY, settings.sensitivity, foot.zoom)
        : mouseLook(yaw, pitch, event.movementX, event.movementY,
        settings.sensitivity, mode === 'CHASE', weapon === 'mortar'));
    };
    const mouseLeave = () => { edgeTurn = 0; };
    const mouseDown = (event: MouseEvent) => {
      if (!touch && infantry && engaged && event.button === 2) {
        event.preventDefault();
        canvas.focus({ preventScroll: true });
        if (document.pointerLockElement !== canvas && !ads) pointAt(event);
        aimButton = true;
        aimDownSights(true);
        return;
      }
      if (touch || event.button !== 0) return;
      if (!engaged) { requestCapture(); return; }
      if (callbacks.current.snapshot.phase === 'playing') {
        if (mode === 'TACTICAL' || (document.pointerLockElement !== canvas && !(infantry && ads))) pointAt(event);
        canvas.focus({ preventScroll: true });
        fire = true;
        combatAudio?.unlock();
        sendInput(makeInput());
      }
    };
    const mouseUp = (event: MouseEvent) => {
      if (!touch && event.button === 0) fire = false;
      if (!touch && infantry && event.button === 2 && engaged) {
        aimButton = false;
        aimDownSights(inputKeys.has('KeyE'));
      }
    };
    const combatContextMenu = (event: MouseEvent) => {
      if (!infantry || touch || !engaged || !(event.target instanceof Node) || !host.contains(event.target)) return;
      event.preventDefault();
      event.stopPropagation();
    };
    const lockChange = () => {
      if (document.pointerLockElement === canvas) {
        if (!engaged || mode === 'TACTICAL') { document.exitPointerLock(); return; }
        edgeTurn = 0;
        freePointer = false;
        fallbackLook = false;
        setFallback(false);
        setCaptured(true);
        updateAimAppearance();
      } else if (ignoreUnlock) ignoreUnlock = false;
      else if (mode !== 'TACTICAL' && !(infantry && fallbackLook)) release();
    };
    const lockError = enableFreePointer;
    const visibility = () => { if (document.hidden) release(); };
    const removeBrowserGuards = installCombatBrowserGuards(canvas,
      () => callbacks.current.snapshot.phase === 'playing');
    window.addEventListener('keydown', keyDown);
    window.addEventListener('keyup', keyUp);
    window.addEventListener('mousemove', mouseMove);
    window.addEventListener('mouseup', mouseUp);
    window.addEventListener('contextmenu', combatContextMenu, true);
    window.addEventListener('blur', release);
    window.addEventListener('pagehide', release);
    if (touch) window.addEventListener('orientationchange', release);
    document.addEventListener('visibilitychange', visibility);
    document.addEventListener('pointerlockchange', lockChange);
    document.addEventListener('pointerlockerror', lockError);
    canvas.addEventListener('mousedown', mouseDown);
    canvas.addEventListener('mouseleave', mouseLeave);

    const frame = (now: number) => {
      const snapshot = callbacks.current.snapshot;
      const briefing = callbacks.current.briefing;
      // No simulation work is driven by the renderer. Let the GPU rest behind
      // stationary panels, without throttling active players or their inputs.
      const idle = briefing ? briefing.paused || reduceMotion?.matches : snapshot.phase !== 'countdown' &&
        (snapshot.phase !== 'playing' || (callbacks.current.solo && !engaged));
      if (idle && snapshot.phase === lastPhase && now - lastFrame < 180 && lastSnapshot) {
        animationFrame = requestAnimationFrame(frame);
        return;
      }
      const dt = Math.min(0.05, Math.max(0.001, (now - lastFrame) / 1000));
      lastFrame = now;
      city?.update(dt, snapshot);
      traffic?.update(snapshot, idle ? 0 : dt);
      patrols?.(snapshot, idle ? 0 : dt);
      const self = snapshot.players.find((entry) => entry.id === playerId);
      if (engaged && fallbackLook) yaw -= edgeTurn * dt * settings.sensitivity / (foot?.zoom ?? 1);
      if (!callbacks.current.solo && engaged && snapshot.phase === 'playing' && now - receivedAt > 800 && snapshot === lastSnapshot) release();
      if (snapshot.phase !== lastPhase) {
        if (snapshot.phase !== 'playing') release();
        lastPhase = snapshot.phase;
      }
      if (snapshot !== lastSnapshot) {
        receivedAt = now;
        if (self) {
          sequence.current = Math.max(sequence.current, self.ack);
          pending = pending.filter((entry) => entry.input.seq > self.ack);
          const reset = snapshot.round !== lastRound || !predicted
            || Math.hypot(predicted.x - self.x, predicted.z - self.z) > 15;
          if (reset) {
            pending = [];
            yaw = self.yaw;
            pitch = self.pitch;
            weapon = self.weapon;
            updateAimAppearance();
            callbacks.current.onWeaponChange?.(weapon);
            correction.set(0, 0, 0);
          } else if (self.infantry && isInfantryWeapon(weapon)) {
            // Only reconcile depletion. A late snapshot must not undo a manual swap.
            const next = usableWeapon(self.infantry, weapon);
            if (next !== weapon) {
              if (weapon === 'bazooka') fire = false;
              weapon = next;
              updateAimAppearance();
              callbacks.current.onWeaponChange?.(weapon);
            }
          }
          if (predicted) previousPosition.set(predicted.x, predicted.y, predicted.z).add(correction);
          predicted = { ...self };
          if (snapshot.phase === 'playing') pending.forEach((entry) => {
            predicted = predictOnlineMovement(predicted!, entry.input, snapshot.buildings, arenaId, entry.dt, hideouts, snapshot.cars);
          });
          if (!reset && predicted && snapshot.phase === 'playing') {
            correction.copy(previousPosition).sub(new THREE.Vector3(predicted.x, predicted.y, predicted.z));
            if (correction.length() > 3) correction.set(0, 0, 0);
          }
        }
        lastRound = snapshot.round;
        world.syncBuildings(snapshot.buildings);
        snapshot.events.forEach((event) => {
          if (seenEvents.has(event.id)) return;
          seenEvents.add(event.id);
          effects3D?.event(event);
          eventOrder.push(event.id);
          if (eventOrder.length > 1024) seenEvents.delete(eventOrder.shift()!);
          const distance = predicted ? Math.hypot(event.x - predicted.x, event.y - predicted.y, event.z - predicted.z) : 0;
          const volume = soundVolumeForDistance(distance, infantry ? 185 : 100);
          if (foot && predicted) {
            foot.event(event, predicted, yaw, volume);
            if (event.kind === 'hurt' && event.player === playerId) damage = 0.66;
            return;
          }
          let sound: CombatSound | undefined;
          if (event.kind === 'shot') {
            sound = event.weapon === 'mortar' ? 'mortar-launch'
              : event.weapon === 'smoke' ? 'smoke-grenade'
                : event.weapon === 'flash' ? 'smoke-grenade'
                  : event.owner === playerId ? 'player-cannon' : 'enemy-cannon';
            if (event.owner === playerId) recoil = event.weapon === 'mortar' ? 0.17 : 0.08;
            effectAt(event.x, event.y, event.z, 0.7, 0.1, event.owner === playerId ? 0x9affeb : 0xffae64);
          } else if (event.kind === 'blast') {
            sound = 'explosion';
            effectAt(event.x, event.y, event.z, 5.5, 0.65, 0xffa04b);
          } else if (event.kind === 'impact' || event.kind === 'breach') {
            sound = 'concrete-impact';
            effectAt(event.x, event.y, event.z, event.kind === 'breach' ? 1.2 : 0.6, 0.25, 0xffd691);
          } else if (event.kind === 'hurt') {
            sound = 'tank-hit';
            effectAt(event.x, event.y + 0.6, event.z, 1.8, 0.3, 0xff7b40);
            if (event.player === playerId) damage = 0.75;
          } else if (event.kind === 'flash') {
            sound = 'flashbang';
            effectAt(event.x, event.y, event.z, 6, 0.25, 0xffffff);
          } else if (event.kind === 'smoke') sound = 'smoke-grenade';
          if (sound && volume > 0.015) combatAudio?.play(sound, volume);
        });
        lastSnapshot = snapshot;
      }
      const frameInput = predicted && engaged && snapshot.phase === 'playing' ? makeInput(false) : null;
      if (frameInput && predicted) {
        if (city) combatAudio?.drive(frameInput.moveX || frameInput.moveZ ? (frameInput.sprint ? 1 : 0.68) : 0);
        predicted = predictOnlineMovement(predicted, frameInput, snapshot.buildings, arenaId, dt, hideouts, snapshot.cars);
      }
      correction.multiplyScalar(Math.exp(-14 * dt));
      if (predicted && correction.lengthSq() > 0.00001) {
        const visualPosition = { x: predicted.x + correction.x, z: predicted.z + correction.z };
        const destroyed = new Set(snapshot.buildings.filter((building) => building.destroyed).map((building) => building.id));
        const liveRamps = arenaRamps.filter((ramp) => !destroyed.has(ramp.coverIndex));
        const visualObstacles = city ? delhiWalls(snapshot.buildings, hideouts) : arena.cover.flatMap(([x, z, width, , depth], index) => (
          destroyed.has(index) || rampClearsBuilding(visualPosition, predicted!.y + correction.y, index, liveRamps)
            ? [] : [{ minX: x - width / 2, maxX: x + width / 2, minZ: z - depth / 2, maxZ: z + depth / 2 }]
        ));
        // Reconciliation may smooth around a corner, never through its wall.
        if (!positionOnPlayableSurface(visualPosition, arena.surfaces)
          || tankPositionBlocked(visualPosition, visualObstacles, infantry ? INFANTRY.radius : undefined)) correction.set(0, 0, 0);
      }
      visibleRivals.length = 0;
      models.forEach(model => { model.group.visible = false; });
      const smoothing = 1 - Math.exp(-(infantry ? 36 : 15) * dt);
      if (engaged && snapshot.phase === 'playing') alarm(snapshot.alarm ?? 0);
      foot?.sync(snapshot);
      snapshot.players.forEach((player) => {
        if (!models.has(player.id)) models.set(player.id, addModel(player.id));
        const { group, tank } = models.get(player.id)!;
        const local = player.id === playerId;
        if (!local && foot && hideouts && player.lives <= 0) {
          foot.fallen(player, dt);
          return;
        }
        const model = local && predicted ? predicted : player;
        const target = new THREE.Vector3(model.x, model.y, model.z);
        if (local) target.add(correction);
        if (local || group.position.distanceTo(target) > 15 || snapshot.phase !== 'playing') group.position.copy(target);
        else group.position.lerp(target, smoothing);
        const bodyYaw = foot ? local ? yaw : model.yaw : model.bodyYaw;
        group.rotation.y += angleDelta(group.rotation.y, bodyYaw) * (local ? 1 : smoothing);
        const wreck = !!tank && !local && !!snapshot.operation && player.lives === 0;
        group.visible = wreck || (player.lives > 0 && (!local || mode !== 'COCKPIT'));
        if (!tank) {
          if (!local && group.visible && player.blind > 0) {
            effects3D?.dazzle(group.position, player.blind, !!player.infantry?.crouch);
          }
          foot?.pose(model, dt, local ? weapon : model.weapon, local ? pitch : model.pitch,
            local ? ads : !!model.infantry?.ads);
          return;
        }
        if (!local) {
          tank.turret.rotation.y = angleDelta(tank.group.rotation.y, player.yaw);
          tank.gunPitch.rotation.x = wreck ? -0.24 : player.pitch;
        }
        if (!local && !wreck && tank.group.visible) visibleRivals.push(tank.group.position);
        tank.glow.emissiveIntensity = wreck ? 0 : player.invulnerable > 0 ? 1.5 + Math.sin(now * 0.015) * 1 : 1.7;
        tank.bodyMaterial.color.setScalar(wreck ? 0.085 : player.lives <= 2 ? 0.87 : 1.15);
        tank.update(0, dt);
      });
      const selfTank = localModel.group;
      if (predicted) {
        const x = selfTank.position.x;
        const y = selfTank.position.y;
        const z = selfTank.position.z;
        bounce.position.set(x + 3.5, y + 4.6, z + 2.5);
        if (foot) {
          setFootCamera();
          selfTank.visible = shoulder && predicted.lives > 0;
          aimMarker.visible = false;
        } else if (mode === 'CHASE') {
          if (setChaseCamera(selfTank.position)) selfTank.visible = false;
          cockpit.visible = false;
          aimMarker.visible = false;
        } else if (mode === 'COCKPIT') {
          // No view bob, yaw smoothing or recoil rotation: look is immediate and stable.
          camera.position.set(x, y + 1.12, z);
          camera.rotation.set(pitch, yaw, 0, 'YXZ');
          camera.fov = CLASSIC_FOV;
          cockpit.visible = true;
          cockpit.position.z = recoil;
          aimMarker.visible = false;
        } else {
          const look = tacticalLookAhead(pointer.x, pointer.y, 9.2);
          cameraPosition.set(x + look.x, y + (city ? 76 : 44), z + (city ? 8 : 28) + look.z);
          if (snapCamera || camera.position.distanceTo(cameraPosition) > 80) camera.position.copy(cameraPosition);
          else camera.position.lerp(cameraPosition, 1 - Math.exp(-9 * dt));
          cameraTarget.set(x + look.x, y, z + look.z);
          camera.lookAt(cameraTarget);
          camera.fov = 58;
          cockpit.visible = false;
          aimMarker.visible = engaged && tacticalPointer;
        }
        snapCamera = false;
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld();
        const aim = resolveAim();
        if (localModel.tank) {
          localModel.tank.turret.rotation.y = angleDelta(selfTank.rotation.y, aim.yaw);
          localModel.tank.gunPitch.rotation.x = aim.pitch;
        }
        if (mode === 'COCKPIT' && fallbackLook) {
          cockpit.rotation.set(aim.pitch - pitch, angleDelta(yaw, aim.yaw), 0, 'YXZ');
        } else cockpit.rotation.set(0, 0, 0);
        if (aimMarker.visible) {
          if (weapon === 'mortar' && aimDistance !== undefined) {
            aimMarker.position.set(x - Math.sin(aim.yaw) * aimDistance, y + 0.05, z - Math.cos(aim.yaw) * aimDistance);
          } else aimMarker.position.set(aimPoint.x, y + 0.05, aimPoint.z);
        }
        if (frameInput) {
          const input = sendInput({ ...frameInput, ...aim, aimDistance });
          pending.push({ input, dt });
          if (pending.length > 180) pending.shift();
          jump = false;
          smoke = false;
          flash = false;
        }
      }
      recoil = Math.max(0, recoil - dt * 0.7);
      damage = Math.max(0, damage - dt * 1.5);
      if (damageOverlay) damageOverlay.style.opacity = String(damage);
      if (flashOverlay) flashOverlay.style.opacity = String(self ? clamp(self.blind * 0.8, 0, 0.97) : 0);
      if (smokeOverlay) smokeOverlay.style.opacity = String(self ? clamp(self.smoked / 0.2, 0, 1) * 0.88 : 0);

      const projectileIds = new Set(snapshot.projectiles.map((projectile) => projectile.id));
      shells.forEach((mesh, id) => {
        if (!projectileIds.has(id)) {
          mesh.visible = false;
          shells.delete(id);
          shellPool.push(mesh);
        }
      });
      const extrapolate = snapshot.phase === 'playing' ? Math.min(0.08, (now - receivedAt) / 1000) : 0;
      snapshot.projectiles.forEach((projectile) => {
        let mesh = shells.get(projectile.id);
        if (!mesh) {
          mesh = shellPool.pop() ?? new THREE.Mesh(sphere, projectileMaterials.local);
          if (!mesh.parent) scene.add(mesh);
          mesh.visible = true;
          shells.set(projectile.id, mesh);
        }
        mesh.material = projectile.kind === 'cannon'
          ? projectileMaterials[projectile.owner === playerId ? 'local' : 'opponent']
          : projectileMaterials[projectile.kind];
        mesh.scale.setScalar(projectile.kind === 'cannon' ? 0.16 : 0.25);
        mesh.position.set(projectile.x + projectile.vx * extrapolate,
          projectile.y + projectile.vy * extrapolate, projectile.z + projectile.vz * extrapolate);
      });
      const cut = briefing && reel ? reel(briefing, camera.aspect, idle ? 0 : dt, snapshot) : null;
      drone?.update(cut ? cut.preview ?? { ...snapshot, drones: [] } : snapshot, idle ? 0 : dt, yaw, !!cut);
      effects3D?.update(dt, selfTank.position, snapshot.smokes);
      const smokeIds = new Set(snapshot.smokes.map((cloud) => cloud.id));
      smokeClouds.forEach((mesh, id) => {
        if (!smokeIds.has(id)) {
          mesh.visible = false;
          smokeClouds.delete(id);
          smokePool.push(mesh);
        }
      });
      if (!effects3D) snapshot.smokes.forEach((cloud) => {
        let mesh = smokeClouds.get(cloud.id);
        if (!mesh) {
          mesh = smokePool.pop() ?? new THREE.Mesh(sphere,
            new THREE.MeshStandardMaterial({ color: 0x8b9c9a, transparent: true, opacity: 0.75,
              roughness: 1, depthWrite: false }));
          if (!mesh.parent) scene.add(mesh);
          mesh.visible = true;
          smokeClouds.set(cloud.id, mesh);
        }
        mesh.position.set(cloud.x, cloud.y + cloud.radius * 0.35, cloud.z);
        mesh.scale.set(cloud.radius, cloud.radius * 0.65, cloud.radius);
        mesh.material.opacity = Math.min(0.82, cloud.life * 0.5);
      });
      effects.forEach((effect) => {
        if (!effect.mesh.visible) return;
        effect.age += dt;
        const progress = Math.min(1, effect.age / effect.life);
        effect.mesh.scale.setScalar(effect.radius * (0.15 + progress * 0.85));
        effect.mesh.material.opacity = (1 - progress) * 0.75;
        effect.mesh.visible = progress < 1;
      });
      if (cut) cockpit.visible = false;
      renderer.render(scene, cut?.camera ?? camera);
      if (!cut && foot && !shoulder && predicted && predicted.lives > 0) foot.render(renderer, camera.aspect);
      animationFrame = requestAnimationFrame(frame);
    };
    animationFrame = requestAnimationFrame(frame);
    return () => {
      disposed = true;
      release();
      captureRef.current = () => undefined;
      touchInput.current = null;
      cancelAnimationFrame(animationFrame);
      observer.disconnect();
      window.removeEventListener('keydown', keyDown);
      window.removeEventListener('keyup', keyUp);
      window.removeEventListener('mousemove', mouseMove);
      window.removeEventListener('mouseup', mouseUp);
      window.removeEventListener('contextmenu', combatContextMenu, true);
      window.removeEventListener('blur', release);
      window.removeEventListener('pagehide', release);
      if (touch) window.removeEventListener('orientationchange', release);
      document.removeEventListener('visibilitychange', visibility);
      document.removeEventListener('pointerlockchange', lockChange);
      document.removeEventListener('pointerlockerror', lockError);
      canvas.removeEventListener('mousedown', mouseDown);
      canvas.removeEventListener('mouseleave', mouseLeave);
      removeBrowserGuards();
      combatAudio?.close();
      foot?.dispose();
      controls.current = null;
      effects3D?.dispose();
      city?.dispose();
      disposeOnlineScene(scene);
      // A material may be unused at cleanup if its projectile kind never appeared.
      Object.values(projectileMaterials).forEach((material) => material.dispose());
      renderer.dispose();
      canvas.remove();
    };
  }, [arenaId, playerId, touch, infantry, hideouts]);

  const playing = !props.briefing && props.snapshot.phase === 'playing';
  const self = props.snapshot.players.find((player) => player.id === playerId);
  const carryAction = playing && captured && self && infantry && props.snapshot.operation
    ? props.snapshot.carrying ? 'Drop body' : reachableBody(props.snapshot, self) ? 'Carry body' : null
    : null;
  const smokeSeconds = self?.smoked ? Math.max(self.smoked, ...props.snapshot.smokes
    .filter((cloud) => Math.hypot(self.x - cloud.x, self.z - cloud.z) <= cloud.radius)
    .map((cloud) => cloud.life)) : 0;
  return (
    <div ref={hostRef} inert={!!props.briefing} className="online-canvas" style={{ position: 'absolute', inset: 0, overflow: 'hidden' }}>
      <div data-online-smoke aria-hidden="true" style={{ position: 'absolute', inset: 0, pointerEvents: 'none',
        background: 'radial-gradient(ellipse, #8d9c9c 5%, #354e52 100%)', opacity: 0, zIndex: 2 }} />
      <div data-online-damage aria-hidden="true" style={{ position: 'absolute', inset: 0, pointerEvents: 'none',
        boxShadow: 'inset 0 0 150px 65px #ee522ccc', opacity: 0, zIndex: 3 }} />
      <div data-online-flash aria-hidden="true" style={{ position: 'absolute', inset: 0, pointerEvents: 'none',
        background: '#f4fffc', opacity: 0, zIndex: 4 }} />
      {playing && self && (self.blind > 0 || smokeSeconds > 0) && (
        <div className="online-effect-status" role="status" aria-live="off" style={{ position: 'absolute',
          left: '50%', bottom: 148, transform: 'translateX(-50%)', display: 'flex', gap: 10,
          justifyContent: 'center', flexWrap: 'wrap', maxWidth: '90%', pointerEvents: 'none', zIndex: 8 }}>
          {self.blind > 0 && <div style={{ background: '#142c36f5', border: '1px solid #d6fff4',
            borderRadius: 7, padding: '10px 16px', color: '#f4fffc', textAlign: 'center', boxShadow: '0 4px 20px #0005' }}>
            <b style={{ fontSize: 12, letterSpacing: '0.12em', whiteSpace: 'nowrap' }}>FLASH RECOVERY · {self.blind.toFixed(1)}s</b>
            <small style={{ display: 'block', marginTop: 5, fontSize: 10, color: '#b9d6d7' }}>{props.snapshot.operation && props.snapshot.squad
              ? 'Keep moving. Blind fire is less accurate.' : 'Keep moving. Weapons recover with vision.'}</small>
          </div>}
          {smokeSeconds > 0 && <div style={{ background: '#142c36f5', border: '1px solid #87baae',
            borderRadius: 7, padding: '10px 16px', color: '#dcf8ef', textAlign: 'center', boxShadow: '0 4px 20px #0005' }}>
            <b style={{ fontSize: 12, letterSpacing: '0.12em', whiteSpace: 'nowrap' }}>SMOKE COVER · {smokeSeconds.toFixed(1)}s</b>
            <small style={{ display: 'block', marginTop: 5, fontSize: 10, color: '#b9d6d7' }}>Move outside the cloud to clear your view.</small>
          </div>}
        </div>
      )}
      {playing && patrolsCleared > 0 && <span className="patrol-count">PATROLS CLEARED · {patrolsCleared}</span>}
      {infantry && <div aria-hidden="true" className="infantry-aim" data-online-aim-weapon={aimWeapon}
        hidden={!playing || !captured}>
        <span className="infantry-brackets" /><b /><span className="infantry-hit" /><span className="infantry-bearing" />
      </div>}
      {infantry && <div className="infantry-confirm" hidden={!playing || !captured} />}
      {playing && captured && props.snapshot.squad && <SurveillanceHud snapshot={props.snapshot}/>}
      {carryAction && (touch
        ? <button className="carry-prompt" data-game-ui onClick={() => touchInput.current?.action('carry')}>{carryAction}</button>
        : <div className="carry-prompt">G · {carryAction}</div>)}
      {!infantry && playing && captured && !fallback && cameraMode !== 'TACTICAL' && (
        <div aria-hidden="true" data-online-aim-weapon={aimWeapon}
          className={`online-reticle${aimWeapon === 'mortar' ? ' online-mortar-reticle' : ''}`}>
          <i /><span className="online-aim-horizontal" /><span className="online-aim-vertical" /><b />
          {aimWeapon === 'mortar' && <small>MORTAR · {self?.mortarAmmo
            ? `${self.mortarAmmo} SHELLS` : `RELOAD ${self?.mortarReload.toFixed(1) ?? '0.0'}S`}</small>}
        </div>
      )}
      {touch && playing && captured && self && (
        <TouchControls input={touchInput} player={self} weapon={aimWeapon} camera={cameraMode}
          city={arenaId === 'delhi'} solo={props.solo} />
      )}
      {touch && playing && !captured && !failure && (
        <div className="touch-start">
          <p>{hasPlayed ? props.solo ? 'Game paused' : 'Duel still live'
            : infantry ? 'Left stick to move · Swipe to aim' : 'Left stick to drive · Swipe to aim'}</p>
          <button type="button" className="take-control" onClick={() => captureRef.current()}>
            {hasPlayed ? 'Resume' : 'Tap to play'}
          </button>
          {!hasPlayed && <span>Hold Fire and drag to aim while shooting</span>}
        </div>
      )}
      {!touch && playing && !captured && !failure && (
        <button type="button" className="take-control" onClick={() => captureRef.current()}>Click to take control</button>
      )}
      {playing && captured && fallback && (
        <div className="edge-hint">Move mouse to screen edge to keep turning{infantry && aimWeapon !== 'knife' && ' · Hold E to aim'}</div>
      )}
      {failure && <div role="alert" style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center',
        color: '#ffe0c6', background: '#0a2029', padding: 30, textAlign: 'center', zIndex: 7 }}>{failure}</div>}
    </div>
  );
}
