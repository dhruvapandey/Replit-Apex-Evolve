import { cannonDirectionForAngles } from '../game/cannon';
import type { InfantryState, InfantryWeapon, OnlineInput, OnlinePlayer, Point3 } from './protocol';

export const INFANTRY = {
  rifle: { capacity: 30, reload: 2.15, interval: 0.1, damage: 34, head: 100 },
  pistol: { capacity: 15, reload: 1.45, interval: 0.2, damage: 25, head: 70 },
  walk: 6.2, sprint: 9.5, crouch: 2.7, ads: 3.7, radius: 0.38,
} as const;

export function newInfantry(): InfantryState {
  return {
    rifle: INFANTRY.rifle.capacity, pistol: INFANTRY.pistol.capacity,
    reload: 0, crouch: false, ads: false, vy: 0, bloom: 0,
  };
}

export function isFirearm(weapon: unknown): weapon is InfantryWeapon {
  return weapon === 'rifle' || weapon === 'pistol';
}

export function eyeHeight(player: OnlinePlayer) {
  return player.infantry?.crouch ? 1.1 : 1.65;
}

export function infantrySpeed(input: OnlineInput) {
  if (input.crouch) return INFANTRY.crouch;
  if (input.ads) return INFANTRY.ads;
  return input.sprint && !input.fire ? INFANTRY.sprint : INFANTRY.walk;
}

/** Prediction and authority both advance one ballistic jump. No repeated impulses in mid-air. */
export function infantryStep(player: OnlinePlayer, dt: number, jump: boolean) {
  const kit = player.infantry;
  if (!kit) return;
  if (jump && player.y === 0 && !kit.crouch) kit.vy = 6.4;
  player.y = Math.max(0, player.y + (kit.vy - 11 * dt) * dt);
  kit.vy = player.y === 0 ? 0 : kit.vy - 22 * dt;
}

/** One cooldown across both weapons. Switching cancels a reload without awarding rounds. */
export function advanceFirearm(kit: InfantryState, weapon: InfantryWeapon, reload: boolean, dt: number) {
  kit.bloom = Math.max(0, kit.bloom - dt * 1.65);
  const spec = INFANTRY[weapon];
  if (kit.reload > 0) {
    kit.reload = Math.max(0, kit.reload - dt);
    if (!kit.reload) kit[weapon] = spec.capacity;
  } else if ((reload || !kit[weapon]) && kit[weapon] < spec.capacity) {
    kit.reload = spec.reload;
  }
  if (kit.reload > 0) kit.ads = false;
}

/** A settled first shot follows the reticle. Longer bursts climb and drift.
 * The pattern depends only on authority state; players never send a hit result. */
export function fireRay(player: OnlinePlayer, kit: InfantryState, weapon: InfantryWeapon, input: OnlineInput) {
  const sway = kit.bloom * (kit.ads ? 0.006 : 0.018) * (kit.crouch ? 0.65 : 1);
  const phase = kit[weapon] * 2.4;
  const direction = cannonDirectionForAngles(input.yaw + Math.sin(phase) * sway,
    input.pitch + (0.62 + 0.45 * Math.cos(phase)) * sway);
  kit.bloom = Math.min(1, kit.bloom + (weapon === 'rifle' ? 0.33 : 0.39));
  kit[weapon]--;
  player.cannonCooldown = INFANTRY[weapon].interval;
  const from = { x: player.x, y: player.y + eyeHeight(player), z: player.z };
  const to: Point3 = {
    x: from.x + direction.x * 510, y: from.y + direction.y * 510, z: from.z + direction.z * 510,
  };
  return { from, to };
}
