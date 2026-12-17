import { describe, expect, it } from 'vitest';
import { ARENA_CONFIGS, type ArenaId } from '../game/arenas';
import { createRampOverpass } from '../game/ramps';
import { emptyOnlineInput, type OnlineInput, type OnlineProjectile, type PlayerId } from './protocol';
import { normalizeOnlineInput, OnlineSimulation, predictOnlineMovement } from './simulation';

const TICK = 1 / 30;
function match(arenaId: ArenaId = 'city-island') {
  const simulation = new OnlineSimulation('ABC123', arenaId);
  simulation.join('p1', 'Alpha');
  simulation.join('p2', 'Bravo');
  simulation.setReady('p1', true);
  simulation.setReady('p2', true);
  simulation.step(3);
  expect(simulation.state.phase).toBe('playing');
  return simulation;
}
function advance(simulation: OnlineSimulation, seconds: number, controls: Partial<Record<PlayerId, Partial<OnlineInput>>> = {}) {
  let remaining = seconds;
  while (remaining > 1e-7) {
    for (const player of simulation.state.players) {
      simulation.setInput(player.id, {
        ...emptyOnlineInput(player.ack + 1), yaw: player.yaw, pitch: player.pitch,
        weapon: player.weapon, ...controls[player.id],
      });
    }
    const dt = Math.min(TICK, remaining);
    simulation.step(dt);
    remaining -= dt;
  }
}
function projectile(simulation: OnlineSimulation, extra: Partial<OnlineProjectile>) {
  simulation.state.projectiles.push({
    id: 9000 + simulation.state.tick, owner: 'p1', kind: 'cannon',
    x: -47, y: 1.12, z: -30, vx: 0, vy: 0, vz: 300, life: 5, ...extra,
  });
}
function openTarget(simulation: OnlineSimulation, id: PlayerId = 'p2') {
  const target = simulation.state.players.find((p) => p.id === id)!;
  projectile(simulation, {
    owner: id === 'p1' ? 'p2' : 'p1', x: target.x - 2.2,
    y: target.y + 1.12, z: target.z, vx: 45, vy: 0, vz: 0,
  });
}

describe('authoritative Online 1x1 deployment and lifecycle', () => {
  it('requires two connected ready players and a complete three-second countdown', () => {
    const simulation = new OnlineSimulation('DUEL01');
    simulation.join('p1', 'Alpha');
    simulation.setReady('p1', true);
    simulation.step(10);
    expect(simulation.state.phase).toBe('waiting');
    simulation.join('p2', 'Bravo');
    simulation.step(1);
    expect(simulation.state.phase).toBe('waiting');
    simulation.setReady('p2', true);
    expect(simulation.state.countdown).toBe(3);
    simulation.setInput('p1', { ...emptyOnlineInput(0), fire: true, moveX: 1 });
    const before = simulation.snapshot();
    simulation.step(2.9);
    expect(simulation.state.phase).toBe('countdown');
    expect(simulation.state.players[0].x).toBe(before.players[0].x);
    expect(simulation.state.events.filter((e) => e.kind === 'shot')).toHaveLength(0);
    simulation.step(0.1);
    expect(simulation.state.phase).toBe('playing');
    simulation.step(TICK);
    expect(simulation.state.events.filter((e) => e.kind === 'shot')).toHaveLength(0);
  });

  it('never advances projectiles or damage before deployment, or while paused', () => {
    const simulation = new OnlineSimulation('WAIT01');
    simulation.join('p1', 'Alpha'); simulation.join('p2', 'Bravo');
    openTarget(simulation);
    simulation.step(2);
    expect(simulation.state.players[1].lives).toBe(5);
    expect(simulation.state.projectiles[0].life).toBe(5);
    simulation.setReady('p1', true); simulation.setReady('p2', true);
    simulation.step(2);
    expect(simulation.state.players[1].lives).toBe(5);
    simulation.setConnected('p2', false);
    expect(simulation.state.phase).toBe('paused');
  });

  it('pauses immediately on disconnect and resumes the same round only after both ready again', () => {
    const simulation = match();
    advance(simulation, 0.1, { p1: { moveX: 1 } });
    const x = simulation.state.players[0].x;
    simulation.state.players[0].lives = 3;
    simulation.setConnected('p2', false);
    expect(simulation.state.phase).toBe('paused');
    expect(simulation.state.players.every((p) => !p.ready)).toBe(true);
    simulation.step(4);
    expect(simulation.state.players[0].x).toBe(x);
    simulation.setReady('p1', true);
    simulation.setConnected('p2', true);
    expect(simulation.state.phase).toBe('paused');
    simulation.setReady('p2', true);
    expect(simulation.state.phase).toBe('countdown');
    simulation.step(3);
    expect(simulation.state.phase).toBe('playing');
    simulation.step(TICK);
    expect(simulation.state.players[0].x).toBe(x);
    expect(simulation.state.players[0].lives).toBe(3);
    expect(simulation.state.round).toBe(1);
  });

  it('only ends at zero lives and resets equal stocks, ammo and cover after both rematch', () => {
    const simulation = match();
    simulation.state.players[0].lives = 1;
    advance(simulation, 5);
    expect(simulation.state.phase).toBe('playing');
    openTarget(simulation, 'p1');
    simulation.step(TICK);
    expect(simulation.state.phase).toBe('finished');
    expect(simulation.state.winner).toBe('p2');
    simulation.state.buildings[0].health = 2;
    simulation.state.players[1].smoke = 0;
    simulation.requestRematch('p1');
    expect(simulation.state.phase).toBe('finished');
    simulation.requestRematch('p2');
    expect(simulation.state.phase).toBe('countdown');
    expect(simulation.state.round).toBe(2);
    expect(simulation.state.winner).toBeNull();
    for (const player of simulation.state.players) {
      expect(player.lives).toBe(5); expect(player.smoke).toBe(2);
      expect(player.flash).toBe(2); expect(player.mortarAmmo).toBe(3);
      expect(player.invulnerable).toBe(0);
    }
    expect(simulation.state.buildings[0].health).toBe(simulation.state.buildings[0].maxHealth);
    expect(simulation.state.players[0].x).toBe(-simulation.state.players[1].x);
    expect(simulation.state.players[0].z).toBe(-simulation.state.players[1].z);
  });

  it('lets the room authority end a disconnected game without accepting a client winner', () => {
    const simulation = match();
    simulation.setConnected('p2', false);
    simulation.forfeit('p2', 'Reconnect timeout');
    expect(simulation.state.phase).toBe('finished');
    expect(simulation.state.winner).toBe('p1');
    expect(simulation.state.reason).toBe('Reconnect timeout');
  });
});

describe('network input validation and deterministic authority', () => {
  it('rejects invalid, unbounded and nonfinite controls and normalizes diagonal speed', () => {
    const valid = emptyOnlineInput(1);
    for (const invalid of [null, [], {}, { ...valid, seq: -1 }, { ...valid, seq: 2 ** 32 },
      { ...valid, seq: 0.5 }, { ...valid, moveX: 1.1 }, { ...valid, moveZ: Infinity },
      { ...valid, yaw: NaN }, { ...valid, yaw: 1e9 }, { ...valid, pitch: Infinity },
      { ...valid, fire: 'yes' }, { ...valid, weapon: 'laser' }, { ...valid, smoke: 1 },
      { ...valid, aimDistance: 140.5 }, { ...valid, aimDistance: -1 },
    ]) expect(normalizeOnlineInput(invalid)).toBeNull();
    const normalized = normalizeOnlineInput({ ...valid, moveX: 1, moveZ: 1, yaw: Math.PI * 4, pitch: Math.PI });
    expect(normalized).not.toBeNull();
    expect(Math.hypot(normalized!.moveX, normalized!.moveZ)).toBeCloseTo(1);
    expect(normalized!.yaw).toBeCloseTo(0);
    expect(normalized!.pitch).toBe(Math.PI / 2);
  });

  it('rejects reordered/replayed packets and never applies client-supplied positions', () => {
    const simulation = match();
    const original = simulation.state.players[0].x;
    expect(simulation.setInput('p1', { ...emptyOnlineInput(10), moveX: 1, x: 9999, y: 9999, z: 9999 })).toBe(true);
    expect(simulation.setInput('p1', { ...emptyOnlineInput(10), moveX: -1 })).toBe(false);
    expect(simulation.setInput('p1', { ...emptyOnlineInput(9), moveX: -1 })).toBe(false);
    simulation.step(TICK);
    expect(simulation.state.players[0].x).toBeCloseTo(original + 11 / 30);
    expect(simulation.state.players[0].ack).toBe(10);
    simulation.setConnected('p1', false);
    expect(simulation.setInput('p1', emptyOnlineInput(11))).toBe(false);
  });

  it('neutralizes stale movement/fire within 0.3 seconds and never repeats grenade edges', () => {
    const simulation = match();
    const original = simulation.state.players[0].x;
    simulation.setInput('p1', { ...emptyOnlineInput(0), moveX: 1, fire: true, smoke: true });
    simulation.step(2);
    const after = simulation.state.players[0].x;
    expect(after - original).toBeLessThanOrEqual(3.3 + 1e-6);
    expect(simulation.state.players[0].smoke).toBe(1);
    expect(simulation.state.events.filter((e) => e.kind === 'shot' && e.weapon === 'cannon')).toHaveLength(1);
    simulation.step(2);
    expect(simulation.state.players[0].x).toBe(after);
  });

  it('preserves one quick fire edge and its original weapon/aim when release arrives before a tick', () => {
    const simulation = match();
    simulation.setInput('p1', { ...emptyOnlineInput(1), fire: true, yaw: -Math.PI / 2 });
    simulation.setInput('p1', { ...emptyOnlineInput(2), weapon: 'mortar', yaw: 0 });
    simulation.step(TICK);
    expect(simulation.state.events.filter((event) => event.kind === 'shot')).toHaveLength(1);
    expect(simulation.state.events.find((event) => event.kind === 'shot')?.weapon).toBe('cannon');
    expect(simulation.state.projectiles[0].vx).toBeGreaterThan(0);
    expect(simulation.state.projectiles[0].vz).toBeCloseTo(0);
    expect(simulation.state.players[0].mortarAmmo).toBe(3);
    simulation.step(0.6);
    expect(simulation.state.events.filter((event) => event.kind === 'shot')).toHaveLength(1);
  });

  it('preserves smoke and flash taps between ticks without repeating held or released edges', () => {
    const simulation = match();
    simulation.setInput('p1', { ...emptyOnlineInput(1), smoke: true, flash: true });
    simulation.setInput('p1', emptyOnlineInput(2));
    simulation.step(TICK);
    expect(simulation.state.players[0].smoke).toBe(1);
    expect(simulation.state.players[0].flash).toBe(1);
    expect(simulation.state.events.filter((event) => event.kind === 'shot' && event.weapon === 'smoke')).toHaveLength(1);
    expect(simulation.state.events.filter((event) => event.kind === 'shot' && event.weapon === 'flash')).toHaveLength(1);
    simulation.step(0.5);
    expect(simulation.state.players[0].smoke).toBe(1);
    expect(simulation.state.players[0].flash).toBe(1);
    simulation.setInput('p1', { ...emptyOnlineInput(3), smoke: true, flash: true });
    advance(simulation, 0.2, { p1: { smoke: true, flash: true } });
    expect(simulation.state.players[0].smoke).toBe(0);
    expect(simulation.state.players[0].flash).toBe(0);
    expect(simulation.state.events.filter((event) => event.kind === 'shot' && event.weapon === 'smoke')).toHaveLength(2);
    expect(simulation.state.events.filter((event) => event.kind === 'shot' && event.weapon === 'flash')).toHaveLength(2);
  });

  it('coalesces action floods into one tick and never queues a cooldown bypass or replay', () => {
    const simulation = match();
    for (let seq = 1; seq <= 20; seq++) simulation.setInput('p1', {
      ...emptyOnlineInput(seq), fire: seq % 2 === 1, smoke: seq % 2 === 1, flash: seq % 2 === 1,
    });
    simulation.step(TICK);
    expect(simulation.state.events.filter((event) => event.kind === 'shot' && event.weapon === 'cannon')).toHaveLength(1);
    expect(simulation.state.players[0].smoke).toBe(1);
    expect(simulation.state.players[0].flash).toBe(1);
    expect(simulation.setInput('p1', { ...emptyOnlineInput(19), fire: true, smoke: true, flash: true })).toBe(false);
    simulation.setInput('p1', { ...emptyOnlineInput(21), fire: true });
    simulation.setInput('p1', emptyOnlineInput(22));
    simulation.step(TICK);
    advance(simulation, 0.5);
    expect(simulation.state.events.filter((event) => event.kind === 'shot' && event.weapon === 'cannon')).toHaveLength(1);
    expect(simulation.state.players[0].smoke).toBe(1);
    expect(simulation.state.players[0].flash).toBe(1);
    simulation.setInput('p1', { ...emptyOnlineInput(simulation.state.players[0].ack + 1), fire: true });
    simulation.setInput('p1', emptyOnlineInput(simulation.state.players[0].ack + 1));
    simulation.step(TICK);
    expect(simulation.state.events.filter((event) => event.kind === 'shot' && event.weapon === 'cannon')).toHaveLength(2);
  });

  it('charges one mortar shell for a coalesced tap and discards blind-time actions rather than deferring them', () => {
    const mortar = match();
    for (let seq = 1; seq <= 10; seq++) mortar.setInput('p1', {
      ...emptyOnlineInput(seq), weapon: 'mortar', fire: seq % 2 === 1, pitch: Math.PI / 4,
    });
    mortar.step(TICK);
    expect(mortar.state.players[0].mortarAmmo).toBe(2);
    expect(mortar.state.events.filter((event) => event.kind === 'shot' && event.weapon === 'mortar')).toHaveLength(1);
    mortar.setInput('p1', { ...emptyOnlineInput(11), weapon: 'mortar', fire: true });
    mortar.setInput('p1', { ...emptyOnlineInput(12), weapon: 'mortar' });
    mortar.step(TICK);
    advance(mortar, 0.5);
    expect(mortar.state.players[0].mortarAmmo).toBe(2);

    const blinded = match();
    blinded.state.players[0].blind = 0.2;
    blinded.setInput('p1', { ...emptyOnlineInput(1), fire: true, smoke: true, flash: true });
    blinded.setInput('p1', emptyOnlineInput(2));
    blinded.step(0.5);
    expect(blinded.state.events.filter((event) => event.kind === 'shot')).toHaveLength(0);
    expect(blinded.state.players[0].smoke).toBe(2);
    expect(blinded.state.players[0].flash).toBe(2);
  });

  it('is deterministic across equivalent elapsed chunks and snapshots cannot mutate authority', () => {
    const a = match(); const b = match();
    for (const simulation of [a, b]) simulation.setInput('p1', { ...emptyOnlineInput(0), moveX: 0.4 });
    a.step(0.3);
    for (let i = 0; i < 9; i += 1) b.step(TICK);
    expect(a.snapshot()).toEqual(b.snapshot());
    const snapshot = a.snapshot();
    snapshot.players[0].lives = 0;
    snapshot.buildings[0].breaches.push({ axis: 'x', center: { x: 0, y: 0, z: 0 } });
    expect(a.state.players[0].lives).toBe(5);
    expect(a.state.buildings[0].breaches).toHaveLength(0);
  });
});

describe('equal-power weapons and swept collisions', () => {
  it('gives both sides identical cannon damage and enforces the shared cooldown', () => {
    const simulation = match();
    openTarget(simulation, 'p1'); openTarget(simulation, 'p2');
    simulation.step(TICK);
    expect(simulation.state.players.map((p) => p.lives)).toEqual([4, 4]);
    advance(simulation, 0.9, { p1: { fire: true }, p2: { fire: true } });
    for (const id of ['p1', 'p2']) {
      expect(simulation.state.events.filter((e) => e.kind === 'shot' && e.owner === id && e.weapon === 'cannon')).toHaveLength(3);
    }
  });

  it('fires a held three-shell mortar burst at 0.22s intervals and regenerates one shell every six seconds', () => {
    const simulation = match();
    advance(simulation, 0.7, { p1: { weapon: 'mortar', fire: true, pitch: Math.PI / 4 } });
    expect(simulation.state.players[0].mortarAmmo).toBe(0);
    expect(simulation.state.events.filter((e) => e.kind === 'shot' && e.weapon === 'mortar')).toHaveLength(3);
    advance(simulation, 5.4);
    expect(simulation.state.players[0].mortarAmmo).toBe(1);
    advance(simulation, 6);
    expect(simulation.state.players[0].mortarAmmo).toBe(2);
  });

  it('uses physical angle/gravity for mortar launch and bounds maximum horizontal reach', () => {
    const simulation = match();
    advance(simulation, TICK, { p1: { weapon: 'mortar', fire: true, yaw: -Math.PI / 2, pitch: Math.PI / 4 } });
    const shell = simulation.state.projectiles[0];
    expect(shell.kind).toBe('mortar');
    expect(shell.vx).toBeCloseTo(shell.vy + 22 / 30);
    const remainingTime = (shell.vy + Math.sqrt(shell.vy ** 2 + 2 * 22 * shell.y)) / 22;
    const landingX = shell.x + shell.vx * remainingTime;
    const distance = landingX - simulation.state.players[0].x;
    expect(distance).toBeGreaterThan(140);
    expect(distance).toBeLessThanOrEqual(140.4);
    const other = match();
    advance(other, TICK, { p1: { weapon: 'mortar', fire: true, yaw: -Math.PI / 2, pitch: Math.PI / 2, aimDistance: 20 } });
    const tactical = other.state.projectiles[0];
    expect(tactical.vx).toBeCloseTo(tactical.vy + 22 / 30);
    expect(tactical.vx).toBeLessThan(shell.vx);
  });

  it('deals two lives on a direct mortar collision but only one in splash range', () => {
    for (const direct of [true, false]) {
      const simulation = match();
      Object.assign(simulation.state.players[1], { x: -47, z: 31 });
      projectile(simulation, direct
        ? { kind: 'mortar', x: -50, y: 1.12, z: 31, vx: 150, vy: 0, vz: 0 }
        : { kind: 'mortar', x: -51, y: 0.1, z: 31, vx: 0, vy: -20, vz: 0 });
      simulation.step(TICK);
      expect(simulation.state.players[1].lives).toBe(direct ? 3 : 4);
    }
  });

  it('cannot tunnel through a wall or fire the muzzle through nearby cover', () => {
    const simulation = match('neon-bastion');
    Object.assign(simulation.state.players[0], { x: -47, y: 0, z: -28.1, yaw: Math.PI });
    Object.assign(simulation.state.players[1], { x: -47, y: 0, z: -21.8 });
    advance(simulation, TICK, { p1: { fire: true, yaw: Math.PI } });
    expect(simulation.state.buildings[2].health).toBe(11);
    expect(simulation.state.players[1].lives).toBe(5);
    expect(simulation.state.projectiles).toHaveLength(0);
    projectile(simulation, {});
    simulation.step(TICK);
    expect(simulation.state.buildings[2].health).toBe(10);
    expect(simulation.state.players[1].lives).toBe(5);
  });

  it('opens a registered breach after four focused hits and permits subsequent fire through it', () => {
    const simulation = match('neon-bastion');
    Object.assign(simulation.state.players[0], { x: -80, z: 20 });
    Object.assign(simulation.state.players[1], { x: -47, y: 0, z: -21.8 });
    for (let i = 0; i < 4; i += 1) { projectile(simulation, {}); simulation.step(TICK); }
    expect(simulation.state.buildings[2].breaches).toHaveLength(1);
    expect(simulation.state.buildings[2].health).toBe(8);
    expect(simulation.state.events.some((e) => e.kind === 'breach')).toBe(true);
    projectile(simulation, {}); simulation.step(TICK);
    expect(simulation.state.players[1].lives).toBe(4);
  });

  it('sweeps tank and ramp surfaces even when both endpoints miss the obstruction', () => {
    const simulation = match();
    Object.assign(simulation.state.players[1], { x: -47, z: 31 });
    projectile(simulation, { x: -55, z: 31, vx: 600, vz: 0 });
    simulation.step(TICK);
    expect(simulation.state.players[1].lives).toBe(4);
    const ramp = createRampOverpass(4, ARENA_CONFIGS['city-island'].cover[4]);
    projectile(simulation, { x: ramp.centerX - 15, y: 1, z: ramp.centerZ, vx: 600, vz: 0 });
    simulation.step(TICK);
    expect(simulation.state.projectiles).toHaveLength(0);
    expect(simulation.state.events.filter((e) => e.kind === 'impact')).toHaveLength(2);
  });

  it('cover shields mortar damage, five-second flash blindness, and smoke exposure', () => {
    for (const kind of ['mortar', 'flash', 'smoke'] as const) {
      for (const behind of [true, false]) {
        const simulation = match('neon-bastion');
        Object.assign(simulation.state.players[0], { x: -80, z: 20 });
        Object.assign(simulation.state.players[1], { x: -47, y: 0, z: behind ? -21.8 : -31 });
        projectile(simulation, { kind, x: -47, y: 0.1, z: -26.7, vx: 0, vy: -20, vz: 0 });
        simulation.step(TICK);
        const target = simulation.state.players[1];
        if (kind === 'mortar') expect(target.lives).toBe(behind ? 5 : 4);
        if (kind === 'flash') expect(target.blind).toBe(behind ? 0 : 5);
        if (kind === 'smoke') expect(target.smoked > 0).toBe(!behind);
      }
    }
  });

  it('caps transmitted combat event history at 64', () => {
    const simulation = match();
    advance(simulation, 20, { p1: { fire: true, yaw: 0, pitch: Math.PI / 2 } });
    expect(simulation.state.events).toHaveLength(64);
    expect(new Set(simulation.state.events.map((e) => e.id)).size).toBe(64);
  });
});

describe('shared authoritative movement and prediction', () => {
  it('blocks buildings, does not cross open water, and allows the actual central bridge', () => {
    const simulation = match();
    const player = { ...simulation.state.players[0], x: -78, z: -20 };
    const move = { ...emptyOnlineInput(), moveX: 1 };
    const wall = predictOnlineMovement(player, move, simulation.state.buildings, 'city-island', 2);
    expect(wall.x).toBeLessThanOrEqual(-76.45);
    const water = predictOnlineMovement({ ...player, x: -10, z: 10 }, move, simulation.state.buildings, 'city-island', 2);
    expect(water.x).toBeLessThanOrEqual(-9);
    const bridge = predictOnlineMovement({ ...player, x: -10, z: 0 }, move, simulation.state.buildings, 'city-island', 2);
    expect(bridge.x).toBeCloseTo(12);
  });

  it('enters a ramp only through its ends, climbs its roof, and cannot leave sideways', () => {
    const simulation = match();
    const ramp = createRampOverpass(4, ARENA_CONFIGS['city-island'].cover[4]);
    const player = { ...simulation.state.players[0], x: -63.2, z: -24 };
    const roof = predictOnlineMovement(player, { ...emptyOnlineInput(), moveX: 1 }, simulation.state.buildings, 'city-island', 1.5);
    expect(roof.rampIndex).toBe(4);
    expect(roof.y).toBeCloseTo(ramp.topHeight);
    const side = predictOnlineMovement({ ...player, x: -58, z: -28 }, { ...emptyOnlineInput(), moveZ: 1 }, simulation.state.buildings, 'city-island', 1);
    expect(side.rampIndex).toBeUndefined();
    expect(side.z).toBeLessThan(-26.6);
    const exit = predictOnlineMovement(roof, { ...emptyOnlineInput(), moveZ: 1 }, simulation.state.buildings, 'city-island', 1);
    expect(exit.z).toBeLessThanOrEqual(-21.4);
    expect(exit.y).toBeCloseTo(ramp.topHeight);
  });

  it('uses exactly the same movement as client prediction and prevents tanks overlapping', () => {
    const simulation = match();
    const input = { ...emptyOnlineInput(0), moveX: 0.5, moveZ: -0.5 };
    const predicted = predictOnlineMovement(simulation.state.players[0], input, simulation.state.buildings, 'city-island', TICK);
    simulation.setInput('p1', input);
    simulation.step(TICK);
    expect(simulation.state.players[0].x).toBe(predicted.x);
    expect(simulation.state.players[0].z).toBe(predicted.z);
    Object.assign(simulation.state.players[0], { x: -47, z: 31 });
    Object.assign(simulation.state.players[1], { x: -43.8, z: 31 });
    advance(simulation, TICK, { p1: { moveX: 1 }, p2: { moveX: -1 } });
    expect(simulation.state.players[1].x - simulation.state.players[0].x).toBeGreaterThanOrEqual(2.9);
  });
});
