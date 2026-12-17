import { describe, expect, it } from 'vitest';
import { DELHI_ARENA, DELHI_WATER, delhiWalls } from '../game/delhi';
import { tankPositionBlocked } from '../game/physics';
import { createDelhiBot } from './delhiBot';
import { delhiRoute, delhiVisible } from './delhiNavigation';
import { DELHI_SWEEP_SECONDS, emptyOnlineInput, ONLINE_TICK_RATE } from './protocol';
import { OnlineSimulation, predictOnlineMovement, TANK_RADIUS } from './simulation';

const tick = 1 / ONLINE_TICK_RATE;
function duel(code = 'ABC123') {
  const sim = new OnlineSimulation(code, 'delhi');
  for (const id of ['p1', 'p2'] as const) {
    sim.join(id, id);
    sim.setReady(id, true);
  }
  sim.step(3);
  return sim;
}

describe('Delhi street hunt', () => {
  it('samples both players on the same sweep and clears the trail on rematch', () => {
    const sim = duel();
    const first = sim.snapshot().radar!;
    expect(first.p1).toEqual({ x: -80, z: 136 });
    expect(first.p2).toEqual({ x: 80, z: -136 });
    sim.setInput('p1', { ...emptyOnlineInput(), moveZ: -1 });
    sim.setInput('p2', { ...emptyOnlineInput(), moveZ: 1 });
    sim.step(DELHI_SWEEP_SECONDS - tick);
    expect(sim.state.radar).toEqual(first);
    sim.step(tick);
    expect(sim.state.radar!.p1.z).toBeLessThan(first.p1.z);
    expect(sim.state.radar!.p2.z).toBeGreaterThan(first.p2.z);
    sim.forfeit('p2');
    sim.requestRematch('p1');
    sim.requestRematch('p2');
    expect(sim.state.radar).toBeUndefined();
    sim.step(3);
    expect(sim.state.radar!.p1).toEqual(first.p1);
  });

  it('supports all three crossings with no invisible seam or water shortcut', () => {
    const sim = duel();
    const moveEast = (z: number) => predictOnlineMovement(
      { ...sim.state.players[0], x: -25, z }, { ...emptyOnlineInput(), moveX: 1 }, [], 'delhi', 5,
    );
    for (const z of [-108, 0, 108]) expect(moveEast(z).x).toBeCloseTo(30);
    for (const z of [-54, 54, 99]) expect(moveEast(z).x).toBeLessThanOrEqual(-18 - TANK_RADIUS);
  });

  it('routes around buildings, snaps pins to roads and avoids water', () => {
    const [from, to] = duel().state.players;
    const walls = [...delhiWalls([]), ...DELHI_WATER];
    for (const goal of [to, { x: 0, z: 67 }, { x: -55, z: 27 }, { x: -150, z: -166 }]) {
      const path = delhiRoute(from, goal);
      expect(path.length).toBeGreaterThan(2);
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1], b = path[i];
        for (let t = 0; t <= 1; t += 0.01) {
          const at = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
          expect(tankPositionBlocked(at, walls)).toBe(false);
        }
      }
    }
  });

  it('keeps pristine blocks out of wire snapshots and updates sight and routes on destruction', () => {
    const sim = duel();
    expect(sim.snapshot().buildings).toEqual([]);
    const [x, z, width] = DELHI_ARENA.cover[0];
    const from = { x: x - width / 2 - 5, z }, to = { x: x + width / 2 + 5, z };
    expect(delhiVisible(from, to)).toBe(false);
    expect(delhiRoute(from, to)).not.toHaveLength(2);
    Object.assign(sim.state.buildings[0], { destroyed: true, health: 0 });
    const { buildings } = sim.snapshot();
    expect(buildings).toHaveLength(1);
    expect(delhiRoute(from, to, buildings)).toHaveLength(2);
    expect(delhiVisible(from, to, buildings)).toBe(true);
    expect(delhiVisible(from, to, buildings, [{ id: 1, x, y: 0, z, life: 2, radius: 4 }])).toBe(false);
  });

  it('does not track a hidden move between shared sweeps or act while blinded', () => {
    const sim = duel();
    const alternate = sim.snapshot();
    alternate.players[0].x = 128;
    expect(createDelhiBot()(alternate)).toEqual(createDelhiBot()(sim.state));
    alternate.players[1].blind = 1;
    expect(createDelhiBot()(alternate)).toMatchObject({ moveX: 0, moveZ: 0, fire: false });
  });

  it('holds distance during a duel and backs away rather than charging at close range', () => {
    const sim = duel();
    const [player, ai] = sim.state.players;
    Object.assign(player, { x: -30, z: 0 });
    Object.assign(ai, { x: 50, z: 0, yaw: Math.PI / 2 });
    const bot = createDelhiBot();
    for (let i = 0; i < 4 * ONLINE_TICK_RATE; i++) {
      const input = bot(sim.state);
      sim.setInput('p2', input);
      sim.step(tick);
    }
    expect(Math.hypot(player.x - ai.x, player.z - ai.z)).toBeGreaterThanOrEqual(79);
    expect(sim.state.events.filter(event => event.kind === 'shot').length).toBeGreaterThan(0);
    expect(player.lives).toBeGreaterThanOrEqual(3);
    player.x = ai.x - 22;
    player.z = ai.z;
    expect(bot(sim.state).moveX).toBeGreaterThan(0);
  });

  it('can find a stationary rival from spawn via each bridge using only accepted inputs', () => {
    const crossings = new Set<number>();
    for (const code of ['AAAAAA', 'AAAAAB', 'AAAAAC']) {
      const sim = duel(code);
      const bot = createDelhiBot();
      const [player, rival] = sim.state.players;
      let closest = Infinity;
      for (let i = 0; i < ONLINE_TICK_RATE * 50 && sim.state.phase === 'playing'; i++) {
        if (!sim.setInput('p2', bot(sim.state))) throw new Error('invalid bot input');
        sim.step(tick);
        closest = Math.min(closest, Math.hypot(rival.x - player.x, rival.z - player.z));
        if (Math.abs(rival.x) < 1) crossings.add(Math.round(rival.z / 108) || 0);
      }
      expect(sim.state.winner).toBe('p2');
      expect(closest).toBeGreaterThan(60);
    }
    expect(crossings).toEqual(new Set([-1, 0, 1]));
  });
});
