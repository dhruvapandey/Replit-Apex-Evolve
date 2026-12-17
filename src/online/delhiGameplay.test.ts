import { describe, expect, it } from 'vitest';
import { DELHI_WATER, delhiWalls } from '../game/delhi';
import { tankPositionBlocked } from '../game/physics';
import { streetPatrols } from './delhiPatrols';
import { emptyOnlineInput, ONLINE_TICK_RATE, SQUAD_IDS } from './protocol';
import { OnlineSimulation, normalizeOnlineInput, predictOnlineMovement, TANK_RADIUS } from './simulation';

function squad() {
  const sim = new OnlineSimulation('ABC123', 'delhi', true);
  for (const id of SQUAD_IDS) {
    sim.join(id, id);
    sim.setReady(id, true);
  }
  sim.step(3);
  return sim;
}

describe('Delhi gameplay', () => {
  it('sprints at the same rate in the simulation and prediction, and slows on release', () => {
    const sim = squad();
    const initial = sim.state.players[0];
    const move = { ...emptyOnlineInput(), moveZ: -1, sprint: true };
    expect(normalizeOnlineInput({...move, sprint: 10})).toBeNull();
    const predicted = predictOnlineMovement(initial, move, [], 'delhi', 1);
    expect(predicted.z).toBeCloseTo(initial.z - 17);
    for (let seq = 0; seq < 60; seq++) {
      sim.setInput('p1', {...move, seq, sprint: seq < 30});
      sim.step(1/ONLINE_TICK_RATE);
      if (seq === 29) expect(initial.z).toBeCloseTo(predicted.z);
    }
    expect(initial.z).toBeCloseTo(predicted.z - 11);
  });

  it('shows five contacts and only ends after five single hits', () => {
    const sim = squad();
    const {players, radar} = sim.state;
    const obstacles = [...delhiWalls([]), ...DELHI_WATER];
    for (const p of players) {
      expect(tankPositionBlocked(p, obstacles, TANK_RADIUS)).toBe(false);
      expect(radar?.[p.id]).toEqual({x:p.x, z:p.z});
    }
    for (let i=1; i<=5; i++) {
      Object.assign(players[i], {x:-80, z:120});
      sim.setInput('p1', {...emptyOnlineInput(i), fire:true});
      sim.step(.45);
      expect(players[i].lives).toBe(0);
      expect(sim.state.phase).toBe(i===5 ? 'finished' : 'playing');
    }
    expect(sim.state.winner).toBe('p1');
    for (const id of SQUAD_IDS) sim.requestRematch(id);
    expect(sim.state.round).toBe(2);
    expect(sim.state.players.map(p=>p.lives)).toEqual([5,1,1,1,1,1]);
  });

  it('keeps duels two-seat only and prevents the AI squad from eliminating itself', () => {
    const duel = new OnlineSimulation('DUEL01','delhi');
    duel.join('p3','Extra');
    expect(duel.state.players).toHaveLength(0);
    const sim = squad();
    Object.assign(sim.state.players[1],{x:-80,z:106});
    Object.assign(sim.state.players[2],{x:-80,z:120});
    sim.setInput('p2',{...emptyOnlineInput(),yaw:Math.PI,fire:true});
    sim.step(.8);
    expect(sim.state.players[2].lives).toBe(1);
    expect(sim.state.players[0].lives).toBe(4);
  });

  it('clears a window encounter and street runner once, independently of tank lives', () => {
    const sim = squad();
    const patrol = streetPatrols();
    let hits = 0;
    const clear = () => {hits++;};
    const units = patrol.update(sim.snapshot(),clear);
    const window = units.find(unit=>unit.block !== undefined)!;
    const runner = units.find(unit=>unit.block === undefined)!;
    sim.state.events.push({id:123, kind:'impact', x:window.x,y:window.y+1.3,z:window.z-.42,owner:'p1'});
    Object.assign(sim.state.players[0],{x:runner.x,z:runner.z});
    for(let i=0;i<3;i++) patrol.update(sim.snapshot(),clear);
    expect(hits).toBe(2);
    expect(sim.state.players.map(p=>p.lives)).toEqual([5,1,1,1,1,1]);
    sim.state.round++;
    sim.state.events=[];
    sim.state.players[0].z=136;
    patrol.update(sim.snapshot(),clear);
    expect(patrol.cleared).toBe(0);
  });
});
