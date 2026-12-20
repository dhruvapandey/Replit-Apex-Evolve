import type { Ray } from 'three';
import { CANNON_MIN_PITCH, CANNON_MAX_PITCH, clampCannonPitch } from '../game/cannon';
import { delhiWalls } from '../game/delhi';
import { hideoutRoofHit } from '../game/delhiHideouts';
import type { OnlineBuilding, OnlinePlayer, Point3 } from './protocol';
import { droneIntersection, soldierIntersection, tankIntersection, wallIntersection } from './simulation';

export const CLASSIC_FOV = 58;
export const CHASE_FOV = 61;
export const CHASE_RETICLE_Y = 0;
export const CHASE_DISTANCE = 8.8;
export const CHASE_PIVOT = 1.65;
export const INFANTRY_FOV = 68;
export const ADS_ZOOM = 1.8;

// Keep angular motion independent of rendering cadence. Match the sensitivity
// change to the optic's magnification so small corrections feel consistent.
export function infantryLook(yaw: number, pitch: number, dx: number, dy: number,
  sensitivity: number, zoom: number) {
  return mouseLook(yaw, pitch, dx, dy, sensitivity / zoom, false, false);
}

// Over-the-shoulder shots still originate at eye level. Converge at the
// nearest visible surface instead of firing parallel to the camera ray.
export function shoulderAim(ray: Ray, eye: Point3, buildings: readonly OnlineBuilding[],
  players: readonly OnlinePlayer[], local: OnlinePlayer['id'], hideouts = false, drones: readonly Point3[] = []) {
  const from = ray.origin;
  const to = ray.at(400, from.clone());
  let end = to.y < 0 ? from.y / (from.y - to.y) : 1;
  if (hideouts) end = Math.min(end, hideoutRoofHit(from, to, buildings)?.t ?? 1);
  for (const wall of delhiWalls(buildings, hideouts)) {
    const t = wallIntersection(from, to, wall, wall.id < 0 ? undefined : buildings.find(b => b.id === wall.id));
    if (t !== null) end = Math.min(end, t);
  }
  for (const player of players) {
    if (player.id === local || player.lives <= 0) continue;
    const hit = soldierIntersection(from, to, player);
    if (hit) end = Math.min(end, hit.t);
  }
  for (const drone of drones) end = Math.min(end, droneIntersection(from, to, drone) ?? 1);
  const target = to.lerpVectors(from, to, end);
  const dx = target.x - eye.x, dz = target.z - eye.z;
  if (dx * ray.direction.x + dz * ray.direction.z < 0.001) {
    return { yaw: Math.atan2(-ray.direction.x, -ray.direction.z), pitch: Math.asin(ray.direction.y) };
  }
  return { yaw: Math.atan2(-dx, -dz), pitch: clampCannonPitch(Math.atan2(target.y - eye.y, Math.hypot(dx, dz))) };
}

// Keep the horizon just above centre. Only lift the boom for a deliberate
// downward look, so ordinary corrections don't crane the camera overhead.
export function chaseAngles(look: number) {
  return {
    boom: 0.18 + Math.min(0.46, Math.max(0, -look - 0.045)),
    tilt: look - 0.035,
  };
}
const chaseScale = Math.tan(CHASE_FOV * Math.PI / 360) / Math.tan(CLASSIC_FOV * Math.PI / 360);

export function mouseLook(yaw: number, pitch: number, dx: number, dy: number,
  sensitivity: number, chase: boolean, mortar: boolean) {
  // A coalesced mouse report represents the entire flick, not one frame's
  // worth of motion. Apply all of it immediately, just like classic POV.
  const gain = sensitivity * (chase ? chaseScale : 1);
  return {
    yaw: yaw - dx * 0.0024 * gain,
    pitch: Math.max(mortar ? 0 : CANNON_MIN_PITCH,
      Math.min(CANNON_MAX_PITCH - 0.012, pitch - dy * 0.0019 * gain)),
  };
}

export function edgePan(x: number) {
  const edge = Math.min(1, Math.max(0, (Math.abs(x) - 0.76) / 0.24));
  return Math.sign(x) * edge * edge * 2.35;
}

// The camera sits above and behind the player's game piece. Resolve the
// point under the sight instead of moving the sight as geometry passes it.
export function chasePointer(ray: Ray, player: Point3, buildings: readonly OnlineBuilding[],
  rivals: readonly Point3[], drones: readonly Point3[] = []) {
  const from = ray.origin;
  const to = ray.at(240, from.clone());
  let end = to.y < 0 ? from.y / (from.y - to.y) : 1;
  for (const wall of delhiWalls(buildings)) {
    const t = wallIntersection(from, to, wall, buildings.find(b => b.id === wall.id));
    if (t !== null) end = Math.min(end, t);
  }
  for (const rival of rivals) {
    const t = tankIntersection(from, to, rival);
    if (t !== null) end = Math.min(end, t);
  }
  for (const drone of drones) end = Math.min(end, droneIntersection(from, to, drone) ?? 1);
  const target = to.lerpVectors(from, to, end);
  const dx = target.x - player.x;
  const dz = target.z - player.z;
  // A cursor directly over the local hull must not flip aim by 180 degrees.
  if (dx * ray.direction.x + dz * ray.direction.z < 0.01) {
    return {yaw: Math.atan2(-ray.direction.x, -ray.direction.z), pitch: CANNON_MIN_PITCH};
  }
  return { yaw: Math.atan2(-dx, -dz),
    pitch: clampCannonPitch(Math.atan2(target.y - player.y - 1.12, Math.hypot(dx, dz))) };
}
