import type { ArenaId } from '../game/arenas';
import type { BuildingBreach } from '../game/breaching';
import type { XzPoint } from '../game/physics';
import type { DELHI_SQUAD } from './squadRoles';
import type { StreetCar } from './trafficPhysics';

export const ONLINE_PROTOCOL_VERSION = 1;
export const ONLINE_TICK_RATE = 30;
export const ONLINE_INPUT_RATE = 30;
export const ONLINE_LIVES = 5;
export const ONLINE_DEPLOYMENT_SECONDS = 3;
export const ONLINE_MOVE_SPEED = 11;
export const DELHI_SPRINT_SPEED = 17;
export const ONLINE_CANNON_SPEED = 45;
export const ONLINE_CANNON_INTERVAL = 0.28;
export const ONLINE_MORTAR_RANGE = 140.4;
export const ONLINE_MORTAR_RELOAD = 6;
export const ONLINE_MORTAR_INTERVAL = 0.22;
export const ONLINE_INPUT_TIMEOUT = 0.3;
export const ONLINE_INVITE_TTL_SECONDS = 5 * 60;
export const ONLINE_ROOM_TTL_SECONDS = 20 * 60;
export const DELHI_SWEEP_SECONDS = 4;

// The extra seats are local AI only. Online rooms still admit two players.
export const SQUAD_IDS = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'] as const;
export type PlayerId = `p${number}`;
export type Firearm = 'rifle' | 'pistol';
export type InfantryWeapon = Firearm | 'knife' | 'bazooka';
export type OnlineWeapon = 'cannon' | 'mortar' | InfantryWeapon;
export type InfantryState = {
  rockets?: number;
  suppressed?: boolean;
  rifle: number;
  pistol: number;
  rifleReserve: number;
  pistolReserve: number;
  reload: number;
  crouch: boolean;
  ads: boolean;
  vy: number;
  bloom: number;
};
export type OnlinePhase = 'waiting' | 'countdown' | 'playing' | 'paused' | 'finished';
export type Point3 = { x: number; y: number; z: number };

/** Local operations only. Contact is a sighting, never a reference to the player. */
export type SurveillanceDrone = Point3 & {
  /** 0–3 patrol sectors or escort a duelist. Higher IDs roam. */
  id: number;
  escort?: boolean;
  mode: 'patrol' | 'responding' | 'returning';
  yaw: number;
  range: number;
  halfAngle: number;
  hp: number;
  tracking: boolean;
  contact?: XzPoint & { time: number };
};

export type OnlineInput = {
  seq: number;
  moveX: number;
  moveZ: number;
  sprint?: boolean;
  reload?: boolean;
  jump?: boolean;
  suppress?: boolean;
  carry?: boolean;
  crouch?: boolean;
  ads?: boolean;
  yaw: number;
  pitch: number;
  fire: boolean;
  weapon: OnlineWeapon;
  smoke: boolean;
  flash: boolean;
  /** Tactical mortar target distance or a local bot's aimed flash throw. */
  aimDistance?: number;
};

export type OnlinePlayer = Point3 & {
  id: PlayerId;
  name: string;
  yaw: number;
  pitch: number;
  bodyYaw: number;
  lives: number;
  maxLives?: number;
  boost?: number;
  /** Local AI movement only. Independent from damage, ammo and fire cadence. */
  mobility?: number;
  connected: boolean;
  ready: boolean;
  infantry?: InfantryState;
  smoke: number;
  flash: number;
  blind: number;
  flashImmunity?: number;
  smoked: number;
  weapon: OnlineWeapon;
  mortarAmmo: number;
  mortarReload: number;
  cannonCooldown: number;
  mortarCooldown: number;
  invulnerable: number;
  rampIndex?: number;
  ack: number;
};

export type OnlineProjectile = Point3 & {
  id: number;
  owner: PlayerId;
  kind: 'cannon' | 'mortar' | 'smoke' | 'flash' | 'bazooka';
  vx: number;
  vy: number;
  vz: number;
  life: number;
};

export type OnlineSmoke = Point3 & { id: number; life: number; radius: number };
export type OnlineBuilding = {
  id: number;
  health: number;
  maxHealth: number;
  destroyed: boolean;
  breaches: BuildingBreach[];
};

export type OnlineEvent = Point3 & {
  id: number;
  kind: 'shot' | 'blast' | 'impact' | 'hurt' | 'smoke' | 'flash' | 'breach' | 'round';
  owner?: PlayerId;
  player?: PlayerId;
  weapon?: OnlineProjectile['kind'] | InfantryWeapon;
  end?: Point3;
  headshot?: boolean;
  suppressed?: boolean;
  /** Living rivals caught at detonation. Never send their positions as hit feedback. */
  affected?: number;
};

export type OnlineSnapshot = {
  v: 1;
  code: string;
  arenaId: ArenaId;
  squad?: boolean;
  operation?: boolean;
  hunters?: PlayerId[];
  guardSight?: boolean;
  alarm?: number;
  drones?: SurveillanceDrone[];
  lastDroneDownAt?: number;
  searchUntil?: number;
  huntReport?: XzPoint & { time: number };
  alarmFlashUsed?: boolean;
  squadFlashCooldown?: number;
  stealthBonus?: number;
  escapedAt?: number;
  carrying?: PlayerId;
  cars?: StreetCar[];
  /** Present only in a local duel. Human rooms never receive an AI role. */
  duelRole?: typeof DELHI_SQUAD[number]['role'];
  duelSearch?: XzPoint & { radius: number };
  escortDownAt?: number;
  nextRival?: string;
  /** Evolve progress is independent of round, which identifies each attempt. */
  generation?: number;
  retries?: number;
  squadHunter?: PlayerId;
  /** Solo infantry only. Aptitudes for the current generation's roster. */
  ambushSkills?: Partial<Record<PlayerId, number>>;
  squadPower?: number;
  mutationPercent?: number;
  infantry?: boolean;
  squadLeader?: { name: string; hits: number; seconds: number };
  phase: OnlinePhase;
  tick: number;
  time: number;
  round: number;
  countdown: number;
  winner: PlayerId | null;
  players: OnlinePlayer[];
  projectiles: OnlineProjectile[];
  smokes: OnlineSmoke[];
  /** All contacts are sampled on one simulation tick. */
  radar?: { time: number; p1: XzPoint; p2: XzPoint } & Partial<Record<PlayerId, XzPoint>>;
  /** Delhi wire snapshots only include changed buildings, keyed by id. */
  buildings: OnlineBuilding[];
  events: OnlineEvent[];
  reason?: string;
};

export type ClientMessage =
  | { type: 'join'; code?: string; name: string; arenaId?: ArenaId; token?: string; supportsInfantry?: boolean }
  | { type: 'input'; input: OnlineInput }
  | { type: 'ready'; ready: boolean }
  | { type: 'rematch' }
  | { type: 'ping'; sentAt: number }
  | { type: 'leave' };

export type ServerMessage =
  | { type: 'welcome'; playerId: PlayerId; token: string; snapshot: OnlineSnapshot; inviteRemainingMs?: number }
  | { type: 'state'; snapshot: OnlineSnapshot }
  | { type: 'pong'; sentAt: number }
  | { type: 'error'; code: string; message: string };

export function emptyOnlineInput(seq = 0): OnlineInput {
  return {
    seq, moveX: 0, moveZ: 0, yaw: 0, pitch: 0, fire: false,
    weapon: 'cannon', smoke: false, flash: false,
  };
}

export function cleanPlayerName(value: unknown) {
  if (typeof value !== 'string') return 'Commander';
  return Array.from(value).filter(character => {
    const code = character.charCodeAt(0);
    return code >= 32 && code !== 127 && character !== '<' && character !== '>';
  }).join('').trim().slice(0, 20) || 'Commander';
}

export function normalizeRoomCode(value: string) {
  return value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}
