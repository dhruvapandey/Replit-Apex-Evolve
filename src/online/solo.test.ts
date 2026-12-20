import { afterEach, expect, it, vi } from 'vitest';
import type { OnlineSnapshot } from './protocol';
import { startSolo } from './solo';
import { createDelhiSquad, DELHI_SQUAD } from './delhiSquad';
import { OnlineSimulation } from './simulation';
import { enemyGenomeBudget, MAX_COMBAT_GENE_BUDGET } from '../game/enemyEvolution';
import { activeHunter, duelRotation, HUNTER_ORDER, operationRoster } from './squadRoles';
import { hasHideouts } from '../game/delhiHideouts';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('waits for control, pauses the bot and radar during map use, then resets on rematch', () => {
  vi.useFakeTimers();
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('document', { hidden: false });
  vi.spyOn(Math, 'random').mockReturnValue(0.25);
  let state!: OnlineSnapshot;
  const session = startSolo(connection => { state = connection.snapshot!; });
  try {
    vi.advanceTimersByTime(4200);
    expect(state.phase).toBe('playing');
    const initial = state.tick;
    const deployment = state.players.map(p => [p.x, p.z]);
    vi.advanceTimersByTime(4000);
    expect(state.tick).toBe(initial);
    session.setActive(true);
    vi.advanceTimersByTime(5000);
    expect(state.tick).toBeGreaterThan(initial);
    const freeze = state;
    session.setActive(false);
    vi.advanceTimersByTime(15000);
    expect(state).toBe(freeze);
    session.setActive(true);
    vi.advanceTimersByTime(90000);
    expect(state.phase).toBe('finished');
    expect(state.winner).toBe('p2');
    session.rematch();
    expect(state.phase).toBe('countdown');
    expect(state.round).toBe(2);
    expect(state.radar).toBeUndefined();
    expect(state.players.map(player => player.lives)).toEqual([5, 5]);
    vi.advanceTimersByTime(5000);
    expect(state.phase).toBe('playing');
    state.players.forEach((p, i) => expect([p.x, p.z]).not.toEqual(deployment[i]));
  } finally {
    session.leave();
  }
  expect(vi.getTimerCount()).toBe(0);
});

it.each([false, true])('patrols without a chase, fights a visible player and retries at reduced power (infantry: %s)', infantry => {
  vi.useFakeTimers();
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('document', { hidden: false });
  vi.spyOn(Math, 'random').mockReturnValue(0.25);
  const step = OnlineSimulation.prototype.step;
  let live!: OnlineSnapshot;
  vi.spyOn(OnlineSimulation.prototype, 'step').mockImplementation(function(this: OnlineSimulation, dt) {
    live = this.state;
    step.call(this, dt);
  });
  let state!: OnlineSnapshot;
  const session = startSolo(connection => { state = connection.snapshot!; }, true, infantry);
  try {
    expect(state).toMatchObject({ squad: true, generation: 1, retries: 0, squadPower: 1 });
    expect(state.hunters).toEqual([]);
    expect(state.squadHunter).toBeUndefined();
    expect(state.players.map(player => player.name)).toEqual(['You', ...operationRoster(1).map(member => member.name)]);
    const start = state.players.map(player => [player.x, player.z]);
    const lives = [infantry ? 100 : 5, ...Array(8).fill(infantry ? 55 : 1)];
    expect(state.players.map(player => player.lives)).toEqual(lives);
    session.setActive(true);
    vi.advanceTimersByTime(8000);
    expect(state.phase).toBe('playing');
    const displacement = state.players.map((p, i) => Math.hypot(p.x - start[i][0], p.z - start[i][1]));
    expect(displacement.filter(d => d > 3).length).toBeGreaterThanOrEqual(3);
    expect(state.hunters).toEqual([]);
    expect(Math.max(...displacement)).toBeLessThan(33);
    // A hidden, stationary player no longer loses automatically. Put them
    // in plain sight so real guard fire drives the rest of this test.
    live.cars = [];
    Object.assign(live.players[0], { x: -80, z: 0 });
    Object.assign(live.players[2], { x: -80, z: 14, yaw: 0 });
    vi.advanceTimersByTime(30000);
    expect(state.phase).toBe('finished');
    expect(state.squadLeader?.hits).toBeGreaterThan(0);
    session.rematch();
    expect(state).toMatchObject({ round: 2, generation: 1, retries: 1, squadPower: 0.92 });
    expect(state.hunters).toEqual([]);
    expect(state.squadHunter).toBeUndefined();
    expect(state.squadLeader).toBeUndefined();
    expect(state.phase).toBe('countdown');
    expect(state.players.map(player => player.lives)).toEqual(lives);
    state.players.forEach((p, i) => expect([p.x, p.z]).not.toEqual(start[i]));
  } finally {
    session.leave();
  }
  expect(vi.getTimerCount()).toBe(0);
});

it('uses actual hits to select squad parents and keeps the same specialists', () => {
  const squad = createDelhiSquad('scoring');
  const first = squad.genomes;
  const sim = new OnlineSimulation('ABC123', 'delhi', true);
  sim.state.events = DELHI_SQUAD.slice(-3).map(({ id }, i) => ({
    id: i + 1, kind: 'hurt', owner: id, player: 'p1', x: 0, y: 0, z: 0,
  }));
  squad.observe(sim.state, 1 / 30);
  squad.advance('p1');
  expect(squad.progress()).toMatchObject({ generation: 2, retries: 0, squadPower: 1.05 });
  expect(squad.progress().mutationPercent).toBeGreaterThan(0);
  const donors = first.slice(-3).map(member => member.id);
  squad.genomes.forEach((child, i) => {
    expect(child.generation).toBe(2);
    expect(child.role).toBe(first[i].role);
    expect(child.parentIds[1]).toBeOneOf(donors);
    expect(child.genes).not.toEqual(first[i].genes);
    expect(enemyGenomeBudget(child)).toBeGreaterThan(enemyGenomeBudget(first[i]));
  });
});

it('protects the current lineage on losses and draws, with bounded, gradual recovery', () => {
  const squad = createDelhiSquad('retry');
  const first = squad.genomes;
  squad.advance(null);
  expect(squad.progress()).toMatchObject({ generation: 1, retries: 1, squadPower: 1 });
  for (let i = 0; i < 10; i++) squad.advance('p4');
  expect(squad.genomes).toBe(first);
  expect(squad.progress()).toEqual({ generation: 1, retries: 11, squadPower: 0.65, mutationPercent: 0 });
  squad.advance('p1');
  expect(squad.progress()).toMatchObject({ generation: 2, retries: 0, squadPower: 0.7 });
  const fresh = createDelhiSquad('retry');
  fresh.advance('p1');
  expect(squad.genomes).toEqual(fresh.genomes);
  const second = squad.genomes;
  squad.advance('p3');
  expect(squad.genomes).toBe(second);
  expect(squad.progress()).toMatchObject({ generation: 2, retries: 1, squadPower: 0.65 });
  for (let i = 0; i < 25; i++) squad.advance('p1');
  expect(squad.progress()).toMatchObject({ generation: 27, retries: 0, squadPower: 1.5 });
  for (const member of squad.genomes) expect(enemyGenomeBudget(member)).toBeLessThanOrEqual(MAX_COMBAT_GENE_BUDGET + 0.001);
});

it('promotes a single living hunter and skips eliminated guards', () => {
  const rivals = DELHI_SQUAD.map(({id}) => ({id, lives: id === 'p4' ? 0 : 1}));
  for (const id of HUNTER_ORDER.filter(id => id !== 'p4')) {
    expect(activeHunter(rivals)).toBe(id);
    rivals.find(p => p.id === id)!.lives = 0;
  }
  expect(activeHunter(rivals)).toBeUndefined();
});

it('ranks an engaged mortar guard above idle survivors and counts each event once', () => {
  const squad = createDelhiSquad('artillery');
  const sim = new OnlineSimulation('TEST04', 'delhi', true);
  for (const { id, name } of DELHI_SQUAD) sim.join(id, name);
  sim.state.events.push({ id: 1, kind: 'shot', owner: 'p6', weapon: 'mortar', x: 28, y: 1, z: 108 });
  squad.observe(sim.state, 1);
  sim.state.players.find(p => p.id === 'p6')!.lives = 0;
  squad.observe(sim.state, 90);
  expect(squad.leader()).toEqual({ name: 'Gunner', hits: 0, seconds: 1 });
  sim.state.events.push({ id: 2, kind: 'hurt', owner: 'p6', player: 'p1', x: 0, y: 0, z: 0 });
  squad.observe(sim.state, 0.1);
  squad.observe(sim.state, 0.1);
  expect(squad.leader().hits).toBe(1);
});

it('shuffles all five specialists with no back-to-back repeats across bags', () => {
  function order(seed: string) {
    const rotation = duelRotation(seed);
    return Array.from({ length: 50 }, () => {
      const { index, nextName } = rotation;
      rotation.rotate();
      expect(rotation.index).not.toBe(index);
      expect(DELHI_SQUAD[rotation.index].name).toBe(nextName);
      return index;
    });
  }
  const first = order('replay');
  expect(order('replay')).toEqual(first);
  expect(order('another')).not.toEqual(first);
  for (let i = 0; i < first.length; i += 5) expect(new Set(first.slice(i, i + 5)).size).toBe(5);
});

it('credits a solo rival in p2 to its actual lineage and retains evidence across retries', () => {
  const squad = createDelhiSquad('duel', true);
  const game = new OnlineSimulation('DUE123', 'delhi', false, true);
  game.state.duelRole = 'dodger';
  game.state.events.push({ kind: 'hurt', owner: 'p2', player: 'p1', id: 1, x: 0, y: 1, z: 0 });
  squad.observe(game.state, 0.1);
  squad.advance('p2', true);
  expect(squad.leader()).toMatchObject({ name: 'Dodger', hits: 1 });
  game.state.duelRole = 'marksman';
  game.state.events = [];
  const first = squad.genomes;
  squad.advance('p1', true);
  expect(squad.genomes.some(g => g.parentIds[1] === first[3].id)).toBe(true);
  expect(squad.leader().hits).toBe(0);
});

it.each([[false, false], [false, true], [true, false], [true, true]])(
  'advances once after a loss and then a win (squad: %s, infantry: %s)', (squad, infantry) => {
  vi.useFakeTimers();
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('document', { hidden: false });
  // Stage the end-of-fight positions; let the actual winner check, countdown,
  // solo controller and rematch sequence handle both outcomes.
  const step = OnlineSimulation.prototype.step;
  vi.spyOn(OnlineSimulation.prototype, 'step').mockImplementation(function(this: OnlineSimulation, dt) {
    if (this.state.phase === 'playing') {
      const lose = this.state.round === 1;
      for (const p of this.state.players) if ((p.id === 'p1') === lose) p.lives = 0;
    }
    step.call(this, dt);
  });
  let state!: OnlineSnapshot;
  const session = startSolo(connection => { state = connection.snapshot!; }, squad, infantry);
  try {
    expect(state.squadPower).toBe(squad ? 1 : 1.15);
    expect(state.drones?.filter(d => d.escort)).toHaveLength(squad ? 0 : 1);
    expect(state.players[0].mobility).toBeUndefined();
    expect(state.players[1].mobility).toBe(squad ? undefined : 1.1);
    for (const winner of ['p2', 'p1']) {
      session.setActive(true);
      vi.advanceTimersByTime(4000);
      expect(state).toMatchObject({ phase: 'finished', winner, generation: 1 });
      const { nextRival } = state;
      if (!squad) {
        expect(state.players).toHaveLength(2);
        expect(nextRival).toBeTruthy();
        expect(nextRival).not.toBe(state.players[1].name);
      }
      session.rematch();
      session.rematch();
      expect(state.drones).toHaveLength(winner === 'p1' ? 5 : 4);
      expect(state.drones?.filter(d => d.escort)).toHaveLength(squad ? 0 : 1);
      if (!squad) {
        expect(state.players[1].name).toBe(nextRival);
        expect(operationRoster(1).find(s => s.name === nextRival)?.role).toBe(state.duelRole);
        expect(hasHideouts(state)).toBe(infantry);
        expect(state.players[1].lives).toBe(infantry ? 100 : 5);
        expect(state.squadHunter).toBeUndefined();
      }
      if (winner === 'p2') expect(state).toMatchObject({ generation: 1, retries: 1, squadPower: squad ? 0.92 : 1.07 });
    }
    expect(state).toMatchObject({ phase: 'countdown', round: 3, generation: 2, retries: 0, squadPower: squad ? 0.97 : 1.12 });
    expect(state.mutationPercent).toBeGreaterThan(0);
    expect(state.players).toHaveLength(squad ? 10 : 2);
    expect(state.players[0].smoke).toBe(3);
    expect(state.players.every(p => p.lives > 0)).toBe(true);
  } finally {
    session.leave();
  }
});
