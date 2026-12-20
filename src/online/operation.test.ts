import { expect, it } from 'vitest';
import { createDelhiSquad } from './delhiSquad';
import { operationRoster } from './squadRoles';
import { OnlineSimulation, predictOnlineMovement } from './simulation';
import { emptyOnlineInput } from './protocol';
import { DELHI_HIDEOUTS, intactHideouts } from '../game/delhiHideouts';
import { infantryLaneClear } from './delhiNavigation';
import { delhiWalls, DELHI_WATER } from '../game/delhi';
import { tankPositionBlocked } from '../game/physics';
import { canSpot } from './stealth';
import { GENE_BOUNDS, GENE_KEYS } from '../game/enemyEvolution';

function launchOperation(generation = 1, seed = 'DELHI', squad = true) {
  const sim = new OnlineSimulation(seed, 'delhi', squad, true, generation);
  sim.join('p1', 'You');
  for (const member of operationRoster(squad ? generation : 1).slice(0, squad ? undefined : 1)) sim.join(member.id, member.name);
  for (const player of sim.state.players) sim.setReady(player.id, true);
  sim.step(3);
  return sim;
}

it('demolishes only the struck hideout and clears the route, bullet path and map until rematch', () => {
  const game = launchOperation();
  const state = game.state;
  const [me, guard] = state.players;
  state.cars = [];
  Object.assign(me, {x:-87, z:42});
  Object.assign(guard, {x:-87, z:24});
  const walls = DELHI_HIDEOUTS[0].walls;
  const attack = { ...emptyOnlineInput(1), fire:true, weapon:'bazooka' as const };
  expect(infantryLaneClear(me,guard,state.buildings)).toBe(false);
  game.setInput('p1', attack);
  game.step(.3);
  expect(me.infantry?.rockets).toBe(0);
  expect(me.weapon).toBe('rifle');
  expect(game.snapshot().buildings.map(b => b.id)).toEqual(walls.map(w => w.id));
  expect(intactHideouts(state.buildings)).toHaveLength(DELHI_HIDEOUTS.length - 1);
  expect(infantryLaneClear(me,guard,state.buildings)).toBe(true);
  const moved = predictOnlineMovement(me, {...attack,moveZ:-1},state.buildings,'delhi',2,true);
  expect(moved.z).toBeLessThan(30);
  game.step(1);
  game.setInput('p1', {...attack, seq:2, weapon:'rifle'});
  game.step(.05);
  expect(guard.lives).toBe(0);
  expect(state.events.some(e => e.kind === 'shot' && e.suppressed)).toBe(true);
  me.lives = 0;
  game.step(.1);
  state.players.forEach(p => game.requestRematch(p.id));
  expect(intactHideouts(state.buildings)).toHaveLength(DELHI_HIDEOUTS.length);
  expect(state.players[0].infantry?.rockets).toBe(1);
});

it('launches one rocket per tap, never a continuous burst', () => {
  const game = launchOperation(5);
  for (let seq=1; seq<=60; seq++) {
    game.setInput('p1', {...emptyOnlineInput(seq), weapon:'bazooka', fire:true});
    game.step(1/30);
  }
  expect(game.state.players[0].infantry?.rockets).toBe(2);
  expect(game.state.events.filter(e => e.kind === 'shot')).toHaveLength(1);
});

it('actually increases sustained fire by generation two despite the fixed tick rate', () => {
  const shots = (generation: number) => {
    const game = launchOperation(generation);
    for (let seq = 1; seq <= 60; seq++) {
      game.setInput('p1', {...emptyOnlineInput(seq), weapon:'rifle', pitch:1, fire:true});
      game.step(1/30);
    }
    return game.state.events.filter(e => e.kind === 'shot').length;
  };
  expect(shots(1)).toBe(20);
  expect(shots(2)).toBe(21);
});

it('cannot pick up a casualty through masonry; carry and drop follow actual movement', () => {
  const game = launchOperation();
  game.state.cars = [];
  const [me, body] = game.state.players;
  Object.assign(me,{x:-87,z:36.2});
  Object.assign(body,{x:-87,z:34.5,lives:0});
  const key = { ...emptyOnlineInput(), weapon:'rifle' as const, carry:true };
  function press(seq:number) {
    game.setInput('p1',{...key,seq});
    game.setInput('p1',{...key,seq:seq+1,carry:false});
    game.step(.05);
  }
  press(1);
  expect(game.state.carrying).toBeUndefined();
  body.z=37;
  press(3);
  expect(game.state.carrying).toBe(body.id);
  game.setInput('p1',{...key,seq:5,carry:false,moveZ:1});
  game.step(.25);
  expect(body.z).toBe(me.z);
  press(6);
  expect(game.state.carrying).toBeUndefined();
  game.setInput('p1',{...key,seq:8,carry:false,moveZ:1});
  game.step(.25);
  expect(me.z).toBeGreaterThan(body.z);
});

it('selects distinct parents by performance even for overlapping specialties', () => {
  const evolve = () => {
    const squad = createDelhiSquad('genetics', true, true);
    const state = launchOperation().state;
    const parents = squad.genomes;
    state.events.push({ id: 3, kind: 'hurt', player: 'p1', owner: 'p9', x: 0, z: 0, y: 1 });
    squad.observe(state, 1);
    expect(squad.leader().name).toBe('Ranger');
    squad.advance('p1');
    expect(squad.genomes).toHaveLength(9);
    expect(squad.genomes.some(g => g.parentIds[1] === parents[7].id)).toBe(true);
    parents.forEach((parent, i) => expect(squad.genomes[i].parentIds[0]).toBe(parent.id));
    for (const g of squad.genomes) for (const k of GENE_KEYS) {
      expect(g.genes[k]).toBeGreaterThanOrEqual(GENE_BOUNDS[k].min);
      expect(g.genes[k]).toBeLessThanOrEqual(GENE_BOUNDS[k].max);
    }
    return squad.genomes;
  };
  expect(evolve()).toEqual(evolve());
});

it('spreads every spawn over open streets, and gives a repeatable deployment per seed', () => {
  const positions = new Set<string>();
  for (let i = 0; i < 24; i++) {
    const { players } = launchOperation(1, String(i)).state;
    expect(players).toHaveLength(9);
    positions.add(players[0].x + ':' + players[0].z);
    for (const p of players) {
      expect(tankPositionBlocked(p, [...delhiWalls([], true), ...DELHI_WATER], 1)).toBe(false);
      for (const q of players) if (p !== q) expect(Math.hypot(p.x-q.x,p.z-q.z)).toBeGreaterThan(38);
    }
  }
  expect(positions.size).toBeGreaterThan(18);
  expect(launchOperation().state.players).toEqual(launchOperation().state.players);
});

it.each([[true, '50'], [false, '36']] as const)('keeps crowded starting positions out of patrol sight (infantry %s)', (infantry, seed) => {
  const sim = new OnlineSimulation(seed, 'delhi', true, infantry, 15);
  sim.join('p1', 'You');
  for (const member of operationRoster(15)) sim.join(member.id, member.name);
  const { players } = sim.state;
  for (const player of players) sim.setReady(player.id, true);
  expect(players.slice(1).some(p => canSpot(p, players[0], sim.state))).toBe(false);
});

it.each([1,2,3,4,5])('scales player supplies on generation %i without growing the duel', generation => {
  for (const squad of [true, false]) {
    const { players, phase } = launchOperation(generation, 'KIT', squad).state;
    expect(phase).toBe('playing');
    expect(players).toHaveLength(squad ? 8 + generation : 2);
    expect(players[0]).toMatchObject({ lives: 95 + 5 * generation, smoke: generation + 1, flash: generation + 1,
      infantry: { rockets: Math.ceil(generation / 2), suppressed: true, rifleReserve: 270 + (generation - 1) * 15 } });
  }
});
