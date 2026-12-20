import type { OnlineInput, OnlinePlayer, OnlineSnapshot, Point3 } from './protocol';

/** Bots plan with the same budget the simulation enforces at launch time. */
export function canSquadFlash(state: OnlineSnapshot) {
  if (!state.operation || !state.squad) return true;
  const player = state.players[0];
  return !player.blind && !player.flashImmunity && !state.squadFlashCooldown
    && !((state.alarm || state.drone) && state.alarmFlashUsed)
    && !state.projectiles.some(p => p.kind === 'flash' && p.owner !== 'p1');
}

export function reserveSquadFlash(state: OnlineSnapshot) {
  if (!state.operation || !state.squad) return true;
  if (!canSquadFlash(state)) return false;
  state.squadFlashCooldown = 10;
  if (state.alarm || state.drone) state.alarmFlashUsed = true;
  return true;
}

export function advanceSquadFlash(state: OnlineSnapshot, dt: number) {
  const countdown = (remaining: number) => remaining < dt + 1e-7 ? 0 : remaining - dt;
  if (state.squadFlashCooldown) state.squadFlashCooldown = countdown(state.squadFlashCooldown);
  const player = state.players[0];
  // Called before this tick's blind timer advances: all eight protected
  // seconds are available after vision returns, including on a direct hit.
  if (player.flashImmunity && !player.blind) player.flashImmunity = countdown(player.flashImmunity);
  if (player.blind && player.blind < dt + 1e-7) player.blind = 0;
}

export function flashPlayer(player: OnlinePlayer, blast: Point3) {
  const forward = (player.x - blast.x) * Math.sin(player.yaw) + (player.z - blast.z) * Math.cos(player.yaw);
  player.blind = forward < -1e-6 ? 0.3 : 1.5;
  player.flashImmunity = 8;
}

/** Only disturb the shot. Never jerk the camera or mutate held controls. */
export function blindFire(input: OnlineInput, tick: number, blind: number) {
  const phase = tick * 2.39996;
  const spread = Math.min(1, blind / 0.4) * 0.075;
  return { ...input, yaw: input.yaw + Math.cos(phase) * spread, pitch: input.pitch + Math.sin(phase) * spread };
}
