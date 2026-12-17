import { expect, it } from 'vitest';
import { createDelhiBot } from './delhiBot';
import { createDelhiSquad } from './delhiSquad';
import { ONLINE_TICK_RATE, SQUAD_IDS } from './protocol';
import { OnlineSimulation } from './simulation';

const tick = 1 / ONLINE_TICK_RATE;
function match(infantry = false) {
  const game = new OnlineSimulation('POST01', 'delhi', true, infantry);
  for (const id of SQUAD_IDS) {
    game.join(id, id);
    game.setReady(id, true);
  }
  game.step(3);
  return game;
}

it.each([false, true])('holds posts indefinitely and promotes only the next hunter (infantry: %s)', infantry => {
  const game = match(infantry);
  const { players } = game.state;
  players[0].invulnerable = 90;
  const team = players.slice(1).map(p => ({ p, home: { x: p.x, z: p.z }, think: createDelhiBot(p.id) }));
  for (const hunter of ['p3', 'p4']) {
    const roamed = new Set<string>();
    for (let i = 0; i < 35 * ONLINE_TICK_RATE; i++) {
      for (const { p, think } of team) game.setInput(p.id, think(game.state));
      game.step(tick);
      for (const { p, home } of team) {
        if (p.lives && Math.hypot(p.x - home.x, p.z - home.z) > 12) roamed.add(p.id);
      }
    }
    expect([...roamed]).toEqual([hunter]);
    players.find(p => p.id === hunter)!.lives = 0;
  }
});

it('keeps a lone infantry gunner on his bank instead of feeding the camper', () => {
  const game = match(true);
  const [player, ...team] = game.state.players;
  for (const p of team) if (p.id !== 'p6') p.lives = 0;
  Object.assign(player, { x: -168, z: 54 });
  game.state.radar!.p1 = { x: player.x, z: player.z };
  const think = createDelhiBot('p6');
  for (let i = 0; i < 70 * ONLINE_TICK_RATE && player.lives === 100; i++) {
    game.setInput('p6', think(game.state));
    game.step(tick);
  }
  expect(player.lives).toBe(100);
  expect(Math.hypot(team[4].x - 80, team[4].z - 54)).toBeLessThan(12);
});

it.each([false, true])('scales pursuit speed, guard reaction and fire rate with squad power (infantry: %s)', infantry => {
  function measure(power: number) {
    const game = match(infantry);
    const { state } = game;
    state.squadPower = power;
    const scout = createDelhiBot('p3')(state);
    const [player, sentinel] = state.players;
    Object.assign(player, { x: sentinel.x, z: sentinel.z + 44, invulnerable: 30 });
    const think = createDelhiBot('p2');
    const shots: number[] = [];
    for (let i = 0; i < 10 * ONLINE_TICK_RATE; i++) {
      const input = think(state);
      if (input.fire) shots.push(i);
      game.setInput('p2', input);
      game.step(tick);
    }
    return { speed: Math.hypot(scout.moveX, scout.moveZ), firstShot: shots[0], rounds: shots.length };
  }
  const low = measure(0.65);
  const high = measure(1.5);
  expect(low.speed).toBeLessThan(high.speed);
  expect(low.firstShot).toBeGreaterThan(high.firstShot);
  expect(low.rounds).toBeLessThan(high.rounds);
});

it('launches one physical mortar at a time from guard, with time to dodge', () => {
  const game = match();
  const [player] = game.state.players;
  Object.assign(player, { x: -82, z: 108 });
  const think = createDelhiBot('p6');
  const launches: number[] = [];
  let peak = 0;
  for (let i = 0; i < 16 * ONLINE_TICK_RATE; i++) {
    const input = think(game.state);
    if (input.fire) {
      expect(input.weapon).toBe('mortar');
      launches.push(i * tick);
    }
    game.setInput('p6', input);
    game.step(tick);
    for (const shell of game.state.projectiles) peak = Math.max(peak, shell.y);
  }
  expect(launches).toHaveLength(2);
  expect(launches[0]).toBeGreaterThanOrEqual(6);
  expect(launches[1] - launches[0]).toBeGreaterThanOrEqual(7);
  expect(peak).toBeGreaterThan(20);
  expect(player.lives).toBeLessThan(5);
});

it('never tracks a hidden move or fires on a missing, stale or out-of-range fix', () => {
  function volley(hiddenX: number, age: number, radarX: number) {
    const { state } = match();
    const think = createDelhiBot('p6');
    state.players[0].x = hiddenX;
    think(state);
    state.time += 7;
    if (age < 0) delete state.radar;
    else Object.assign(state.radar!, { time: state.time - age, p1: { x: radarX, z: 136 } });
    for (let i = 0; i < 30; i++) {
      const input = think(state);
      if (input.fire) return input;
      state.players[5].yaw = input.yaw;
      state.time += tick;
    }
  }
  const shot = volley(-80, 1, -80);
  expect(shot?.weapon).toBe('mortar');
  expect(volley(-128, 1, -80)).toEqual(shot);
  expect(volley(-80, -1, -80)).toBeUndefined();
  expect(volley(-80, 5, -80)).toBeUndefined();
  expect(volley(-80, 1, -168)).toBeUndefined();
});

it.each([[22, 'flash'], [39, 'smoke']] as const)('opens at %im with a %s on foot', (range, weapon) => {
  const game = match(true);
  const { players } = game.state;
  Object.assign(players[0], { x: players[5].x, z: players[5].z - range });
  const think = createDelhiBot('p6');
  for (let i = 0; i < 2 * ONLINE_TICK_RATE; i++) {
    game.setInput('p6', think(game.state));
    game.step(tick);
  }
  expect(game.state.events.find(event => event.kind === 'shot')).toMatchObject({ owner: 'p6', weapon });
});

it('retains the Dodger sidestep with inherited genes, but ignores mortars and outgoing fire', () => {
  const { state } = match();
  const genomes = createDelhiSquad('mix').genomes;
  const mixed = { ...genomes[3], genes: genomes[0].genes };
  const think = () => createDelhiBot('p5', mixed)(state);
  const patrol = think();
  const p = state.players[4];
  state.projectiles.push({ id: 1, owner: 'p1', kind: 'mortar', x: p.x - 10, y: 1, z: p.z,
    vx: 45, vy: 0, vz: 0, life: 3 });
  expect(think()).toEqual(patrol);
  state.projectiles[0].kind = 'cannon';
  expect(think()).toMatchObject({ moveZ: 1, sprint: true });
  state.projectiles[0].vx *= -1;
  expect(think()).toEqual(patrol);
});
