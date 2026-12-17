import { delhiWalls } from '../game/delhi';
import { segmentObstacleIntersection, type XzPoint } from '../game/physics';
import { eyeHeight } from './infantry';
import type { OnlineBuilding, OnlinePlayer, OnlineProjectile } from './protocol';

export const PROJECTILE_GRAVITY = 22;
const minRange = 5, maxRange = 29;

export function validThrowDistance(range?: number): range is number {
  return range !== undefined && range >= minRange && range <= maxRange;
}

// Input supplies a bearing and distance, never a live target. Pick the time
// aloft so that speed and arc vary with range but the warning remains useful.
function flightTime(range: number) {
  return 1.4 + 0.4 * (range - minRange) / (maxRange - minRange);
}

export function grenadeLaunch(from: OnlinePlayer, yaw: number, range: number) {
  const t = flightTime(range);
  const y = from.y + eyeHeight(from);
  return {
    x: from.x, y, z: from.z, life: t,
    vx: -Math.sin(yaw) * range / t, vz: -Math.cos(yaw) * range / t,
    vy: PROJECTILE_GRAVITY * t / 2 - y / t,
  };
}

/** Only aimed squad throws use this high arc. Rifle visibility is not a
 * substitute: a throw can crest a shop wall but not a tall building. */
export function grenadeCanReach(from: OnlinePlayer, to: XzPoint, buildings: readonly OnlineBuilding[]) {
  const range = Math.hypot(to.x - from.x, to.z - from.z);
  if (!validThrowDistance(range)) return false;
  const y = from.y + eyeHeight(from);
  const rise = PROJECTILE_GRAVITY * flightTime(range) ** 2 / 2;
  const height = (fraction: number) => (y + rise * fraction) * (1 - fraction);
  for (const wall of delhiWalls(buildings, true)) {
    const span = segmentObstacleIntersection(from, to, wall);
    // A concave arc is lowest at one of the two edges. Leave a little
    // clearance for integration over straight segments at 30 Hz.
    if (span && Math.min(height(span.near), height(span.far)) <= wall.height + 0.05) return false;
  }
  return true;
}

// Warn before the closest incoming flash clears the wall.
export function incomingFlashSeconds(projectiles: readonly OnlineProjectile[], self: OnlinePlayer) {
  let seconds: number | undefined;
  for (const p of projectiles) {
    if (p.owner === self.id || p.kind !== 'flash') continue;
    const flight = (p.vy + Math.sqrt(p.vy ** 2 + 2 * PROJECTILE_GRAVITY * p.y)) / PROJECTILE_GRAVITY;
    const distance = Math.hypot(p.x + p.vx * flight - self.x, p.z + p.vz * flight - self.z);
    if (distance <= 18 && (seconds === undefined || flight < seconds)) seconds = flight;
  }
  return seconds;
}
