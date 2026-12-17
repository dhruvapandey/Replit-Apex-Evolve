import { describe, expect, it } from 'vitest';
import { createDelhiBot } from './delhiBot';
import { createDelhiSquad } from './delhiSquad';
import { emptyOnlineInput, SQUAD_IDS, type OnlineInput } from './protocol';
import { OnlineSimulation, predictOnlineMovement, soldierIntersection } from './simulation';

function match(squad = false, code = 'TEST01') {
  const game = new OnlineSimulation(code, 'delhi', squad, true);
  for (const id of SQUAD_IDS.slice(0, squad ? 6 : 2)) {
    game.join(id, id);
    game.setReady(id, true);
  }
  game.step(3);
  return game;
}
const input = (seq: number, extra: Partial<OnlineInput> = {}): OnlineInput =>
  ({ ...emptyOnlineInput(seq), weapon: 'rifle', ...extra });

describe('Delhi infantry', () => {
  it.each([false, true])('fields active infantry rivals (squad: %s)', squad => {
    const game = match(squad);
    const state = game.state;
    const squadAI = squad ? createDelhiSquad(state.code) : undefined;
    const rivals = state.players.slice(1).map((p, i) => ({
      id: p.id, act: createDelhiBot(p.id, squadAI?.genomes[i]),
    }));
    expect(rivals).toHaveLength(squad ? 5 : 1);
    expect(state.players[1].lives).toBe(squad ? 55 : 100);
    for (let i = 0; i < 1800 && state.phase === 'playing'; i++) {
      for (const bot of rivals) game.setInput(bot.id, bot.act(state));
      game.step(1 / 30);
      squadAI?.observe(state, 1/30);
    }
    expect(state.players[0].lives).toBe(0);
    expect(state.events.some(e => e.weapon === 'rifle')).toBe(true);
    if (squadAI) expect(squadAI.leader().hits).toBeGreaterThan(0);
  });

  it('empties a magazine and auto-reloads before firing again', () => {
    const game = match();
    const [p] = game.state.players;
    for (let i = 0; i < 90; i++) {
      game.setInput('p1', input(i, { fire: true, pitch: 0.75 }));
      game.step(1 / 30);
    }
    expect(p.infantry!.rifle).toBe(0);
    expect(p.infantry!.reload).toBeGreaterThan(2);
    game.step(2.2);
    expect(p.infantry!.rifle).toBe(30);
  });

  it('resolves simultaneous lethal hits as a draw regardless of host order', () => {
    const game = match();
    const [a,b] = game.state.players;
    b.x = a.x; b.z = a.z - 14;
    game.setInput('p1', input(1,{fire:true}));
    game.setInput('p2', input(1,{fire:true,yaw:Math.PI}));
    game.step(1/30);
    expect(game.state.phase).toBe('finished');
    expect(game.state.winner).toBeNull();
    expect([a.lives,b.lives]).toEqual([0,0]);
  });

  it('resolves a headshot from the eye and restores both loadouts on rematch', () => {
    const g = match();
    const [a, b] = g.state.players;
    b.x = a.x; b.z = a.z - 14;
    g.setInput('p1', input(1, { fire: true }));
    g.setInput('p1', input(2, { yaw: 1.3 }));
    g.step(1/30);
    expect(g.state.events.find(e => e.kind === 'hurt')).toMatchObject({ headshot: true, player: 'p2' });
    expect(g.state.winner).toBe('p1');
    expect(a.infantry?.rifle).toBe(29);
    for (const p of g.state.players) g.requestRematch(p.id);
    expect(g.state.players.map(p => [p.lives, p.infantry?.rifle])).toEqual([[100, 30], [100, 30]]);
    expect(g.state.phase).toBe('countdown');
  });

  it('blocks hits through a Delhi block, and does not destroy the block with rifle fire', () => {
    const game = match();
    const [a, b] = game.state.players;
    Object.assign(a, { x: -55, z: 54 });
    Object.assign(b, { x: -55, z: 0 });
    for (let seq = 1; seq <= 45; seq++) {
      game.setInput('p1', input(seq, { fire: true }));
      game.step(1 / 30);
    }
    expect(a.infantry?.rifle).toBe(15);
    expect(b.lives).toBe(100);
    expect(game.snapshot().buildings).toEqual([]);
    expect(game.state.events.some(e => e.kind === 'impact')).toBe(true);
  });

  it('uses soldier hitboxes, not hulls, and crouch ducks under head height', () => {
    const g = match();
    const [a,b] = g.state.players;
    b.x = a.x; b.z = a.z - 14;
    const from = { ...a, y: 1.65 }, to = { ...b, y: 1.65 };
    expect(soldierIntersection(from, to, b)?.headshot).toBe(true);
    expect(soldierIntersection(from, to, { ...b, x: b.x + 0.55 })).toBeNull();
    g.setInput('p1', input(1, {fire:true}));
    g.setInput('p2', input(1, {crouch:true}));
    g.step(1 / 30);
    expect(b.lives).toBe(100);
    expect(soldierIntersection(from, to, b)).toBeNull();
    g.step(0.4);
    g.setInput('p1', input(2, {fire:true, pitch:-0.04}));
    g.step(1 / 30);
    expect(b.lives).toBe(66);
  });

  it('keeps separate magazines, cancels reload on swap and latches a short reload tap', () => {
    const g = match();
    const [a] = g.state.players;
    const step = (n: number, controls: Partial<OnlineInput>) => {
      g.setInput('p1', input(n, controls));
      g.step(1 / 30);
    };
    step(1,{fire:true});
    step(2,{reload:true});
    expect(a.infantry!.reload).toBeGreaterThan(2);
    step(3,{weapon:'pistol'});
    expect(a.infantry!.reload).toBe(0);
    step(4,{weapon:'pistol',fire:true});
    expect(a.infantry).toMatchObject({rifle:29,pistol:14});
    g.setInput('p1',input(5,{reload:true}));
    step(6,{});
    expect(a.infantry!.reload).toBeGreaterThan(2);
    g.step(2.2);
    expect(a.infantry).toMatchObject({rifle:30,pistol:14,reload:0});
    expect(g.setInput('p1',emptyOnlineInput(7))).toBe(false);
    expect(g.setInput('p1',input(7,{weapon:'mortar'}))).toBe(false);
  });

  it('uses the same jump arc in prediction and authority and cannot re-jump in midair', () => {
    const g = match();
    const [p] = g.state.players;
    const press = input(1,{jump:true});
    const prediction = predictOnlineMovement(p,press,[],'delhi',0.2);
    g.setInput('p1',press);
    g.setInput('p1',input(2));
    g.step(0.2);
    expect(p.y).toBeCloseTo(prediction.y);
    expect(p.y).toBeGreaterThan(0.7);
    g.setInput('p1',input(3,{jump:true}));
    g.step(0.4);
    expect(p.y).toBe(0);
  });
});
