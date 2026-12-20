import { delhiWalls } from '../game/delhi';
import { HIDEOUT_ROOF, intactHideouts } from '../game/delhiHideouts';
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

export function grenadeLaunch(from: OnlinePlayer, yaw: number, range: number, buildings: readonly OnlineBuilding[]) {
  const to = { x: from.x - Math.sin(yaw) * range, z: from.z - Math.cos(yaw) * range };
  const t = clearFlightTime(from, to, buildings) ?? flightTime(range);
  const y = from.y + eyeHeight(from);
  return {
    x: from.x, y, z: from.z, life: t,
    vx: -Math.sin(yaw) * range / t, vz: -Math.cos(yaw) * range / t,
    vy: PROJECTILE_GRAVITY * t / 2 - y / t,
  };
}

/** A high lob can clear masonry, but must pass through an actual opening.
 * When a doorway is open, also try a lower arc under the lintel. */
function clearFlightTime(from: OnlinePlayer, to: XzPoint, buildings: readonly OnlineBuilding[]) {
  const range = Math.hypot(to.x - from.x, to.z - from.z);
  if (!validThrowDistance(range)) return;
  const y = from.y + eyeHeight(from);
  const walls = delhiWalls(buildings, true);
  const sites = intactHideouts(buildings);
  for (const time of [flightTime(range), 1.15, 0.85]) {
    const rise = PROJECTILE_GRAVITY * time ** 2 / 2;
    const height = (fraction: number) => (y + rise * fraction) * (1 - fraction);
    // A concave arc is lowest at an edge and highest at the clipped apex.
    // Allow a little clearance for straight segment integration at 30 Hz.
    if (walls.some(wall => {
      const span = segmentObstacleIntersection(from, to, wall);
      return span && Math.min(height(span.near), height(span.far)) <= wall.height + 0.05;
    })) continue;
    if (sites.some(site => site.roofPanels.some(panel => {
      const span = segmentObstacleIntersection(from, to, panel);
      if (!span) return false;
      const peak = Math.max(span.near, Math.min(span.far, (rise - y) / (2 * rise)));
      return Math.min(height(span.near), height(span.far)) <= HIDEOUT_ROOF.top + 0.05
        && height(peak) >= HIDEOUT_ROOF.bottom - 0.05;
    }))) continue;
    return time;
  }
}

export function grenadeCanReach(from: OnlinePlayer, to: XzPoint, buildings: readonly OnlineBuilding[]) {
  return clearFlightTime(from, to, buildings) !== undefined;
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
