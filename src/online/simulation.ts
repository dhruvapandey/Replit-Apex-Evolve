import { ARENA_CONFIGS, type ArenaId } from '../game/arenas';
import { DELHI_LIMIT, DELHI_WATER, delhiWalls } from '../game/delhi';
import { DELHI_HIDEOUTS, hasHideouts, hideoutRoofHit } from '../game/delhiHideouts';
import { deployOperation, reachableBody } from './operation';
import { advanceSquadFlash, blindFire, flashPlayer, isSquadAlert, reserveSquadFlash } from './squadFlash';
import { approachingCar, carBlocksStep, carFloor, carHit, damageCar, moveStreetCars } from './trafficPhysics';
import {
  BREACH_RADIUS, breachCenterForImpact, pointInsideBreach, registerBreachHit,
  type BreachProgress,
} from '../game/breaching';
import { cannonDirectionForAngles, clampCannonPitch } from '../game/cannon';
import { mortarBlastDamage, mortarLaunchSpeed } from '../game/combat';
import { effectBlockedByCover } from '../game/coverOcclusion';
import {
  segmentObstacleIntersection, tankPositionBlocked, type ArenaObstacle,
} from '../game/physics';
import {
  createRampOverpass, rampClearsBuilding, rampMovementDecision, type RampOverpass,
} from '../game/ramps';
import { positionOnPlayableSurface } from '../game/worldTopology';
import {
  advanceFirearm, eyeHeight, fireRay, INFANTRY, infantrySpeed, infantryStep, isFirearm, isInfantryWeapon,
  newInfantry, usableWeapon,
} from './infantry';
import { grenadeLaunch, PROJECTILE_GRAVITY as GRAVITY, validThrowDistance } from './infantryGrenade';
import {
  cleanPlayerName, DELHI_SWEEP_SECONDS, emptyOnlineInput, ONLINE_CANNON_INTERVAL, ONLINE_CANNON_SPEED,
  ONLINE_DEPLOYMENT_SECONDS, ONLINE_INPUT_TIMEOUT, ONLINE_LIVES, ONLINE_MORTAR_INTERVAL,
  ONLINE_MORTAR_RANGE, ONLINE_MORTAR_RELOAD, ONLINE_MOVE_SPEED, ONLINE_TICK_RATE, DELHI_SPRINT_SPEED, SQUAD_IDS,
  type Firearm, type InfantryWeapon, type OnlineBuilding, type OnlineEvent, type OnlineInput, type OnlinePlayer,
  type OnlineProjectile, type OnlineSnapshot, type PlayerId, type Point3, type SurveillanceDrone,
} from './protocol';

const FIXED_STEP = 1 / ONLINE_TICK_RATE;
export const TANK_RADIUS = 1.45;
const HIT_GRACE = 0.45;
// Open intersections, split between both banks, away from the player spawn.
export const SQUAD_SPAWNS: Partial<Record<PlayerId, [number, number]>> = {
  p3: [-128, -54], p4: [128, 54], p5: [-28, 0], p6: [28, 108],
};
// Both players start behind cover one turn from the main crossing.
export const INFANTRY_SPAWNS: Record<PlayerId, [number, number]> = {
  p1: [-80, 34], p2: [80, -34], p3: [-128, -54],
  p4: [28, 54], p5: [-31, 0], p6: [80, 54],
};
const EPSILON = 1e-7;
type Obstacle = ArenaObstacle & { id: number; height: number };
type Attack = InfantryWeapon | OnlineProjectile['kind'];
type Collision = { t: number; building?: number; car?: number; player?: PlayerId; headshot?: boolean; drone?: SurveillanceDrone };
type ReceivedInput = {
  value: OnlineInput;
  at: number;
  smokeHeld: boolean;
  flashHeld: boolean;
  pendingFire?: OnlineInput;
  pendingSmoke?: OnlineInput;
  pendingFlash?: OnlineInput;
  pendingReload?: boolean;
  pendingJump?: boolean;
  pendingCarry?: boolean;
  pendingSuppress?: boolean;
};

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
const lerpPoint = (a: Point3, b: Point3, t: number): Point3 => ({
  x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t,
});

/** Only these controls cross the authority boundary; client positions are never read. */
export function normalizeOnlineInput(value: unknown): OnlineInput | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (
    typeof raw.seq !== 'number' || !Number.isSafeInteger(raw.seq) || raw.seq < 0 || raw.seq > 0x7fffffff
    || typeof raw.moveX !== 'number' || !Number.isFinite(raw.moveX) || Math.abs(raw.moveX) > 1
    || typeof raw.moveZ !== 'number' || !Number.isFinite(raw.moveZ) || Math.abs(raw.moveZ) > 1
    || typeof raw.yaw !== 'number' || !Number.isFinite(raw.yaw) || Math.abs(raw.yaw) > 1e6
    || typeof raw.pitch !== 'number' || !Number.isFinite(raw.pitch) || Math.abs(raw.pitch) > Math.PI
    || typeof raw.fire !== 'boolean' || typeof raw.smoke !== 'boolean' || typeof raw.flash !== 'boolean'
    || ['sprint', 'jump', 'crouch', 'ads', 'reload', 'carry', 'suppress'].some(k => raw[k] !== undefined && typeof raw[k] !== 'boolean')
    || (raw.weapon !== 'cannon' && raw.weapon !== 'mortar' && !isInfantryWeapon(raw.weapon))
    || (raw.aimDistance !== undefined && (
      typeof raw.aimDistance !== 'number' || !Number.isFinite(raw.aimDistance)
      || raw.aimDistance < 0 || raw.aimDistance > ONLINE_MORTAR_RANGE
    ))
  ) return null;
  const magnitude = Math.max(1, Math.hypot(raw.moveX, raw.moveZ));
  return {
    seq: raw.seq, moveX: raw.moveX / magnitude, moveZ: raw.moveZ / magnitude,
    yaw: Math.atan2(Math.sin(raw.yaw), Math.cos(raw.yaw)), pitch: clampCannonPitch(raw.pitch),
    fire: raw.fire, weapon: raw.weapon, smoke: raw.smoke, flash: raw.flash,
    ...(raw.sprint === true ? { sprint: true } : {}),
    ...(raw.ads === true ? { ads: true } : {}),
    ...(raw.crouch === true ? { crouch: true } : {}),
    ...(raw.jump === true ? { jump: true } : {}),
    ...(raw.carry === true ? { carry: true } : {}),
    ...(raw.suppress === true ? { suppress: true } : {}),
    ...(raw.reload === true ? { reload: true } : {}),
    ...(raw.aimDistance !== undefined ? { aimDistance: raw.aimDistance as number } : {}),
  };
}

function liveGeometry(arenaId: ArenaId, buildings: readonly OnlineBuilding[], hideouts: boolean) {
  if (arenaId === 'delhi') return { obstacles: delhiWalls(buildings, hideouts), ramps: [] };
  const arena = ARENA_CONFIGS[arenaId];
  const destroyed = new Set(buildings.filter((b) => b.destroyed).map((b) => b.id));
  const obstacles = arena.cover.flatMap<Obstacle>(([x, z, width, height, depth], id) => (
    destroyed.has(id) ? [] : [{
      id, height, minX: x - width / 2, maxX: x + width / 2,
      minZ: z - depth / 2, maxZ: z + depth / 2,
    }]
  ));
  const ramps = arena.rampBuildingIndices.filter((id) => !destroyed.has(id))
    .map((id) => createRampOverpass(id, arena.cover[id]));
  return { obstacles, ramps };
}

/** The exact same topology/ramp rules are shared by prediction and the server. */
export function predictOnlineMovement(
  player: OnlinePlayer, input: OnlineInput, buildings: OnlineBuilding[], arenaId: ArenaId, dt: number,
  hideouts = false, cars?: OnlineSnapshot['cars'],
): OnlinePlayer {
  const next = { ...player, yaw: input.yaw, pitch: input.pitch, weapon: input.weapon };
  if (!Number.isFinite(dt) || dt <= 0 || player.lives <= 0) return next;
  const { obstacles, ramps } = liveGeometry(arenaId, buildings, hideouts);
  const arena = ARENA_CONFIGS[arenaId];
  const magnitude = Math.max(1, Math.hypot(input.moveX, input.moveZ));
  const speed = (player.infantry ? infantrySpeed(input)
    : arenaId === 'delhi' && input.sprint ? DELHI_SPRINT_SPEED : ONLINE_MOVE_SPEED)
    * (input.sprint ? Math.min(2, player.boost ?? 1) : 1) * (player.mobility ?? 1);
  const radius = player.infantry ? INFANTRY.radius : TANK_RADIUS;
  const vx = input.moveX / magnitude * speed;
  const vz = input.moveZ / magnitude * speed;
  if (vx || vz) next.bodyYaw = Math.atan2(-vx, -vz);
  if (player.infantry) {
    next.bodyYaw = input.yaw;
    next.infantry = { ...player.infantry, crouch: !!input.crouch, ads: !!input.ads && input.weapon !== 'knife' };
    if (player.weapon !== input.weapon) next.infantry.reload = 0;
  }
  // Subdivision prevents clients with a longer reconciliation interval tunnelling.
  let remaining = Math.min(dt, 5);
  while (remaining > EPSILON) {
    const step = Math.min(FIXED_STEP, remaining);
    if (next.infantry) {
      const jump = !!input.jump && remaining === dt;
      const vault = jump && next.y === 0 && approachingCar(cars, next, vx, vz);
      infantryStep(next, step, jump, carFloor(cars, next), vault);
    }
    remaining -= step;
    for (const axis of ['x', 'z'] as const) {
      const target = { x: next.x, z: next.z };
      target[axis] += (axis === 'x' ? vx : vz) * step;
      if (arenaId === 'delhi') {
        if (Math.abs(target[axis]) <= DELHI_LIMIT - radius
          && (!player.infantry || !carBlocksStep(cars, next, target))
          && !tankPositionBlocked(target, DELHI_WATER, radius)
          && !tankPositionBlocked(target, obstacles, radius)) next[axis] = target[axis];
        continue;
      }
      const decision = rampMovementDecision(next, target, next.rampIndex, ramps);
      if (!decision.allowed) continue;
      const blocking = obstacles.filter((obstacle) => !rampClearsBuilding(
        target, decision.elevation, obstacle.id, ramps,
      ));
      // The joined bridge has no x-inset so a tank can cross the shoreline seam.
      if (!positionOnPlayableSurface(target, arena.surfaces)
        || tankPositionBlocked(target, blocking, TANK_RADIUS)) continue;
      next.x = target.x;
      next.z = target.z;
      next.y = decision.elevation;
      next.rampIndex = decision.activeCoverIndex;
    }
  }
  return next;
}

function heightInterval(from: number, to: number, bottom: number, top: number) {
  if (Math.abs(to - from) < EPSILON) return from >= bottom && from <= top ? [0, 1] : null;
  const a = (bottom - from) / (to - from);
  const b = (top - from) / (to - from);
  const near = Math.max(0, Math.min(a, b));
  const far = Math.min(1, Math.max(a, b));
  return near <= far ? [near, far] : null;
}

export function wallIntersection(from: Point3, to: Point3, obstacle: Obstacle, building?: OnlineBuilding) {
  const horizontal = segmentObstacleIntersection(from, to, obstacle);
  const vertical = heightInterval(from.y, to.y, 0, obstacle.height);
  if (!horizontal || !vertical) return null;
  const near = Math.max(horizontal.near, vertical[0]);
  const far = Math.min(horizontal.far, vertical[1]);
  if (near > far) return null;
  const enters = lerpPoint(from, to, near);
  const leaves = lerpPoint(from, to, far);
  if (building?.breaches.some((breach) => (
    pointInsideBreach(enters, breach, BREACH_RADIUS * 0.86)
    && pointInsideBreach(leaves, breach, BREACH_RADIUS * 0.86)
  ))) return null;
  return near;
}

/** Intersect the actual sloped ramp volume, not just its building or endpoints. */
function rampIntersection(from: Point3, to: Point3, ramp: RampOverpass) {
  const left = ramp.centerX - ramp.buildingWidth / 2;
  const right = ramp.centerX + ramp.buildingWidth / 2;
  let first: number | null = null;
  for (const [minX, maxX, slope, intercept] of [
    [left - ramp.approachLength, left, ramp.topHeight / ramp.approachLength,
      -((left - ramp.approachLength) * ramp.topHeight / ramp.approachLength)],
    [left, right, 0, ramp.topHeight],
    [right, right + ramp.approachLength, -ramp.topHeight / ramp.approachLength,
      (right + ramp.approachLength) * ramp.topHeight / ramp.approachLength],
  ]) {
    const intersection = segmentObstacleIntersection(from, to, {
      minX, maxX, minZ: ramp.centerZ - ramp.laneWidth / 2, maxZ: ramp.centerZ + ramp.laneWidth / 2,
    });
    if (!intersection) continue;
    const a = lerpPoint(from, to, intersection.near);
    const b = lerpPoint(from, to, intersection.far);
    const nearClearance = a.y - (slope * a.x + intercept);
    const farClearance = b.y - (slope * b.x + intercept);
    let t: number | null = null;
    if (nearClearance <= 0 && a.y >= 0) t = intersection.near;
    else if (nearClearance > 0 && farClearance <= 0) {
      t = intersection.near + (intersection.far - intersection.near)
        * nearClearance / (nearClearance - farClearance);
    }
    if (t !== null && (first === null || t < first)) first = t;
  }
  return first;
}

function cylinderIntersection(from: Point3, to: Point3, tank: Point3, radius: number, bottom: number, top: number) {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const ox = from.x - tank.x;
  const oz = from.z - tank.z;
  const a = dx * dx + dz * dz;
  const b = 2 * (ox * dx + oz * dz);
  const c = ox * ox + oz * oz - radius ** 2;
  let near = 0;
  let far = 1;
  if (a < EPSILON) {
    if (c > 0) return null;
  } else {
    const discriminant = b * b - 4 * a * c;
    if (discriminant < 0) return null;
    const root = Math.sqrt(discriminant);
    near = Math.max(0, (-b - root) / (2 * a));
    far = Math.min(1, (-b + root) / (2 * a));
  }
  const vertical = heightInterval(from.y, to.y, tank.y + bottom, tank.y + top);
  if (!vertical) return null;
  near = Math.max(near, vertical[0]);
  far = Math.min(far, vertical[1]);
  return near <= far ? near : null;
}

export function tankIntersection(from: Point3, to: Point3, tank: Point3) {
  return cylinderIntersection(from, to, tank, 1.8, -0.1, 2.1);
}

/** Match the rotors and suspended camera. Shared by third-person aim and hit resolution. */
export function droneIntersection(from: Point3, to: Point3, drone: Point3) {
  return cylinderIntersection(from, to, drone, 1.15, -0.55, 0.4);
}

export function soldierIntersection(from: Point3, to: Point3, player: OnlinePlayer) {
  const neck = eyeHeight(player) - 0.16;
  const head = cylinderIntersection(from, to, player, 0.185, neck, eyeHeight(player) + 0.19);
  const body = cylinderIntersection(from, to, player, 0.34, 0, neck);
  if (head !== null && (body === null || head < body)) return { t: head, headshot: true };
  return body === null ? null : { t: body, headshot: false };
}

export class OnlineSimulation {
  readonly state: OnlineSnapshot;
  private accumulator = 0;
  private nextId = 1;
  private started = false;
  private readonly inputs = new Map<PlayerId, ReceivedInput>();
  private readonly breachProgress = new Map<number, BreachProgress[]>();
  private readonly rematch = new Set<PlayerId>();

  constructor(code: string, arenaId: ArenaId = 'city-island', squad = false, infantry = false, generation?: number) {
    this.state = {
      v: 1, code, arenaId, phase: 'waiting', tick: 0, time: 0, round: 1,
      ...(squad && arenaId === 'delhi' ? { squad: true } : {}),
      ...(generation && arenaId === 'delhi' ? { operation: true, generation } : {}),
      ...(infantry && arenaId === 'delhi' ? { infantry: true } : {}),
      countdown: 0, winner: null, players: [], projectiles: [], smokes: [],
      buildings: this.createBuildings(arenaId), events: [],
    };
  }

  private createBuildings(arenaId: ArenaId): OnlineBuilding[] {
    return ARENA_CONFIGS[arenaId].cover.map((_, id) => ({
      id, health: 12, maxHealth: 12, destroyed: false, breaches: [],
    }));
  }

  private createPlayer(id: PlayerId, name: string): OnlinePlayer {
    const [spawnX, spawnZ] = ARENA_CONFIGS[this.state.arenaId].playerSpawn;
    const side = id === 'p1' ? 1 : -1;
    const infantry = this.state.infantry;
    const [x, z] = infantry
      ? INFANTRY_SPAWNS[id] ?? INFANTRY_SPAWNS.p2
      : SQUAD_SPAWNS[id] ?? [spawnX * side, spawnZ * side];
    const yaw = this.state.arenaId === 'delhi' ? (id === 'p1' ? 0 : Math.PI) : Math.atan2(x, z);
    return {
      id, name: cleanPlayerName(name), x, y: 0, z, yaw, pitch: 0, bodyYaw: yaw,
      lives: this.state.squad && id !== 'p1' ? (infantry ? 55 : 1) : (infantry ? 100 : ONLINE_LIVES),
      connected: true, ready: false, smoke: 2, flash: 2,
      blind: 0, smoked: 0, weapon: infantry ? 'rifle' : 'cannon', mortarAmmo: infantry ? 0 : 3, mortarReload: 0,
      ...(infantry ? { infantry: newInfantry(!!this.state.squad && id !== 'p1') } : {}),
      cannonCooldown: 0, mortarCooldown: 0, invulnerable: 0, ack: -1,
    };
  }

  private get seats() {
    if (!this.state.squad) return 2;
    return this.state.operation ? 8 + (this.state.generation ?? 1) : SQUAD_IDS.length;
  }

  join(id: PlayerId, name: string): void {
    if (!/^p[1-9]\d*$/.test(id) || Number(id.slice(1)) > this.seats) return;
    const existing = this.state.players.find((p) => p.id === id);
    if (existing) {
      existing.name = cleanPlayerName(name);
      this.setConnected(id, true);
      return;
    }
    this.state.players.push(this.createPlayer(id, name));
    this.state.players.sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));
  }

  setConnected(id: PlayerId, connected: boolean): void {
    const player = this.state.players.find((p) => p.id === id);
    if (!player || player.connected === connected) return;
    player.connected = connected;
    if (!connected) {
      const wasInProgress = this.started || this.state.phase === 'countdown' || this.state.phase === 'paused';
      this.clearInputs();
      this.state.players.forEach((p) => { p.ready = false; });
      this.state.countdown = 0;
      this.rematch.clear();
      if (this.state.phase !== 'finished') {
        this.state.phase = wasInProgress ? 'paused' : 'waiting';
        this.state.reason = 'Opponent disconnected';
      }
    }
  }

  setReady(id: PlayerId, ready: boolean): void {
    const player = this.state.players.find((p) => p.id === id);
    if (!player?.connected || this.state.phase === 'playing' || this.state.phase === 'finished') return;
    player.ready = ready;
    if (!ready && this.state.phase === 'countdown') {
      this.state.phase = this.started ? 'paused' : 'waiting';
      this.state.countdown = 0;
      this.clearInputs();
    }
    this.maybeCountdown();
  }

  private maybeCountdown() {
    if (this.state.players.length !== this.seats
      || !this.state.players.every((p) => p.connected && p.ready)) return;
    if (this.state.phase !== 'waiting' && this.state.phase !== 'paused') return;
    if (this.state.operation && !this.started) deployOperation(this.state);
    this.state.phase = 'countdown';
    this.state.countdown = ONLINE_DEPLOYMENT_SECONDS;
    delete this.state.reason;
    this.clearInputs();
  }

  requestRematch(id: PlayerId): void {
    if (this.state.phase !== 'finished' || !this.state.players.find((p) => p.id === id)?.connected) return;
    this.rematch.add(id);
    this.state.players.find((p) => p.id === id)!.ready = true;
    if (this.rematch.size !== this.state.players.length || !this.state.players.every((p) => p.connected)) return;
    this.state.round += 1;
    delete this.state.radar;
    delete this.state.squadFlashCooldown;
    delete this.state.alarmFlashUsed;
    delete this.state.drones;
    delete this.state.lastDroneDownAt;
    delete this.state.duelSearch;
    delete this.state.escortDownAt;
    delete this.state.searchUntil;
    delete this.state.huntReport;
    delete this.state.hunters;
    delete this.state.squadHunter;
    this.state.players = this.state.players.map((p) => ({ ...this.createPlayer(p.id, p.name), ready: true }));
    this.state.buildings = this.createBuildings(this.state.arenaId);
    this.state.projectiles = [];
    this.state.smokes = [];
    this.state.events = [];
    this.state.winner = null;
    this.state.phase = 'waiting';
    this.started = false;
    this.breachProgress.clear();
    this.rematch.clear();
    delete this.state.reason;
    this.maybeCountdown();
    this.event('round', { x: 0, y: 0, z: 0 });
  }

  /** Called by the room service only after its reconnect grace expires. */
  forfeit(id: PlayerId, reason = 'Opponent disconnected'): void {
    if (this.state.phase === 'finished') return;
    const opponent = this.state.players.find((p) => p.id !== id);
    if (!opponent) return;
    this.state.winner = opponent.id;
    this.state.phase = 'finished';
    this.state.countdown = 0;
    this.state.reason = reason;
    this.state.projectiles = [];
    this.state.players.forEach((p) => { p.ready = false; });
    this.clearInputs();
    this.event('round', opponent, { player: opponent.id });
  }

  setInput(id: PlayerId, value: unknown): boolean {
    const player = this.state.players.find((p) => p.id === id);
    const input = normalizeOnlineInput(value);
    if (!player?.connected || !input || input.seq <= player.ack || this.state.phase === 'finished') return false;
    if (!!this.state.infantry !== isInfantryWeapon(input.weapon)) return false;
    if (input.weapon === 'bazooka' && !this.state.operation) return false;
    const previous = this.inputs.get(id);
    player.ack = input.seq;
    this.inputs.set(id, {
      value: input, at: this.state.time,
      smokeHeld: previous?.smokeHeld ?? false, flashHeld: previous?.flashHeld ?? false,
      // Keep at most one rising action edge until the next authority tick. A
      // later release packet must not erase a click/tap that arrived first.
      pendingFire: previous?.pendingFire ?? (input.fire && !previous?.value.fire ? input : undefined),
      pendingSmoke: previous?.pendingSmoke ?? (input.smoke && !previous?.value.smoke ? input : undefined),
      pendingFlash: previous?.pendingFlash ?? (input.flash && !previous?.value.flash ? input : undefined),
      pendingJump: previous?.pendingJump || (!!input.jump && !previous?.value.jump),
      pendingCarry: previous?.pendingCarry || (!!input.carry && !previous?.value.carry),
      pendingSuppress: previous?.pendingSuppress || (!!input.suppress && !previous?.value.suppress),
      pendingReload: previous?.pendingReload || (!!input.reload && !previous?.value.reload),
    });
    return true;
  }

  private clearInputs() {
    this.inputs.clear();
  }

  private sweep() {
    if (this.state.arenaId !== 'delhi') return;
    const [a, b] = this.state.players;
    this.state.radar = {
      time: this.state.time, p1: { x: a.x, z: a.z }, p2: { x: b.x, z: b.z },
    };
    if (this.state.squad) for (const p of this.state.players) {
      if (p.lives > 0) this.state.radar[p.id] = { x: p.x, z: p.z };
    }
  }

  step(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    // Bound malicious/corrupt elapsed values while allowing ordinary catch-up.
    this.accumulator += Math.min(dt, 30);
    while (this.accumulator + EPSILON >= FIXED_STEP) {
      this.accumulator = Math.max(0, this.accumulator - FIXED_STEP);
      this.fixedStep();
    }
  }

  private fixedStep() {
    this.state.tick += 1;
    this.state.time += FIXED_STEP;
    if (this.state.cars && (this.state.phase === 'countdown' || this.state.phase === 'playing')) moveStreetCars(this.state, FIXED_STEP);
    if (this.state.phase === 'countdown') {
      this.state.countdown = Math.max(0, this.state.countdown - FIXED_STEP);
      if (this.state.countdown < EPSILON) {
        this.state.countdown = 0;
        this.state.phase = 'playing';
        this.started = true;
        this.sweep();
        // No queued pre-deployment or pause-time fire is allowed to leak through.
        this.clearInputs();
      }
      return;
    }
    if (this.state.phase !== 'playing') return;
    if (this.state.operation) advanceSquadFlash(this.state, FIXED_STEP);
    const movement = this.state.players.map((player) => {
      const received = this.inputs.get(player.id);
      const fresh = received && this.state.time - received.at <= ONLINE_INPUT_TIMEOUT + EPSILON;
      const input = fresh ? { ...received.value, jump: received.pendingJump, reload: received.pendingReload }
        : { ...emptyOnlineInput(), yaw: player.yaw, pitch: player.pitch, weapon: player.weapon };
      // Held fire and late network packets can still name the previous, empty weapon.
      if (player.infantry && isInfantryWeapon(input.weapon)) {
        input.weapon = usableWeapon(player.infantry, input.weapon);
        if (input.weapon === 'knife') input.ads = input.reload = false;
      }
      const fireInput = fresh ? received.pendingFire ?? (input.fire && received.value.weapon !== 'bazooka' ? input : undefined) : undefined;
      if (fresh && this.state.operation && player.id === 'p1' && player.infantry && player.lives) {
        if (received.pendingCarry) {
          this.state.carrying = this.state.carrying ? undefined : reachableBody(this.state, player);
        }
        if (received.pendingSuppress) player.infantry.suppressed = !player.infantry.suppressed;
      }
      const smokeInput = fresh ? received.pendingSmoke ?? (input.smoke && !received.smokeHeld ? input : undefined) : undefined;
      const flashInput = fresh ? received.pendingFlash ?? (input.flash && !received.flashHeld ? input : undefined) : undefined;
      if (received) {
        // Consume even when blind, out of ammo or on cooldown: this is a single
        // tick latch, never a deferred attack queue that fires after release.
        received.pendingFire = received.pendingSmoke = received.pendingFlash = undefined;
        received.pendingJump = received.pendingReload = false;
        received.pendingCarry = received.pendingSuppress = false;
        received.smokeHeld = input.smoke;
        received.flashHeld = input.flash;
      }
      // Carry a fraction of a tick into the next held shot. Otherwise 30 Hz
      // rounds a 95 ms AK interval back up to 100 ms for several generations.
      const residual = fireInput && (player.boost ?? 1) > 1 && player.cannonCooldown > EPSILON
        ? Math.min(0, player.cannonCooldown - FIXED_STEP) : 0;
      return { player, input, fireInput, smokeInput, flashInput, residual,
        next: predictOnlineMovement(player, input, this.state.buildings, this.state.arenaId, FIXED_STEP, hasHideouts(this.state), this.state.cars) };
    });
    for (let i = 0; i < movement.length; i++) for (let j = i + 1; j < movement.length; j++) {
      const a = movement[i], b = movement[j];
      if (!a.player.lives || !b.player.lives) continue;
      if (Math.hypot(a.next.x - b.next.x, a.next.z - b.next.z) < (this.state.infantry ? INFANTRY.radius : TANK_RADIUS) * 2
        && Math.abs(a.next.y - b.next.y) < 2) {
        for (const move of [a, b]) {
          move.next.x = move.player.x; move.next.z = move.player.z;
          if (!this.state.infantry) move.next.y = move.player.y;
          move.next.rampIndex = move.player.rampIndex;
        }
      }
    }
    // Resolve shots only after both players have moved. A lethal simultaneous
    // exchange must not depend on whether the shooter was the room host.
    const hits: { target: PlayerId; damage: number; owner: PlayerId; at: Point3; head: boolean; weapon: InfantryWeapon }[] = [];
    for (const { player, next, input } of movement) {
      Object.assign(player, next);
      for (const timer of ['blind', 'smoked', 'cannonCooldown', 'mortarCooldown', 'invulnerable'] as const) {
        player[timer] = Math.max(0, player[timer] - FIXED_STEP);
      }
      if (player.infantry && isInfantryWeapon(player.weapon)) {
        advanceFirearm(player.infantry, player.weapon, !!input.reload, FIXED_STEP);
      } else if (player.mortarAmmo < 3) {
        player.mortarReload = Math.max(0, player.mortarReload - FIXED_STEP * (player.boost ?? 1));
        if (player.mortarReload <= EPSILON) {
          player.mortarAmmo += 1;
          player.mortarReload = player.mortarAmmo < 3 ? ONLINE_MORTAR_RELOAD : 0;
        }
      }
    }
    const body = this.state.carrying && this.state.players.find(p => p.id === this.state.carrying);
    if (body) Object.assign(body, { x: this.state.players[0].x, z: this.state.players[0].z, y: 0 });
    for (const { player, fireInput: requested, smokeInput, flashInput, residual } of movement) {
      if (player.lives <= 0) continue;
      const blind = player.blind > 0;
      if (blind && (!this.state.operation || player.id !== 'p1' || !requested || requested.weapon === 'knife')) continue;
      const fireInput = blind && requested ? blindFire(requested, this.state.tick, player.blind) : requested;
      if (fireInput) {
        if (player.infantry && isInfantryWeapon(fireInput.weapon) && player.cannonCooldown <= EPSILON) {
          const weapon = usableWeapon(player.infantry, fireInput.weapon);
          if (weapon === player.weapon) {
            if (weapon === 'bazooka') {
              player.infantry.rockets = (player.infantry.rockets ?? 1) - 1;
              player.cannonCooldown = 1.2;
              this.launch(player, weapon, fireInput);
            } else {
              const hit = isFirearm(weapon) ? this.fireBullet(player, fireInput, weapon) : this.slash(player, fireInput);
              if (hit) hits.push(hit);
              if (isFirearm(weapon) && player.cannonCooldown) player.cannonCooldown = Math.max(FIXED_STEP, player.cannonCooldown + residual);
            }
            player.weapon = usableWeapon(player.infantry, weapon);
            if (player.weapon === 'knife') player.infantry.ads = false;
          }
        } else if (fireInput.weapon === 'cannon' && player.cannonCooldown <= EPSILON) {
          player.cannonCooldown = Math.max(FIXED_STEP, ONLINE_CANNON_INTERVAL / (player.boost ?? 1) + residual);
          this.launch(player, 'cannon', fireInput);
        } else if (fireInput.weapon === 'mortar' && player.mortarCooldown <= EPSILON && player.mortarAmmo > 0) {
          player.mortarCooldown = ONLINE_MORTAR_INTERVAL;
          player.mortarAmmo -= 1;
          if (player.mortarReload <= 0) player.mortarReload = ONLINE_MORTAR_RELOAD;
          this.launch(player, 'mortar', fireInput);
        }
      }
      if (blind) continue;
      if (smokeInput && player.smoke > 0) {
        player.smoke -= 1;
        this.launch(player, 'smoke', smokeInput);
      }
      if (flashInput && player.flash > 0 && (player.id === 'p1' || reserveSquadFlash(this.state))) {
        player.flash -= 1;
        this.launch(player, 'flash', flashInput);
      }
    }
    for (const hit of hits) this.hurt(hit.target, hit.damage, hit.owner, hit.at, hit.head, hit.weapon);
    if (this.state.radar && this.state.time - this.state.radar.time + EPSILON >= DELHI_SWEEP_SECONDS) {
      this.sweep();
    }
    this.moveProjectiles();
    this.state.smokes = this.state.smokes.filter((smoke) => {
      smoke.life -= FIXED_STEP;
      return smoke.life > 0;
    });
    const { obstacles } = liveGeometry(this.state.arenaId, this.state.buildings, hasHideouts(this.state));
    for (const player of this.state.players) {
      if (this.state.smokes.some(smoke => this.inSmoke(smoke, player, obstacles))) player.smoked = 0.2;
    }
    this.checkWinner();
  }

  private event(kind: OnlineEvent['kind'], at: Point3, extra: Partial<OnlineEvent> = {}) {
    this.state.events.push({ id: this.nextId++, kind, x: at.x, y: at.y, z: at.z, ...extra });
    if (this.state.events.length > 64) this.state.events.splice(0, this.state.events.length - 64);
  }

  /** A short forward sweep, resolved with the same walls and team rules as rifle fire. */
  private slash(player: OnlinePlayer, input: OnlineInput) {
    const { interval, range, damage } = INFANTRY.knife;
    player.cannonCooldown = interval;
    const from = { x: player.x, y: player.y + eyeHeight(player) - 0.2, z: player.z };
    this.event('shot', from, { owner: player.id, weapon: 'knife' });
    const aim = cannonDirectionForAngles(input.yaw, input.pitch);
    let nearest: number = range;
    let target: PlayerId | undefined;
    let at = from;
    for (const rival of this.state.players) {
      if (!rival.lives || rival.id === player.id || (this.state.squad && player.id !== 'p1' && rival.id !== 'p1')) continue;
      const dx = rival.x - from.x, dz = rival.z - from.z;
      const horizontal = Math.hypot(dx, dz);
      if (horizontal > nearest) continue;
      const y = clamp(from.y + aim.y * horizontal, rival.y + 0.25, rival.y + eyeHeight(rival));
      const dy = y - from.y;
      const distance = Math.hypot(dx, dy, dz);
      if (distance > nearest || dx * aim.x + dy * aim.y + dz * aim.z < 0.8 * distance) continue;
      const end = { x: rival.x, y, z: rival.z };
      const hit = this.firstCollision(from, end, player.id, 'knife');
      if (hit?.player !== rival.id) continue;
      nearest = distance;
      target = rival.id;
      at = lerpPoint(from, end, hit.t);
    }
    if (target) return { target, damage, owner: player.id, at, head: false, weapon: 'knife' as const };
  }

  private fireBullet(player: OnlinePlayer, input: OnlineInput, weapon: Firearm) {
    const kit = player.infantry;
    if (!kit || kit.reload > 0 || !kit[weapon]) return;
    const { from, to } = fireRay(player, kit, weapon, input);
    const hit = this.firstCollision(from, to, player.id, weapon);
    const at = hit ? lerpPoint(from, to, hit.t) : to;
    this.event('shot', from, { owner: player.id, weapon, end: at,
      ...(kit.suppressed && weapon === 'rifle' ? { suppressed: true } : {}) });
    if (!hit) return;
    if (hit.drone) {
      this.hitDrone(hit.drone, at, weapon);
      return;
    }
    if (hit.car !== undefined) damageCar(this.state, hit.car, at);
    if (!hit.player) {
      this.event('impact', at, { owner: player.id, weapon });
      return;
    }
    const spec = INFANTRY[weapon];
    return { target: hit.player, damage: hit.headshot ? spec.head : spec.damage,
      owner: player.id, at, head: !!hit.headshot, weapon };
  }

  private launch(player: OnlinePlayer, kind: OnlineProjectile['kind'], input: OnlineInput) {
    if (kind === 'flash' && hasHideouts(this.state) && player.id !== 'p1' && validThrowDistance(input.aimDistance)) {
      const arc = grenadeLaunch(player, input.yaw, input.aimDistance, this.state.buildings);
      this.state.projectiles.push({ id: this.nextId++, owner: player.id, kind, ...arc,
        life: arc.life + FIXED_STEP });
      this.event('shot', arc, { owner: player.id, weapon: kind });
      return;
    }
    const origin = { x: player.x, y: player.y + (player.infantry ? eyeHeight(player) : 1.12), z: player.z };
    const direction = cannonDirectionForAngles(input.yaw, input.pitch);
    let vx: number; let vy: number; let vz: number;
    let muzzle: Point3;
    if (kind === 'cannon' || kind === 'bazooka') {
      const speed = (kind === 'bazooka' ? 68 : ONLINE_CANNON_SPEED) * (player.boost ?? 1);
      vx = direction.x * speed;
      vy = direction.y * speed;
      vz = direction.z * speed;
      muzzle = kind === 'bazooka' ? origin :
        { x: origin.x + direction.x * 2.25, y: origin.y + direction.y * 2.25, z: origin.z + direction.z * 2.25 };
    } else {
      const elevation = kind === 'mortar' && input.aimDistance === undefined
        ? clamp(input.pitch, 0, Math.PI / 2) : Math.PI / 4;
      const range = kind === 'mortar' ? input.aimDistance ?? ONLINE_MORTAR_RANGE : 22;
      muzzle = { x: origin.x - Math.sin(input.yaw) * 0.9, y: origin.y + 0.25, z: origin.z - Math.cos(input.yaw) * 0.9 };
      const flightRange = Math.max(0, range - 0.9);
      // Account for muzzle offset/height in the physical range budget. The
      // optimum elevated launch is slightly below 45°, so cap its speed too.
      const optimalSpeed = Math.sqrt(GRAVITY * (Math.hypot(flightRange, muzzle.y) - muzzle.y));
      const speed = Math.min(mortarLaunchSpeed(flightRange, muzzle.y, GRAVITY), optimalSpeed);
      const horizontal = speed * Math.cos(elevation);
      vx = -Math.sin(input.yaw) * horizontal;
      vy = speed * Math.sin(elevation);
      vz = -Math.cos(input.yaw) * horizontal;
    }
    const projectile: OnlineProjectile = {
      id: this.nextId++, owner: player.id, kind, ...muzzle, vx, vy, vz, life: kind === 'cannon' ? 5 : 12,
    };
    const clip = this.firstCollision(origin, muzzle, player.id, kind, false);
    this.event('shot', clip ? lerpPoint(origin, muzzle, clip.t) : muzzle, { owner: player.id, weapon: kind });
    if (clip) this.resolveProjectile(projectile, clip, origin, muzzle);
    else this.state.projectiles.push(projectile);
  }

  private firstCollision(from: Point3, to: Point3, owner: PlayerId, weapon: Attack, hitPlayers = true): Collision | null {
    const hideouts = hasHideouts(this.state);
    const { obstacles, ramps } = liveGeometry(this.state.arenaId, this.state.buildings, hideouts);
    let first: Collision | null = null;
    const consider = (t: number | null, extra: Omit<Collision, 't'> = {}) => {
      if (t !== null && t >= 0 && t <= 1 && (!first || t < first.t)) first = { t, ...extra };
    };
    if (from.y <= 0) consider(0);
    else if (to.y <= 0) consider(from.y / (from.y - to.y));
    for (const obstacle of obstacles) consider(
      wallIntersection(from, to, obstacle, this.state.buildings[obstacle.id]),
      { building: obstacle.id },
    );
    for (const ramp of ramps) consider(rampIntersection(from, to, ramp));
    const roof = hideouts && hideoutRoofHit(from, to, this.state.buildings);
    if (roof) consider(roof.t, { building: roof.id });
    const car = carHit(this.state.cars, from, to);
    if (car) consider(car.t, { car: car.car });
    if (owner === 'p1' && this.state.operation && this.state.drones
      && weapon !== 'smoke' && weapon !== 'flash' && weapon !== 'knife') {
      for (const drone of this.state.drones) {
        consider(droneIntersection(from, to, drone), { drone });
      }
    }
    if (hitPlayers) for (const player of this.state.players) {
      if (this.state.squad && owner !== 'p1' && player.id !== 'p1') continue;
      if (player.id === owner || player.lives <= 0) continue;
      if (player.infantry) {
        const hit = soldierIntersection(from, to, player);
        if (hit) consider(hit.t, { player: player.id, headshot: hit.headshot });
      } else consider(tankIntersection(from, to, player), { player: player.id });
    }
    return first;
  }

  private moveProjectiles() {
    const survivors: OnlineProjectile[] = [];
    for (const projectile of this.state.projectiles) {
      projectile.life -= FIXED_STEP;
      const from = { x: projectile.x, y: projectile.y, z: projectile.z };
      const gravity = projectile.kind === 'cannon' || projectile.kind === 'bazooka' ? 0 : GRAVITY;
      const to = {
        x: from.x + projectile.vx * FIXED_STEP,
        y: from.y + projectile.vy * FIXED_STEP - gravity * FIXED_STEP * FIXED_STEP / 2,
        z: from.z + projectile.vz * FIXED_STEP,
      };
      projectile.vy -= gravity * FIXED_STEP;
      const collision = this.firstCollision(from, to, projectile.owner, projectile.kind);
      if (collision) {
        this.resolveProjectile(projectile, collision, from, to);
      } else if (projectile.life > 0 && Math.abs(to.x) < 220 && Math.abs(to.z) < 220) {
        Object.assign(projectile, to);
        survivors.push(projectile);
      }
    }
    this.state.projectiles = survivors;
  }

  private hitDrone(drone: SurveillanceDrone, point: Point3, weapon: Attack) {
    drone.hp -= weapon === 'rifle' ? 8 : weapon === 'pistol' ? 5 : 40;
    if (drone.hp > 0) {
      this.event('impact', point, { owner: 'p1', weapon });
      return;
    }
    // The airborne explosion is visual only: don't run the ground blast or
    // hideout destruction logic on anyone sheltering beneath the drone.
    this.event('blast', drone, { owner: 'p1', weapon });
    this.state.drones = this.state.drones?.filter(unit => unit.id !== drone.id);
    this.state.lastDroneDownAt = this.state.time;
    if (drone.escort) this.state.escortDownAt = this.state.time;
  }

  private resolveProjectile(projectile: OnlineProjectile, collision: Collision, from: Point3, to: Point3) {
    const point = lerpPoint(from, to, collision.t);
    if (collision.drone) {
      this.hitDrone(collision.drone, point, projectile.kind);
      return;
    }
    const length = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
    // Nudge outside the struck surface so cover protects the far side, not the blast side.
    const blast = lerpPoint(from, to, Math.max(0, collision.t - (length ? 0.025 / length : 0)));
    blast.y = Math.max(0.08, blast.y);
    if (collision.car !== undefined && projectile.kind !== 'smoke' && projectile.kind !== 'flash') {
      damageCar(this.state, collision.car, point, true);
    }
    if (projectile.kind === 'bazooka') {
      const owner = projectile.owner;
      if (collision.building !== undefined && collision.building < 0) {
        const site = DELHI_HIDEOUTS.find(h => h.walls.some(w => w.id === collision.building));
        for (const wall of site?.walls ?? []) {
          this.state.buildings.push({ id: wall.id, health: 0, maxHealth: 1, destroyed: true, breaches: [] });
        }
      }
      this.event('blast', point, { owner, weapon: 'bazooka' });
      const walls = delhiWalls(this.state.buildings, true);
      for (const p of this.state.players) {
        if (p.id === owner || !p.lives) continue;
        const d = Math.hypot(p.x - blast.x, p.z - blast.z, p.y + 1 - blast.y);
        if (collision.player === p.id || (d < 8 && !this.blocked(blast, p, walls))) {
          this.hurt(p.id, collision.player === p.id ? 150 : Math.ceil((8 - d) * 22), owner, point, false, 'bazooka');
        }
      }
      return;
    }
    if (projectile.kind === 'cannon') {
      this.event('impact', point, { owner: projectile.owner, weapon: 'cannon' });
      if (collision.player) this.hurt(collision.player, 1, projectile.owner, point);
      if (collision.building !== undefined) this.damageBuilding(collision.building, 1, point, projectile.owner);
      return;
    }
    const { obstacles } = liveGeometry(this.state.arenaId, this.state.buildings, hasHideouts(this.state));
    if (projectile.kind === 'mortar') {
      this.event('blast', point, { owner: projectile.owner, weapon: 'mortar' });
      for (const player of this.state.players) {
        if (player.id === projectile.owner || (this.state.squad && player.id !== 'p1' && projectile.owner !== 'p1')) continue;
        const distance = Math.hypot(player.x - blast.x, player.z - blast.z, player.y - blast.y);
        const damage = collision.player === player.id ? 2
          : mortarBlastDamage(distance, this.blocked(blast, player, obstacles));
        if (damage) this.hurt(player.id, damage, projectile.owner, point);
      }
      for (const obstacle of obstacles) {
        const nearest = {
          x: clamp(blast.x, obstacle.minX, obstacle.maxX),
          y: clamp(blast.y, 0, obstacle.height), z: clamp(blast.z, obstacle.minZ, obstacle.maxZ),
        };
        if (Math.hypot(blast.x - nearest.x, blast.y - nearest.y, blast.z - nearest.z) < 5.85) {
          this.damageBuilding(obstacle.id, 2, nearest, projectile.owner);
        }
      }
    } else if (projectile.kind === 'smoke') {
      const cloud = { ...blast, id: this.nextId++, life: 12, radius: 8 };
      this.state.smokes.push(cloud);
      const affected = this.state.infantry ? this.state.players.filter(p =>
        p.lives && p.id !== projectile.owner && (!this.state.squad || p.id === 'p1' || projectile.owner === 'p1')
        && this.inSmoke(cloud, p, obstacles)).length : 0;
      this.event('smoke', blast, { owner: projectile.owner, weapon: 'smoke', ...(affected ? { affected } : {}) });
    } else {
      let affected = 0;
      const squadFlash = this.state.operation && projectile.owner !== 'p1';
      // A throw already in flight when a search starts still counts.
      if (squadFlash && isSquadAlert(this.state)) this.state.alarmFlashUsed = true;
      for (const player of this.state.players) {
        if (player.lives && player.id !== projectile.owner && (!this.state.squad || player.id === 'p1' || projectile.owner === 'p1')
          && Math.hypot(player.x - blast.x, player.y - blast.y, player.z - blast.z) <= 18
          && !this.blocked(blast, player, obstacles)) {
          if (squadFlash) {
            if (player.flashImmunity || player.blind) continue;
            flashPlayer(player, blast);
          } else player.blind = 5;
          if (player.infantry) affected++;
        }
      }
      this.event('flash', blast, { owner: projectile.owner, weapon: 'flash', ...(affected ? { affected } : {}) });
    }
  }

  private inSmoke(cloud: Point3 & { radius: number }, player: OnlinePlayer, obstacles: Obstacle[]) {
    return Math.hypot(player.x - cloud.x, player.z - cloud.z) <= cloud.radius && !this.blocked(cloud, player, obstacles);
  }

  private blocked(from: Point3, target: Point3, obstacles: Obstacle[]) {
    if (hasHideouts(this.state) && hideoutRoofHit(from,
      { x: target.x, y: target.y + 0.85, z: target.z }, this.state.buildings)) return true;
    return effectBlockedByCover(from, target, obstacles,
      (obstacle) => this.state.buildings[obstacle.id]?.breaches ?? [],
      BREACH_RADIUS * 0.86);
  }

  private damageBuilding(id: number, damage: number, point: Point3, owner: PlayerId) {
    const building = this.state.buildings[id];
    if (!building || building.destroyed) return;
    const [x, z, width, height, depth] = ARENA_CONFIGS[this.state.arenaId].cover[id];
    const candidate = breachCenterForImpact(point, {
      minX: x - width / 2, maxX: x + width / 2, minZ: z - depth / 2, maxZ: z + depth / 2,
    }, height);
    const result = registerBreachHit(this.breachProgress.get(id) ?? [], candidate);
    this.breachProgress.set(id, result.progress);
    if (result.completed && building.breaches.length < 8) {
      building.breaches.push(result.completed);
      this.event('breach', result.completed.center, { owner });
    }
    building.health = Math.max(0, building.health - damage);
    building.destroyed = building.health === 0;
    if (building.destroyed) this.event('blast', point, { owner });
  }

  private hurt(id: PlayerId, damage: number, owner: PlayerId, point: Point3, headshot = false, weapon?: InfantryWeapon) {
    const player = this.state.players.find((p) => p.id === id);
    if (!player || player.invulnerable > EPSILON || player.lives <= 0) return;
    player.lives = Math.max(0, player.lives - damage);
    player.invulnerable = player.infantry ? 0 : HIT_GRACE;
    this.event('hurt', point, { player: id, owner, ...(weapon ? { weapon } : {}), ...(headshot ? { headshot } : {}) });
    if (!player.infantry && this.state.squad && player.lives === 0) this.event('blast', player, { owner });
  }

  private checkWinner() {
    const dead = this.state.players.filter((p) => p.lives <= 0);
    if (!dead.length) return;
    if (this.state.squad && this.state.players[0].lives > 0 && dead.length < this.state.players.length - 1) return;
    this.state.phase = 'finished';
    this.state.winner = this.state.players.find((p) => p.lives > 0)?.id ?? null;
    this.state.players.forEach((p) => { p.ready = false; });
    this.state.projectiles = [];
    this.clearInputs();
    this.event('round', dead[0], { ...(this.state.winner ? { player: this.state.winner } : {}) });
  }

  snapshot(): OnlineSnapshot {
    if (this.state.arenaId === 'delhi') {
      // The client derives intact blocks from the shared street plan.
      return structuredClone({
        ...this.state,
        buildings: this.state.buildings.filter((b) => b.health !== b.maxHealth || b.breaches.length),
        events: this.state.events.slice(-16),
      });
    }
    return structuredClone(this.state);
  }
}
