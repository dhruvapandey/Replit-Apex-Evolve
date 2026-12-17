import { expect, it } from 'vitest';
import { ENEMY_MUTATION_STRENGTH } from '../game/enemyEvolution';
import { createDelhiSquad } from './delhiSquad';
import { OnlineSimulation } from './simulation';

it('starts one expert, passes skill along selected bloodlines and never changes the tank genes', () => {
  const squad = createDelhiSquad('market', true);
  const tanks = createDelhiSquad('market');
  const parents = squad.genomes;
  expect(parents.filter(p => p.ambush! >= 0.6).map(p => p.role)).toEqual(['marksman']);
  expect(parents[0].ambush).toBeGreaterThanOrEqual(0.95);
  expect(parents[4].ambush).toBeGreaterThanOrEqual(0.45);
  const sim = new OnlineSimulation('MARKET', 'delhi', true, true);
  sim.state.events.push({ id: 1, kind: 'hurt', owner: 'p2', player: 'p1', x: 0, y: 1, z: 0 });
  for (const team of [squad, tanks]) {
    team.observe(sim.state, 1);
    team.advance('p1');
  }
  let inherited = 0;
  for (const [index, child] of squad.genomes.entries()) {
    const { ambush, ...base } = child;
    expect(base).toEqual(tanks.genomes[index]);
    if (child.role === 'marksman') continue;
    if (child.parentIds.includes(parents[0].id)) {
      expect(ambush).toBeGreaterThan(0.6);
      inherited++;
    } else {
      expect(ambush).toBeLessThan(0.6);
    }
  }
  expect(inherited).toBeGreaterThan(0);
});

it('keeps ambush mutation bounded and reproducible even when a generation takes retries', () => {
  const clean = createDelhiSquad('street', true);
  const retry = createDelhiSquad('street', true);
  let mutated = false;
  for (let i = 0; i < 25; i++) {
    const before = retry.genomes;
    retry.advance('p3');
    retry.advance(null);
    expect(retry.genomes).toBe(before);
    retry.advance('p1');
    clean.advance('p1');
    expect(retry.genomes).toEqual(clean.genomes);
    for (const child of retry.genomes) {
      expect(child.ambush).toBeGreaterThanOrEqual(0);
      expect(child.ambush).toBeLessThanOrEqual(1);
      if (child.role === 'marksman') {
        expect(child.ambush).toBeGreaterThanOrEqual(0.95);
        continue;
      }
      const [own, donor] = child.parentIds.map(id => before.find(parent => parent.id === id)!.ambush!);
      const mixed = own + (donor - own) * (donor > own ? 0.6 : 0.1);
      const change = Math.abs(child.ambush! - mixed);
      expect(change).toBeLessThanOrEqual(ENEMY_MUTATION_STRENGTH + 1e-8);
      if (change > 1e-6) mutated = true;
    }
  }
  expect(mutated).toBe(true);
});

it('credits a frag throw as combat engagement and counts damage only once', () => {
  const squad = createDelhiSquad('grenadier', true);
  const sim = new OnlineSimulation('FRAG01', 'delhi', true, true);
  sim.state.events.push({ id: 1, kind: 'shot', owner: 'p4', weapon: 'frag', x: 0, y: 1, z: 0 });
  squad.observe(sim.state, 1);
  expect(squad.leader().name).toBe('Flanker');
  sim.state.events.push({ id: 2, kind: 'hurt', owner: 'p4', player: 'p1', x: 0, y: 1, z: 0 });
  squad.observe(sim.state, 1);
  squad.observe(sim.state, 1);
  expect(squad.leader().hits).toBe(1);
});
